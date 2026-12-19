import test from "node:test";
import assert from "node:assert/strict";
import { handle } from "./worker.ts";

test("only the staging worker publishes staging auth configuration", async () => {
  const url = "https://test.resumes-preview.ikr.one/api/auth-config";
  const stage = { FIREBASE_PROJECT: "jobos-staging" };
  const staging = await handle(new Request(url), stage);
  assert.equal(staging.status, 200);
  assert.match(staging.headers.get("cache-control"), /no-store/);
  assert.equal((await staging.json()).projectId, stage.FIREBASE_PROJECT);
  assert.equal((await handle(new Request(url, { method: "POST" }), stage)).status, 405);
  assert.equal((await handle(new Request(url), { FIREBASE_PROJECT: "jobos-509314" })).status, 404);
  assert.equal((await handle(new Request(url), {})).status, 404);
});
