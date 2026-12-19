// Read-only smoke against a deployed Cloudflare Preview, not a local fixture server.
import assert from "node:assert/strict";
import firebase from "../web/firebase-staging.json" with { type: "json" };
const origin = new URL(process.env.PREVIEW_URL ?? "");
assert(origin.protocol === "https:" && /^[a-z0-9-]+\.resumes-preview\.ikr\.one$/u.test(origin.hostname)
  && !origin.port && !origin.username && !origin.password && !origin.search && !origin.hash
  && origin.pathname === "/", "Use a trusted resume-ai Cloudflare Preview origin.");
const id = process.env.CF_ACCESS_CLIENT_ID;
const secret = process.env.CF_ACCESS_CLIENT_SECRET;
assert(Boolean(id) === Boolean(secret), "Set both preview Access service token values or neither.");
const access = id ? { "CF-Access-Client-Id": id, "CF-Access-Client-Secret": secret } : {};
async function check(path, init = {}) {
  const response = await fetch(new URL(path, origin), {
    ...init, headers: { ...access, ...init.headers },
    redirect: "manual", signal: AbortSignal.timeout(15_000),
  });
  assert(!(response.status >= 300 && response.status < 400),
    `${path} redirected at the edge; verify Preview Access authentication.`);
  assert.notEqual(response.status, 403, `${path} denied; verify the read-only Preview Access policy.`);
  return response;
}
const config = await check("/api/auth-config");
assert.equal(config.status, 200, "Preview auth configuration must reach the Worker.");
const authConfig = await config.json();
assert(authConfig.projectId === firebase.projectId && authConfig.authDomain === firebase.authDomain
  && authConfig.appId === firebase.appId && authConfig.apiKey === firebase.apiKey,
  "Preview must publish the expected staging Firebase web app configuration.");
const fixture = process.env.PREVIEW_FIXTURE_SLUG;
assert(!fixture || /^[a-z0-9-]{1,60}$/u.test(fixture), "Invalid public fixture slug.");
const route = await check("/r/" + (fixture || "smoke-missing-resume-fixture"));
assert.equal(route.status, fixture ? 200 : 404, "Public reader must return the correct HTTP status.");
assert.match(route.headers.get("content-type") ?? "", /text\/html/u);
const unknown = await check("/api/public/smoke-missing-resume-fixture");
assert.equal(unknown.status, 404, "Unknown publication should reach the Worker and return 404.");
assert.match(unknown.headers.get("content-type") ?? "", /application\/json/u);
const workspace = await check("/api/workspace", {
  method: "POST", headers: { "Content-Type": "application/json" }, body: "{}",
});
assert.equal(workspace.status, 401, "Cloudflare Access must not replace workspace authentication.");
assert.equal((await workspace.json()).error, "Sign in required");
if (fixture) {
  const published = await check("/api/public/" + fixture);
  assert.equal(published.status, 200, "Published synthetic fixture is missing.");
  const draft = await published.json();
  assert(Array.isArray(draft.children) && draft.children.length > 0, "Published fixture has no resume content.");
}
console.log("Deployed preview: reader shell, Worker 404, workspace auth gate" +
  (fixture ? ", and published synthetic fixture passed." : " passed (no published fixture configured)."));

if (process.env.CHECK_FIREBASE_AUTH === "true") {
  const refreshToken = process.env.FIREBASE_STAGING_REFRESH_TOKEN;
  assert(refreshToken, "Configure the dedicated staging test user's refresh token in the GitHub environment.");
  const tokenUrl = new URL("https://securetoken.googleapis.com/v1/token");
  tokenUrl.searchParams.set("key", firebase.apiKey);
  const refreshed = await fetch(tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: refreshToken }),
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  });
  assert.equal(refreshed.status, 200, "Firebase could not refresh the staging test session.");
  const { id_token: token } = await refreshed.json();
  assert(typeof token === "string" && /^[\w-]+\.[\w-]+\.[\w-]+$/u.test(token), "Firebase did not return an ID token.");
  // Do not send a token unless it targets staging; the Worker still verifies its signature and claims.
  const claims = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"));
  assert(claims.aud === firebase.projectId && claims.iss === "https://securetoken.google.com/" + firebase.projectId
    && claims.firebase?.sign_in_provider === "google.com", "Use a Google sign-in session from staging Firebase.");
  const signedIn = await check("/api/workspace", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
    body: "{}",
  });
  assert.equal(signedIn.status, 200, "Staging Firebase session could not open the deployed workspace.");
  const body = await signedIn.json();
  assert(Array.isArray(body.drafts) && Number.isInteger(body.version), "Expected a workspace snapshot.");
  console.log("Deployed preview: signed-in staging workspace passed.");
} else {
  console.log("Deployed preview: signed-in staging workspace not requested.");
}
