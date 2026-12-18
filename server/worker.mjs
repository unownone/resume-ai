import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport as Transport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { oauth, authenticate, challenge } from "./oauth.mjs";
import { operations, catalog, project } from "./service.mjs";
const keys = createRemoteJWKSet(
  new URL(
    "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com",
  ),
);
const json = (body, status = 200) =>
  Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
async function identify(req, project, local) {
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
    if (payload.firebase?.sign_in_provider === "google.com") return payload.sub;
  } catch {}
}
async function mcp(req, db, origin, local) {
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
        const result = await call(key, args);
        const output =
          key === "block_propose"
            ? { requestId: result.requests.at(-1).id, reviewRequired: true }
            : key === "selection_propose"
              ? { queued: true, requestId: args.requestId }
              : result;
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
export async function handle(req, env, local = false) {
  const { pathname: path, origin } = new URL(req.url),
    db = env.DB;
  if (path === "/mcp") return mcp(req, db, origin, local);
  if (path.startsWith("/api/public/")) {
    const row = await db
      .prepare(
        "SELECT r.data FROM publications p JOIN revisions r ON r.uid=p.uid AND r.draft=p.draft AND r.revision=p.revision WHERE p.slug=?",
      )
      .bind(path.slice(12))
      .first();
    return row
      ? json(project(JSON.parse(row.data)))
      : json({ error: "This resume is unavailable." }, 404);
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
    return json(
      await operations(db, uid, origin, local)(key, await req.json()),
    );
  } catch (e) {
    return json({ error: e.issues?.[0]?.message || e.message }, 400);
  }
}
export default { fetch: (req, env) => handle(req, env) };
