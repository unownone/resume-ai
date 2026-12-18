import test from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { database } from "./local-db.mjs";
import { oauth, challenge, authenticate } from "./oauth.mjs";

const issuer = "https://resume.example";
const resource = issuer + "/mcp";
const redirect_uri = "http://127.0.0.1:4000/callback";
const post = (payload) => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(payload),
});
const bearer = (token) =>
  new Request(resource, { headers: { Authorization: "Bearer " + token } });

async function fixture() {
  const db = database();
  const send = (path, init, uid) =>
    oauth(new Request(issuer + path, init), db, uid);
  const registered = await send(
    "/oauth/register",
    post({
      client_name: "Inspector",
      redirect_uris: [redirect_uri],
      grant_types: ["authorization_code", "refresh_token"],
    }),
  );
  assert.equal(registered.status, 201);
  const { client_id } = await registered.json();
  const code_verifier = randomBytes(48).toString("base64url");
  const params = {
    client_id,
    redirect_uri,
    response_type: "code",
    code_challenge_method: "S256",
    resource,
    code_challenge: createHash("sha256")
      .update(code_verifier)
      .digest("base64url"),
    scope: "read write",
    state: "client-state",
  };
  const query = "?" + new URLSearchParams(params);
  const consent = (decision = "allow", uid = "owner") =>
    send("/oauth/authorize" + query, post({ decision }), uid);
  const issue = async () => {
    const reply = await (await consent()).json();
    const redirect = new URL(reply.redirect_uri);
    assert.equal(redirect.searchParams.get("state"), params.state);
    return {
      client_id,
      redirect_uri,
      resource,
      code_verifier,
      grant_type: "authorization_code",
      code: redirect.searchParams.get("code"),
    };
  };
  const exchange = (payload, path = "/oauth/token") =>
    send(path, { method: "POST", body: new URLSearchParams(payload) });
  return { db, send, client_id, params, query, consent, issue, exchange };
}

test("discovery, registered callback, consent and explicit denial", async () => {
  const { send, query, consent } = await fixture();
  const unauthorized = challenge(new Request(resource));
  assert.equal(unauthorized.status, 401);
  const metadata = unauthorized.headers.get("www-authenticate").split('"')[1];
  const protectedResource = await (
    await send(new URL(metadata).pathname)
  ).json();
  assert.equal(protectedResource.resource, resource);
  const server = await (
    await send("/.well-known/oauth-authorization-server")
  ).json();
  assert.deepEqual(server.code_challenge_methods_supported, ["S256"]);
  const login = await send("/oauth/authorize" + query);
  assert.equal(login.headers.get("location"), "/authorize" + query);
  const review = await (await send("/oauth/consent" + query)).json();
  assert.deepEqual(review, {
    client_name: "Inspector",
    redirect_uri,
    resource,
    scope: "read write",
  });
  assert.equal((await consent("allow", null)).status, 401);
  const denied = new URL((await (await consent("deny")).json()).redirect_uri);
  assert.equal(denied.searchParams.get("error"), "access_denied");
  assert.equal(denied.searchParams.has("code"), false);
});

test("invalid client redirects, scopes, resources, PKCE and cross-origin consent are rejected", async () => {
  const { send, params, query } = await fixture();
  for (const uri of [
    "http://app.example",
    "javascript:alert(1)",
    "https://user@example.org",
    "https://app.example/#x",
  ]) {
    assert.equal(
      (await send("/oauth/register", post({ redirect_uris: [uri] }))).status,
      400,
    );
  }
  for (const bad of [
    { redirect_uri: redirect_uri + "/extra" },
    { scope: "admin" },
    { resource: issuer + "/other" },
    { code_challenge_method: "plain" },
    { code_challenge: "" },
  ]) {
    const q = new URLSearchParams({ ...params, ...bad });
    assert.equal((await send("/oauth/authorize?" + q)).status, 400);
  }
  assert.equal(
    (await send("/oauth/authorize" + query + "&scope=publish")).status,
    400,
  );
  const attempt = post({ decision: "allow" });
  attempt.headers.Origin = "https://attacker.example";
  assert.equal(
    (await send("/oauth/authorize" + query, attempt, "owner")).status,
    403,
  );
});

test("code redemption binds redirect, client, verifier and audience and is single-use", async () => {
  const { db, issue, exchange } = await fixture();
  const args = await issue();
  for (const bad of [
    { code_verifier: "X".repeat(43) },
    { resource: "https://other.example/mcp" },
    { redirect_uri: redirect_uri + "/extra" },
    { client_id: "unknown" },
  ]) {
    assert.equal((await exchange({ ...args, ...bad })).status, 400);
  }
  const replies = await Promise.all([exchange(args), exchange(args)]);
  assert.deepEqual(replies.map((r) => r.status).sort(), [200, 400]);
  const token = await replies.find((r) => r.ok).json();
  assert.equal(token.expires_in, 3600);
  const req = bearer(token.access_token);
  assert.deepEqual(await authenticate(req, db), {
    uid: "owner",
    scopes: ["read", "write"],
  });
  assert.equal(
    await authenticate(new Request("https://other.example/mcp", req), db),
    null,
  );
  const stored = await db.prepare("SELECT * FROM oauth_grants").first();
  assert.equal(stored.code_hash, null);
  assert.notEqual(stored.access_hash, token.access_token);
  assert.notEqual(stored.refresh_hash, token.refresh_token);
});

test("expiry, refresh rotation and replay invalidate old credentials", async () => {
  const { db, issue, exchange, client_id } = await fixture();
  const expired = await issue();
  db.exec("UPDATE oauth_grants SET expires_at=0");
  assert.equal((await exchange(expired)).status, 400);
  const token = await (await exchange(await issue())).json();
  db.exec("UPDATE oauth_grants SET access_expires_at=0");
  assert.equal(await authenticate(bearer(token.access_token), db), null);
  const refresh = {
    grant_type: "refresh_token",
    client_id,
    refresh_token: token.refresh_token,
  };
  assert.equal((await exchange({ ...refresh, scope: "publish" })).status, 400);
  const next = await (await exchange(refresh)).json();
  assert.notEqual(next.refresh_token, token.refresh_token);
  assert.ok(await authenticate(bearer(next.access_token), db));
  assert.equal((await exchange(refresh)).status, 400);
  assert.equal(await authenticate(bearer(next.access_token), db), null);
});

test("only the owner can list or revoke a grant and client revocation also invalidates refresh", async () => {
  const { db, issue, exchange, send, client_id } = await fixture();
  const token = await (await exchange(await issue())).json();
  assert.equal((await send("/api/grants")).status, 401);
  const grants = async (uid) =>
    (await (await send("/api/grants", {}, uid)).json()).grants;
  assert.deepEqual(await grants("other"), []);
  const [grant] = await grants("owner");
  const revoke = (uid) =>
    send("/api/grants?id=" + grant.id, { method: "DELETE" }, uid);
  assert.equal((await (await revoke("other")).json()).revoked, false);
  assert.ok(await authenticate(bearer(token.access_token), db));
  assert.equal((await (await revoke("owner")).json()).revoked, true);
  assert.equal(await authenticate(bearer(token.access_token), db), null);
  const next = await (await exchange(await issue())).json();
  assert.ok(
    (await exchange({ client_id, token: next.access_token }, "/oauth/revoke"))
      .ok,
  );
  assert.equal(
    (
      await exchange({
        client_id,
        grant_type: "refresh_token",
        refresh_token: next.refresh_token,
      })
    ).status,
    400,
  );
});

test("selection scope can be delegated without workspace read or write", async () => {
  const { db, query, send, issue, exchange } = await fixture();
  const args = await issue();
  const q = new URLSearchParams(query);
  q.set("scope", "selection");
  const consent = await send(
    "/oauth/authorize?" + q,
    post({ decision: "allow" }),
    "owner",
  );
  const { redirect_uri } = await consent.json();
  const code = new URL(redirect_uri).searchParams.get("code");
  const token = await (await exchange({ ...args, code })).json();
  assert.deepEqual(await authenticate(bearer(token.access_token), db), {
    uid: "owner",
    scopes: ["selection"],
  });
});
