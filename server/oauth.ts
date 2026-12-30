import { isRecord } from "./contracts.ts";
import type { ResumeDatabase } from "./contracts.ts";
import { captureServerEvent, mcpClientLabel, type ServerAnalyticsContext } from "./analytics.ts";

type FormFields = Partial<Record<string, string>>;
interface ClientRow {
  id: string;
  name: string;
  redirects: string;
  allows_refresh: 0 | 1;
}
interface TokenGrantRow {
  uid: string;
  scope: string;
  expires_at: number;
}
interface AccessGrantRow {
  uid: string;
  scope: string;
}
interface ListedGrantsRow {
  grants: string;
}

// OAuth public clients use an authorization code with S256 PKCE. Only the
// first-party consent and grant routes receive a verified Firebase UID.
// New scope remains undiscoverable while hosted review is gated off. Existing
// tokens and permissions are not widened. Consent UI must explicitly describe
// hosted review transmission/credits before enabling the policy.
const baseScopes = ["read", "write", "publish", "selection"];
const ACCESS_SECONDS = 3600;
const REFRESH_SECONDS = 30 * 86400;
const now = () => Math.floor(Date.now() / 1000);
const base64url = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
const random = () => base64url(crypto.getRandomValues(new Uint8Array(32)));
const digest = async (s: string): Promise<string> =>
  base64url(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)),
    ),
  );
const json = (data: unknown, status = 200, headers: Record<string, string> = {}): Response =>
  Response.json(data, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      ...headers,
    },
  });

class OAuthError extends Error {
  readonly status: number;

  constructor(code: string, status = 400) {
    super(code);
    this.status = status;
  }
}
function requireValue(condition: unknown, code = "invalid_request", status?: number): asserts condition {
  if (!condition) throw new OAuthError(code, status);
}

function parameters(params: URLSearchParams): FormFields {
  for (const key of new Set(params.keys()))
    requireValue(params.getAll(key).length === 1);
  return Object.fromEntries(params);
}

function body(req: Request): Promise<Record<string, unknown>>;
function body(req: Request, mime: "application/x-www-form-urlencoded"): Promise<FormFields>;
async function body(req: Request, mime = "application/json"): Promise<Record<string, unknown>> {
  requireValue(
    req.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ===
      mime,
  );
  requireValue(Number(req.headers.get("content-length")) <= 16384);
  const raw = await req.text();
  requireValue(raw.length <= 16384);
  if (mime !== "application/json") return parameters(new URLSearchParams(raw));
  try {
    const data: unknown = JSON.parse(raw);
    if (isRecord(data)) return data;
  } catch {}
  throw new OAuthError("invalid_request");
}

function validRedirect(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 2048 || /[\s#\\]/.test(value))
    return false;
  try {
    const url = new URL(value);
    if (url.username || url.password) return false;
    return (
      url.protocol === "https:" ||
      (url.protocol === "http:" &&
        ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
    );
  } catch {
    return false;
  }
}

async function register(req: Request, db: ResumeDatabase): Promise<Response> {
  const {
    redirect_uris,
    client_name = "Unnamed MCP client",
    token_endpoint_auth_method = "none",
    grant_types = ["authorization_code"],
    response_types = ["code"],
  } = await body(req);
  requireValue(
    Array.isArray(redirect_uris) &&
      redirect_uris.length > 0 &&
      redirect_uris.length <= 8 &&
      redirect_uris.every(validRedirect),
    "invalid_redirect_uri",
  );
  requireValue(
    typeof client_name === "string" &&
      client_name.trim() &&
      client_name.length <= 100 &&
      !/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(client_name) &&
      token_endpoint_auth_method === "none" &&
      Array.isArray(grant_types) &&
      grant_types.includes("authorization_code") &&
      grant_types.every((g) =>
        ["authorization_code", "refresh_token"].includes(g),
      ) &&
      Array.isArray(response_types) &&
      response_types.length === 1 &&
      response_types[0] === "code",
    "invalid_client_metadata",
  );
  const client_id = crypto.randomUUID();
  const client_id_issued_at = now();
  await db
    .prepare(
      "INSERT INTO oauth_clients(id,name,redirects,allows_refresh,created_at) VALUES(?,?,?,?,?)",
    )
    .bind(
      client_id,
      client_name,
      JSON.stringify(redirect_uris),
      Number(grant_types.includes("refresh_token")),
      client_id_issued_at,
    )
    .run();
  return json(
    {
      client_id,
      client_id_issued_at,
      client_name,
      redirect_uris,
      token_endpoint_auth_method,
      grant_types,
      response_types,
    },
    201,
  );
}

async function authorize(req: Request, db: ResumeDatabase, uid: string | undefined, url: URL, label: string | undefined, scopesSupported: readonly string[]): Promise<Response> {
  const p = parameters(url.searchParams);
  const client = await db
    .prepare("SELECT * FROM oauth_clients WHERE id=?")
    .bind(p.client_id || "")
    .first<ClientRow>();
  const redirects: unknown = client ? JSON.parse(client.redirects) : null;
  requireValue(client && p.redirect_uri && Array.isArray(redirects) && redirects.includes(p.redirect_uri));
  requireValue(p.response_type === "code", "unsupported_response_type");
  requireValue(
    p.code_challenge_method === "S256" &&
      typeof p.code_challenge === "string" && /^[\w-]{43}$/.test(p.code_challenge),
  );
  requireValue(!p.state || p.state.length <= 2048);
  const resource = url.origin + "/mcp";
  requireValue((p.resource ?? resource) === resource, "invalid_target");
  const scopes = [...new Set((p.scope ?? "read").split(" "))];
  requireValue(
    scopes.every((s) => scopesSupported.includes(s)) && (!scopes.includes("review") || scopes.includes("read")),
    "invalid_scope",
  );
  const scope = scopes.join(" ");
  if (url.pathname === "/oauth/consent") {
    return json({
      client_name: client.name,
      redirect_uri: p.redirect_uri,
      scope,
      resource,
    });
  }
  if (req.method === "GET") {
    return new Response(null, {
      status: 302,
      headers: {
        Location: "/authorize" + url.search,
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
      },
    });
  }
  requireValue(uid, "access_denied", 401);
  const { decision } = await body(req);
  requireValue(decision === "allow" || decision === "deny");
  const redirect = new URL(p.redirect_uri);
  if (decision === "allow") {
    if (label) {
      await db.prepare(`INSERT INTO oauth_account_labels(uid,label) VALUES(?,?)
        ON CONFLICT(uid) DO UPDATE SET label=excluded.label`).bind(uid, label).run();
    }
    const code = random();
    const created = now();
    await db
      .prepare(
        `INSERT INTO oauth_grants
      (id,uid,client_id,redirect_uri,resource,scope,created_at,expires_at,code_hash,challenge)
      VALUES(?,?,?,?,?,?,?,?,?,?)`,
      )
      .bind(
        crypto.randomUUID(),
        uid,
        client.id,
        p.redirect_uri,
        resource,
        scope,
        created,
        created + 300,
        await digest(code),
        p.code_challenge,
      )
      .run();
    redirect.searchParams.set("code", code);
  } else {
    redirect.searchParams.set("error", "access_denied");
  }
  if (p.state !== undefined) redirect.searchParams.set("state", p.state);
  redirect.searchParams.set("iss", url.origin);
  return json({ redirect_uri: redirect.href });
}

async function token(
  req: Request,
  db: ResumeDatabase,
  resource: string,
  analytics?: ServerAnalyticsContext,
): Promise<Response> {
  const p = await body(req, "application/x-www-form-urlencoded");
  requireValue((p.resource ?? resource) === resource, "invalid_target");
  requireValue(
    !req.headers.has("authorization") && !p.client_secret && p.client_id,
    "invalid_client",
  );
  const client = await db
    .prepare("SELECT * FROM oauth_clients WHERE id=?")
    .bind(p.client_id)
    .first<ClientRow>();
  requireValue(client, "invalid_client");
  const access = random();
  const refresh = client.allows_refresh ? random() : null;
  const time = now();
  const accessExpiry = time + ACCESS_SECONDS;
  const hashes = [
    await digest(access),
    accessExpiry,
    refresh && (await digest(refresh)),
  ];
  let grant: TokenGrantRow | null;
  if (p.grant_type === "authorization_code") {
    requireValue(
      p.code &&
        p.redirect_uri &&
        typeof p.code_verifier === "string" && /^[a-zA-Z0-9._~-]{43,128}$/.test(p.code_verifier),
      "invalid_grant",
    );
    grant = await db
      .prepare(
        `UPDATE oauth_grants SET access_hash=?,access_expires_at=?,
      refresh_hash=?,code_hash=NULL,expires_at=?
      WHERE code_hash=? AND client_id=? AND redirect_uri=? AND resource=? AND challenge=?
      AND expires_at>? RETURNING uid,scope,expires_at`,
      )
      .bind(
        ...hashes,
        refresh ? time + REFRESH_SECONDS : accessExpiry,
        await digest(p.code),
        client.id,
        p.redirect_uri,
        resource,
        await digest(p.code_verifier),
        time,
      )
      .first<TokenGrantRow>();
  } else if (p.grant_type === "refresh_token") {
    requireValue(refresh && p.refresh_token, "invalid_grant");
    const previous = await digest(p.refresh_token);
    grant = await db
      .prepare(
        `UPDATE oauth_grants SET access_hash=?,access_expires_at=?,
      refresh_hash=? WHERE refresh_hash=? AND client_id=? AND resource=? AND expires_at>?
      AND (? IS NULL OR scope=?) RETURNING uid,scope,expires_at`,
      )
      .bind(
        ...hashes,
        previous,
        client.id,
        resource,
        time,
        p.scope ?? null,
        p.scope ?? null,
      )
      .first<TokenGrantRow>();
    if (!grant) {
      // A replay of a rotated credential revokes the associated token family.
      await db
        .prepare(
          `DELETE FROM oauth_grants WHERE client_id=? AND resource=? AND
        id=(SELECT grant_id FROM oauth_used_refresh WHERE hash=?)`,
        )
        .bind(client.id, resource, previous)
        .run();
    }
  } else {
    throw new OAuthError("unsupported_grant_type");
  }
  requireValue(grant, "invalid_grant");
  if (analytics && p.grant_type === "authorization_code" && grant.uid) {
    captureServerEvent(analytics, grant.uid, "mcp_oauth_connected", {
      client: mcpClientLabel(client.name),
    });
  }
  return json({
    access_token: access,
    token_type: "Bearer",
    scope: grant.scope,
    expires_in: Math.min(grant.expires_at, accessExpiry) - time,
    ...(refresh && { refresh_token: refresh }),
  });
}

export async function oauthClientName(req: Request, db: ResumeDatabase): Promise<string | undefined> {
  const value = req.headers
    .get("authorization")
    ?.match(/^Bearer ([\w-]{43})$/i)?.[1];
  if (!value) return undefined;
  const row = await db
    .prepare(
      `SELECT c.name AS name FROM oauth_grants g JOIN oauth_clients c ON c.id=g.client_id
       WHERE g.access_hash=?`,
    )
    .bind(await digest(value))
    .first<{ name: string }>();
  return row?.name;
}

export async function authenticate(req: Request, db: ResumeDatabase): Promise<{ uid: string; scopes: string[] } | null> {
  const value = req.headers
    .get("authorization")
    ?.match(/^Bearer ([\w-]{43})$/i)?.[1];
  if (!value) return null;
  const time = now();
  const grant = await db
    .prepare(
      `SELECT uid,scope FROM oauth_grants WHERE
    access_hash=? AND resource=? AND access_expires_at>? AND expires_at>?`,
    )
    .bind(await digest(value), new URL(req.url).origin + "/mcp", time, time)
    .first<AccessGrantRow>();
  return grant ? { uid: grant.uid, scopes: grant.scope.split(" ") } : null;
}

export function challenge(req: Request): Response {
  const metadata =
    new URL(req.url).origin + "/.well-known/oauth-protected-resource/mcp";
  return json({ error: "invalid_token" }, 401, {
    "WWW-Authenticate": 'Bearer resource_metadata="' + metadata + '"',
  });
}

export async function oauth(
  req: Request,
  db: ResumeDatabase,
  uid?: string,
  label?: string,
  analytics?: ServerAnalyticsContext,
  reviewAvailable = false,
): Promise<Response> {
  const scopesSupported = reviewAvailable ? [...baseScopes, "review"] : baseScopes;
  const url = new URL(req.url);
  const { pathname: path, origin } = url;
  const resource = origin + "/mcp";
  const get = req.method === "GET";
  const post = req.method === "POST";
  try {
    if (
      get &&
      (path === "/.well-known/oauth-protected-resource/mcp" ||
        path === "/.well-known/oauth-protected-resource")
    ) {
      return json({
        resource,
        authorization_servers: [origin],
        bearer_methods_supported: ["header"],
        scopes_supported: scopesSupported,
      });
    }
    if (get && path === "/.well-known/oauth-authorization-server") {
      return json({
        issuer: origin,
        authorization_endpoint: origin + "/oauth/authorize",
        registration_endpoint: origin + "/oauth/register",
        token_endpoint: origin + "/oauth/token",
        revocation_endpoint: origin + "/oauth/revoke",
        response_types_supported: ["code"],
        grant_types_supported: ["authorization_code", "refresh_token"],
        token_endpoint_auth_methods_supported: ["none"],
        revocation_endpoint_auth_methods_supported: ["none"],
        code_challenge_methods_supported: ["S256"],
        scopes_supported: scopesSupported,
        authorization_response_iss_parameter_supported: true,
      });
    }
    if (post && path === "/oauth/register") return await register(req, db);
    if (post && path === "/oauth/token") return await token(req, db, resource, analytics);
    if (post && path === "/oauth/revoke") {
      const p = await body(req, "application/x-www-form-urlencoded");
      requireValue(p.token && p.client_id);
      const hash = await digest(p.token);
      const existing = await db
        .prepare(
          `SELECT uid FROM oauth_grants WHERE client_id=? AND resource=? AND
        (access_hash=? OR refresh_hash=?)`,
        )
        .bind(p.client_id, resource, hash, hash)
        .first<{ uid: string }>();
      await db
        .prepare(
          `DELETE FROM oauth_grants WHERE client_id=? AND resource=? AND
        (access_hash=? OR refresh_hash=?)`,
        )
        .bind(p.client_id, resource, hash, hash)
        .run();
      if (analytics && existing?.uid) {
        captureServerEvent(analytics, existing.uid, "mcp_oauth_disconnected", { reason: "revoke" });
      }
      return json({});
    }
    if (post || req.method === "DELETE") {
      requireValue(
        !req.headers.has("origin") || req.headers.get("origin") === origin,
        "access_denied",
        403,
      );
    }
    if (
      ((get || post) && path === "/oauth/authorize") ||
      (get && path === "/oauth/consent")
    ) {
      return await authorize(req, db, uid, url, label, scopesSupported);
    }
    if (path === "/api/grants") {
      requireValue(uid, "access_denied", 401);
      if (get) {
        const row = await db
          .prepare(
            `SELECT json_group_array(json_object(
          'id',g.id,'client_name',c.name,'scope',g.scope,'created_at',g.created_at,
          'expires_at',g.expires_at)) AS grants FROM oauth_grants g
          JOIN oauth_clients c ON c.id=g.client_id WHERE g.uid=? AND g.resource=?
          AND g.expires_at>? AND g.access_hash IS NOT NULL`,
          )
          .bind(uid, resource, now())
          .first<ListedGrantsRow>();
        if (!row) throw Error("Unable to list grants");
        const grants: unknown = JSON.parse(row.grants);
        return json({ grants });
      }
      if (req.method === "DELETE") {
        const { id } = parameters(url.searchParams);
        requireValue(id);
        const removed = await db
          .prepare(
            "DELETE FROM oauth_grants WHERE uid=? AND resource=? AND id=? RETURNING id",
          )
          .bind(uid, resource, id)
          .first();
        if (analytics && uid && removed) {
          captureServerEvent(analytics, uid, "mcp_oauth_disconnected", { reason: "owner" });
        }
        return json({ revoked: Boolean(removed) });
      }
    }
    return json({ error: "not_found" }, 404);
  } catch (e) {
    if (e instanceof OAuthError) return json({ error: e.message }, e.status);
    throw e;
  }
}
