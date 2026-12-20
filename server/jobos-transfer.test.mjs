import assert from "node:assert/strict";
import test from "node:test";
import { jwtVerify } from "jose";
import { database } from "./local-db.ts";
import { handle } from "./worker.ts";

const provider = "https://provider.example";
const jobos = "https://jobos.example";
const key = "synthetic-transfer-key-used-only-in-tests";
const auth = { Authorization: "Bearer dev" };

test("private transfer signs the exact stored draft revision for its owner and configured receiver", async () => {
  const env = { DB: database(), JOBOS_RESUME_TRANSFER_ORIGINS: jobos, JOBOS_RESUME_TRANSFER_SECRET: key };
  const call = (path, init) => handle(new Request(provider + path, init), env, true);
  const workspace = await call("/api/workspace", { method: "POST", headers: auth, body: "{}" });
  const [draft] = (await workspace.json()).drafts;
  const claims = {
    jobosOrigin: jobos, transferId: crypto.randomUUID(), nonce: crypto.randomUUID(),
    draftId: draft.id, revisionId: draft.revision, digest: "a".repeat(64),
  };
  const transfer = (input, headers = { ...auth, Origin: provider }) => call("/api/jobos-transfer", {
    method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify(input),
  });
  const config = await call("/api/jobos-transfer-config", { headers: auth });
  assert.deepEqual(await config.json(), { origins: [jobos] });
  assert.equal((await transfer(claims, {})).status, 401);
  assert.equal((await transfer(claims, { ...auth, Origin: jobos })).status, 403);
  assert.equal((await transfer({ ...claims, jobosOrigin: jobos + ".evil.example" })).status, 403);
  assert.equal((await transfer({ ...claims, revisionId: draft.revision + 1 })).status, 404);
  await env.DB.prepare("INSERT INTO revisions(uid,draft,revision,data) VALUES(?,?,?,?)")
    .bind("another-account", "synthetic-other-draft", 1, "{}").run();
  assert.equal((await transfer({ ...claims, draftId: "synthetic-other-draft", revisionId: 1 })).status, 404);
  assert.equal((await transfer({ ...claims, digest: "invalid" })).status, 400);

  const response = await transfer(claims);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  const { receipt } = await response.json();
  const verify = (verificationKey, audience = jobos) => jwtVerify(receipt, new TextEncoder().encode(verificationKey), {
    issuer: provider, audience, subject: "demo", algorithms: ["HS256"], typ: "JWT",
  });
  const { payload } = await verify(key);
  assert.equal(payload.jti, claims.transferId);
  assert.equal(payload.draftId, claims.draftId);
  assert.equal(payload.revisionId, claims.revisionId);
  assert.equal(payload.digest, claims.digest);
  assert.equal(payload.nonce, claims.nonce);
  assert.equal(payload.exp - payload.iat, 120);
  await assert.rejects(verify(key, "https://another.example"));
  await assert.rejects(verify(key + "wrong"));

  env.JOBOS_RESUME_TRANSFER_SECRET = undefined;
  assert.equal((await transfer(claims)).status, 404);
});
