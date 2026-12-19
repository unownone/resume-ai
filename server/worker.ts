import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport as Transport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { createRemoteJWKSet, jwtVerify } from "jose";
import stagingFirebase from "../web/firebase-staging.json" with { type: "json" };
import { oauth, authenticate, challenge } from "./oauth.ts";
import { operations, catalog, project, parseStoredDraft } from "./service.ts";
import { isRecord } from "./contracts.ts";
import type { ResumeDatabase, WorkerEnvironment } from "./contracts.ts";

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
async function identify(req: Request, project: string | undefined, local: boolean): Promise<string | undefined> {
  const token = req.headers.get("Authorization")?.match(/^Bearer (.+)$/)?.[1];
  if (local && token === "dev") return "demo";
  if (!project || !token) return;
  try {
    const { payload } = await jwtVerify(token, keys, {
      issuer: "https://securetoken.google.com/" + project,
      audience: project,
      algorithms: ["RS256"],
      requiredClaims: ["iat", "sub", "exp"],
    });
    if (isRecord(payload.firebase) && payload.firebase.sign_in_provider === "google.com") {
      return payload.sub;
    }
  } catch {}
}
async function mcp(req: Request, db: ResumeDatabase, origin: string, local: boolean): Promise<Response> {
  if (req.headers.has("origin") && req.headers.get("origin") !== origin)
    return json({ error: "Invalid origin" }, 403);
  const auth = await authenticate(req, db);
  if (!auth) return challenge(req);
  if (req.method !== "POST")
    return new Response(null, { status: 405, headers: { Allow: "POST" } });
  const server = new McpServer({ name: "resume-ai", version: "0.1.0" });
  const call = operations(db, auth.uid, origin, local);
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
          destructiveHint: key === "remove" || key === "publish",
          openWorldHint: key === "publish",
        },
      },
      async (args) => {
        const result: unknown = await call(key, args);
        const output = mcpResult(key, args, result);
        return { content: [{ type: "text", text: JSON.stringify(output) }] };
      },
    );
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
    return { requestId: request.id, reviewRequired: true };
  }
  if (key === "selection_propose") {
    if (!isRecord(args) || typeof args.requestId !== "string")
      throw new Error("Selection proposal is missing its request ID");
    return { queued: true, requestId: args.requestId };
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

export async function handle(req: Request, env: WorkerEnvironment, local = false): Promise<Response> {
  const { pathname: path, origin } = new URL(req.url),
    db = env.DB;
  if (path === "/api/auth-config") {
    if (env.FIREBASE_PROJECT !== stagingFirebase.projectId) return json({ error: "Not found" }, 404);
    if (req.method !== "GET") return json({ error: "GET required" }, 405);
    return json(stagingFirebase);
  }
  if (path === "/mcp") return mcp(req, db, origin, local);
  if (path.startsWith("/api/public/")) {
    const row = await db
      .prepare(
        "SELECT r.data FROM publications p JOIN revisions r ON r.uid=p.uid AND r.draft=p.draft AND r.revision=p.revision WHERE p.slug=?",
      )
      .bind(path.slice(12))
      .first<{ data: string }>();
    if (!row) return json({ error: "This resume is unavailable." }, 404);
    return json(project(parseStoredDraft(row.data)));
  }
  const uid = await identify(req, env.FIREBASE_PROJECT, local);
  if (
    path.startsWith("/oauth/") ||
    path.startsWith("/.well-known/") ||
    path === "/api/grants"
  )
    return oauth(req, db, uid);
  if (!uid) return json({ error: "Sign in required" }, 401);
  if (req.method !== "POST") return json({ error: "POST required" }, 405);
  try {
    const key = path.slice(5);
    const input: unknown = await req.json();
    return json(await operations(db, uid, origin, local)(key, input));
  } catch (e) {
    return json({ error: validationMessage(e) }, 400);
  }
}
export default { fetch: (req: Request, env: WorkerEnvironment) => handle(req, env) };
