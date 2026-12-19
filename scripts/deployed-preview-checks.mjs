// Read-only smoke against a deployed Cloudflare Preview, not a local fixture server.
import assert from "node:assert/strict";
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
const fixture = process.env.PREVIEW_FIXTURE_SLUG;
assert(!fixture || /^[a-z0-9-]{1,60}$/u.test(fixture), "Invalid public fixture slug.");
const route = await check("/r/" + (fixture || "smoke-missing-resume-fixture"));
assert.equal(route.status, 200, "Public reader shell must load.");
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
