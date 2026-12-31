import { calibrationPreview } from "./calibration-preview.ts";
import { checkJevRequestConstruction } from "./review-hosted-provider.ts";
import { isHistoricalFontAsset } from "../packages/fonts/historical.ts";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport as Transport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { createRemoteJWKSet, jwtVerify } from "jose";
import stagingFirebase from "../web/firebase-staging.json" with { type: "json" };
import { oauth, authenticate, challenge, oauthClientName } from "./oauth.ts";
import { currentPublication, maxPublishedPdfBase64, publicPdf, warmPublishedPdf } from "./published-pdf.ts";
import type { PdfEdge } from "./published-pdf.ts";
import { isPortableFontAsset, type PortableFontFetcher } from "../packages/latex/portable-fonts.ts";
import { operations, catalog, projectPublic, parseStoredDraft } from "./service.ts";
import { serveGoogleFont } from "./google-fonts.ts";
import { jobosTransferOrigins, jobosTransferReceipt } from "./jobos-transfer.ts";
import { isRecord } from "./contracts.ts";
import { hostedReviewRoute, hostedReviewAvailable, hostedReviewCapability } from "./review-hosted.ts";
import { reviewMcpTools, hasReviewScope, invokeReviewMcp } from "./review-mcp.ts";
import { reviewFeedbackRoute } from "./review-feedback.ts";
import { privateFeedbackRoute } from "./private-feedback.ts";
import { localReviewRoute } from "./review-local-results.ts";
import { calibrationPreflight, calibrationStart, calibrationOperator, calibrationOperatorDigest, calibrationReadId, CALIBRATION_RUN_ID, STAGING_D1_BINDING_ID } from "./review-calibration.ts";
import { publicRevisionGuard, publicRevisionMatches } from "../web/routes.ts";
import type { ResumeDatabase, WorkerEnvironment, WorkerDatabase } from "./contracts.ts";
import { captureServerEvent, mcpClientLabel, type ServerAnalyticsContext } from "./analytics.ts";

const keys = createRemoteJWKSet(
  new URL(
    "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com",
  ),
);
const json = (body: unknown, status = 200): Response =>
  Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
async function identify(req: Request, project: string | undefined, local: boolean): Promise<{ uid: string; label?: string } | undefined> {
  const token = req.headers.get("Authorization")?.match(/^Bearer (.+)$/)?.[1];
  if (local && token === "dev") return { uid: "demo", label: "Synthetic demo account" };
  if (!project || !token) return;
  try {
    const { payload } = await jwtVerify(token, keys, {
      issuer: "https://securetoken.google.com/" + project,
      audience: project,
      algorithms: ["RS256"],
      requiredClaims: ["iat", "sub", "exp"],
    });
    if (payload.sub && isRecord(payload.firebase) && payload.firebase.sign_in_provider === "google.com") {
      const email = payload.email_verified === true && typeof payload.email === "string" ? payload.email : undefined;
      const displayName = typeof payload.name === "string" ? payload.name : undefined;
      return { uid: payload.sub, label: (email || displayName)?.trim().slice(0, 254) };
    }
  } catch {}
}
// Dedicated bodyless routes, bypassing schema setup and caller action parsing.
export async function calibrationBodyless(req: Request, env: WorkerEnvironment<WorkerDatabase>) {
  const url = new URL(req.url);
  const preflight = url.pathname === "/api/__review-calibration/preflight";
  const run = url.pathname === "/api/__review-calibration/run";
  const configuredRunId=calibrationReadId(env.REVIEW_CALIBRATION_RUN_ID);
  if (!configuredRunId || (!run && !preflight && url.pathname !== "/api/__review-calibration/diagnostic") || !calibrationPreview(url, env))
    return json({ error: "NOT_FOUND" }, 404);
  if (req.method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" }, 405);
  if (req.headers.get("Origin") !== url.origin) return json({ error: "INVALID_ORIGIN" }, 403);
  if (url.search) return json({ error: "INVALID_INPUT" }, 400);
  // workerd may represent an empty POST as a stream. Never buffer or parse input.
  if (req.body) {
    const reader = req.body.getReader();
    try {
      if (!(await reader.read()).done) return json({ error: "INVALID_INPUT" }, 400);
    } catch {
      return json({ error: "INVALID_INPUT" }, 400);
    } finally {
      await reader.cancel().catch(() => {});
    }
  }
  const account = await identify(req, env.FIREBASE_PROJECT, false);
  if (!account) return json({ error: "AUTH_REQUIRED" }, 401);
  const confirmation = req.headers.get("X-Calibration-Confirmation");
  if (run && confirmation === "RUN_SYNTHETIC_PROMO_ONLY") {
    const expiresAt = req.headers.get("X-Calibration-Expires-At");
    const runId = req.headers.get("X-Calibration-Run-ID");
    if (runId !== CALIBRATION_RUN_ID || runId !== env.REVIEW_CALIBRATION_RUN_ID ||
        !expiresAt || !/^[1-9][0-9]{0,15}$/.test(expiresAt) || !Number.isSafeInteger(Number(expiresAt)))
      return json({error:"INVALID_INPUT"},400);
    return calibrationStart(env, account.uid, req.signal, Number(expiresAt));
  }
  if (run && confirmation !== "CHECK_TRANSPORT_ONLY")
    return json({ error: "INVALID_INPUT" }, 400);
  try {
    if (preflight) return await calibrationPreflight(env, account.uid);
    const digest = await calibrationOperatorDigest(account.uid);
    // A prior operator record identifies the caller even after expiry. It grants no authority to run.
    const row = await env.DB.prepare("SELECT 1 AS ok FROM review_calibration_runs WHERE id=? AND operator_digest=? AND binding_id=?")
      .bind(configuredRunId, digest, STAGING_D1_BINDING_ID).first<{ok: number}>();
    if (row?.ok !== 1) return json({ error: "OPERATOR_UNAVAILABLE" }, 404);
  } catch {
    return json({ error: preflight ? "CALIBRATION_CHECK_UNAVAILABLE" : "DIAGNOSTIC_READ_FAILED" }, 503);
  }
  // A transport-only probe proves that the exact run route was reached;
  // it has no claim, allowance mutation or dispatch path, even when ready.
  if (run) {
    let approval: unknown = null;
    try {
      const result=await calibrationPreflight(env,account.uid);
      if(result.ok) approval=await result.json();
    } catch { /* Read failure never grants authority. */ }
    return json({ code:"TRANSPORT_OK", approval });
  }
  try {
    if (checkJevRequestConstruction()) {
      // The same proven diagnostic path carries the fixed approval metadata.
      // Keep route success independent of a missing/unreadable allowance table.
      let approval: unknown = null;
      try {
        const result = await calibrationPreflight(env, account.uid);
        if (result.ok) approval = await result.json();
      } catch { /* Read errors cannot create authority. */ }
      return json({ code: "DIAGNOSTIC_OK", approval });
    }
  } catch { /* Do not expose runtime error details. */ }
  return json({ error: "DIAGNOSTIC_REQUEST_FAILED" }, 503);
}

function queuePdfWarm(edge: PdfEdge | undefined, db: ResumeDatabase, origin: string, key: string, input: unknown) {
  if (!edge?.waitUntil || key !== "publish" || !isRecord(input) || typeof input.slug !== "string") return;
  edge.waitUntil(warmPublishedPdf(db, origin, input.slug, edge).catch(() => {}));
}

async function mcpClientName(req: Request, db: ResumeDatabase): Promise<string | undefined> {
  return mcpClientLabel(await oauthClientName(req, db));
}

function trackMcpTool(
  analytics: ServerAnalyticsContext | undefined,
  uid: string,
  tool: string,
  client: string | undefined,
  started: number,
  success: boolean,
): void {
  if (!analytics) return;
  captureServerEvent(analytics, uid, "mcp_tool_called", {
    tool,
    client,
    success,
    duration_ms: Math.max(0, Date.now() - started),
    channel: "mcp",
  });
}

function trackMcpMutation(
  analytics: ServerAnalyticsContext | undefined,
  uid: string,
  tool: string,
  args: unknown,
): void {
  if (!analytics) return;
  if (tool === "draft_save" && isRecord(args) && typeof args.id !== "string") {
    captureServerEvent(analytics, uid, "resume_created", { channel: "mcp", source: "blank" });
  } else if (tool === "draft_fork") {
    captureServerEvent(analytics, uid, "resume_forked", { channel: "mcp" });
  } else if (tool === "export_latex" || tool === "export_latex_zip" || tool === "export_docx") {
    captureServerEvent(analytics, uid, "resume_exported", {
      channel: "mcp",
      format: tool === "export_docx" ? "word" : "latex",
      actor: "owner",
    });
  } else if (tool === "publish") {
    captureServerEvent(analytics, uid, "resume_published", { channel: "mcp" });
  } else if (tool === "review_start") {
    captureServerEvent(analytics, uid, "review_started", { channel: "mcp" });
  }
}

async function mcp(req: Request, db: ResumeDatabase, origin: string, local: boolean, edge?: PdfEdge,fontAssets?:PortableFontFetcher, reviewEnv?: WorkerEnvironment<WorkerDatabase>, analytics?: ServerAnalyticsContext): Promise<Response> {
  if (req.headers.has("origin") && req.headers.get("origin") !== origin)
    return json({ error: "Invalid origin" }, 403);
  const auth = await authenticate(req, db);
  if (!auth) return challenge(req);
  if (req.method !== "POST")
    return new Response(null, { status: 405, headers: { Allow: "POST" } });
  const client = await mcpClientName(req, db);
  const server = new McpServer({ name: "resume-ai", version: "0.1.0" });
  const call = operations(
    db,
    auth.uid,
    origin,
    local,
    false,
    fontAssets,
    reviewEnv ? { AI: reviewEnv.AI, KNOWLEDGE_AI_ENABLED: reviewEnv.KNOWLEDGE_AI_ENABLED } : undefined,
  );
  for (const [key, { scope, ...config }] of Object.entries(catalog)) {
    const selection =
      key.startsWith("selection_") && auth.scopes.includes("selection");
    if (
      !selection &&
      (!auth.scopes.includes(scope) || !auth.scopes.includes("read"))
    )
      continue;
    server.registerTool(
      key,
      {
        ...config,
        annotations: {
          readOnlyHint: scope === "read",
          destructiveHint: key === "remove" || key === "publish" || key === "edge_delete",
          openWorldHint: key === "publish",
        },
      },
      async (args) => {
        const started = Date.now();
        try {
          const result: unknown = await call(key, args);
          queuePdfWarm(edge, db, origin, key, args);
          const output = mcpResult(key, args, result);
          trackMcpTool(analytics, auth.uid, key, client, started, true);
          trackMcpMutation(analytics, auth.uid, key, args);
          return { content: [{ type: "text", text: JSON.stringify(output) }] };
        } catch (error) {
          trackMcpTool(analytics, auth.uid, key, client, started, false);
          throw error;
        }
      },
    );
  }
  if (reviewEnv && hostedReviewAvailable(reviewEnv) && hasReviewScope(auth.scopes)) {
    const handler = hostedReviewRoute(reviewEnv, "mcp");
    for (const [name, config] of Object.entries(reviewMcpTools)) {
      server.registerTool(name, {
        description: config.description, inputSchema: config.schema.shape,
        annotations: { readOnlyHint: name === "review_status" || name === "review_history", openWorldHint: name === "review_start" },
      }, async (args: unknown) => {
        const started = Date.now();
        try {
          const result = await invokeReviewMcp(auth, name as keyof typeof reviewMcpTools, args, origin, handler);
          trackMcpTool(analytics, auth.uid, name, client, started, result.ok);
          if (result.ok) trackMcpMutation(analytics, auth.uid, name, args);
          return { content:[{type:"text" as const,text: JSON.stringify(await result.json())}], isError:!result.ok };
        } catch (error) {
          trackMcpTool(analytics, auth.uid, name, client, started, false);
          throw error;
        }
      });
    }
  }
  const transport = new Transport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(transport);
  return transport.handleRequest(req);
}
function mcpResult(key: string, args: unknown, result: unknown): unknown {
  if (key === "block_propose") {
    const request: unknown =
      isRecord(result) && Array.isArray(result.requests)
        ? result.requests.at(-1)
        : undefined;
    if (!isRecord(request) || typeof request.id !== "string")
      throw new Error("Proposal created without a request ID");
    return {
      requestId: request.id,
      reviewRequired: true,
      ...(isRecord(request.groundings) ? { groundings: request.groundings } : {}),
    };
  }
  if (key === "selection_propose") {
    if (!isRecord(args) || typeof args.requestId !== "string")
      throw new Error("Selection proposal is missing its request ID");
    const request =
      isRecord(result) && Array.isArray(result.requests)
        ? result.requests.find((item) => isRecord(item) && item.id === args.requestId)
        : undefined;
    return {
      queued: true,
      requestId: args.requestId,
      ...(isRecord(request) && isRecord(request.groundings) ? { groundings: request.groundings } : {}),
    };
  }
  return result;
}

function validationMessage(error: unknown): string {
  if (isRecord(error) && Array.isArray(error.issues)) {
    const issue: unknown = error.issues[0];
    if (isRecord(issue) && typeof issue.message === "string") return issue.message;
  }
  return error instanceof Error ? error.message : "Unable to process request";
}

export async function handle(
  req: Request, env: WorkerEnvironment, local = false,
  edge?: PdfEdge,
): Promise<Response> {
  const { pathname: path, origin, searchParams, hostname } = new URL(req.url), db = env.DB;
  const analytics: ServerAnalyticsContext = {
    hostname,
    key: env.VITE_POSTHOG_KEY,
    host: env.VITE_POSTHOG_HOST,
    waitUntil: edge?.waitUntil,
  };
  if(path==="/api/reviews/capability")return hostedReviewCapability(req,{...env,DB:db as WorkerDatabase},local);
  if (path === "/api/google-font") return serveGoogleFont(req);
  if (path === "/api/feedback/rating") return privateFeedbackRoute(req, analytics, "rating");
  if (path === "/api/feedback") return privateFeedbackRoute(req, analytics, "note");
  if (path === "/api/auth-config") {
    if (env.FIREBASE_PROJECT !== stagingFirebase.projectId) return json({ error: "Not found" }, 404);
    if (req.method !== "GET") return json({ error: "GET required" }, 405);
    return json(stagingFirebase);
  }
  // Static asset binding only; never proxy a user-supplied or remote URL.
  const fontAssets:PortableFontFetcher|undefined=env.ASSETS?(path,init)=>{
    if(!isPortableFontAsset(path)&&!isHistoricalFontAsset(path))throw Error("Unknown licensed font asset");
    return env.ASSETS!.fetch(new Request(new URL(path,origin),{method:"GET",signal:init?.signal}));
  }:undefined;
  if (path === "/mcp") return mcp(req, db, origin, local, edge,fontAssets, "batch" in db && typeof db.batch === "function" ? { ...env, DB: db as WorkerDatabase } : undefined, analytics);
  if (path.startsWith("/api/__resume-pdf-edge/")) return json({ error: "Not found" }, 404);
  if (path.startsWith("/api/public/")) {
    if (req.method !== "GET" && req.method !== "HEAD")
      return json({ error: "GET or HEAD required" }, 405);
    const route = /^\/api\/public\/([a-z0-9-]{1,60})(\/pdf)?$/u.exec(path);
    const row = route && await currentPublication(db, route[1]);
    if (!row) return json({ error: "This resume is unavailable." }, 404);
    const guard = publicRevisionGuard(searchParams);
    // A pinned public URL must match the current live publication, including
    // draft identity when supplied. Never look up an arbitrary old revision
    // through a public path, even if the slug and revision are well formed.
    if (!guard || !publicRevisionMatches(guard, {
      revision: row.revision,
      ...(guard.draftId !== undefined && { id: parseStoredDraft(row.data).id }),
    })) return json({ error: "This resume revision is no longer available." }, 404);
    if (route[2]) return publicPdf(req, db, row, edge?.cache, edge?.waitUntil);
    if (req.method === "HEAD") return new Response(null, {
      headers: { "Content-Type": "application/json", "Cache-Control": "private, no-store" },
    });
    return json({
      ...projectPublic(parseStoredDraft(row.data)),
      ...(row.artifact && { pdfUrl: "/api/public/" + route[1] + "/pdf?revision=" + row.revision }),
    });
  }
  const account = await identify(req, env.FIREBASE_PROJECT, local);
  if (
    path.startsWith("/oauth/") ||
    path.startsWith("/.well-known/") ||
    path === "/api/grants"
  )
    return oauth(req, db, account?.uid, account?.label, analytics,
      "batch" in db && typeof db.batch === "function" && hostedReviewAvailable({...env, DB:db as WorkerDatabase}));
  if (path === "/api/__review-calibration") {
    if (local || !("batch" in db) || typeof db.batch !== "function") return json({error:"NOT_FOUND"},404);
    return calibrationOperator(req,{...env,DB:db as WorkerDatabase},account?.uid??"");
  }
  // Guest review is retired as a user-facing workflow. No session cookie,
  // quote, start, debit or provider can be created through these legacy URLs.
  // Retain historical records and internal compatibility tests.
  if (path.startsWith("/api/reviews/guest/")) {
    return json({error:account?"USE_ACCOUNT_REVIEW":"AUTH_REQUIRED"},account?409:401);
  }
  if (path.startsWith("/api/reviews/feedback/")) {
    if (!account) return json({error:"AUTH_REQUIRED"},401);
    return reviewFeedbackRoute(req,db,account.uid);
  }
  if (path.startsWith("/api/reviews/local/")) {
    if (!account) return json({ error: "AUTH_REQUIRED" }, 401);
    return localReviewRoute(req,db,account.uid);
  }
  if (path.startsWith("/api/reviews/")) {
    if (!account) return json({ error: "AUTH_REQUIRED" }, 401);
    if (!("batch" in db) || typeof db.batch !== "function") return json({ error: "HOSTED_REVIEW_DISABLED", enabled: false }, 503);
    const reviewed = await hostedReviewRoute({ ...env, DB: db as WorkerDatabase })(req, account.uid);
    if (path === "/api/reviews/start" && reviewed.ok) {
      captureServerEvent(analytics, account.uid, "review_started", { channel: "web" });
    }
    return reviewed;
  }
  if (!account) return json({ error: "Sign in required" }, 401);
  const { uid } = account;
  if (path === "/api/jobos-transfer-config") {
    if (req.method !== "GET") return json({ error: "GET required" }, 405);
    return json({ origins: jobosTransferOrigins(env, local) });
  }
  if (req.method !== "POST") return json({ error: "POST required" }, 405);
  try {
    const key = path.slice(5);
    if (path === "/api/jobos-transfer") return await jobosTransferReceipt(req, env, uid, local);
    if (key === "publish" && Number(req.headers.get("Content-Length")) > maxPublishedPdfBase64 + 4096)
      return json({ error: "Publish requires a PDF under 1.5 MB" }, 413);
    const input: unknown = await req.json();
    if (key === "draft_lock" && req.headers.get("Origin") !== origin)
      return json({ error: "Change the lock from the signed-in editor" }, 403);
    const result = await operations(
      db,
      uid,
      origin,
      local,
      true,
      fontAssets,
      { AI: env.AI, KNOWLEDGE_AI_ENABLED: env.KNOWLEDGE_AI_ENABLED },
    )(key, input);
    queuePdfWarm(edge, db, origin, key, input);
    return json(result);
  } catch (e) {
    return json({ error: validationMessage(e) }, 400);
  }
}
export default { fetch: (req: Request, env: WorkerEnvironment) => handle(req, env) };
