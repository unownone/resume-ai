import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { database } from "./local-db.ts";
import { operations, catalog } from "./service.ts";
import { handle } from "./worker.ts";
import { guestWorkspace } from "../web/guest-workspace.ts";
import { workspaceResult } from "../web/workspace-actions.ts";
import { publicationPdf } from "../test/fixtures/publication-pdf.mjs";

const origin = "https://history-test.example";

function createArguments(workspace) {
  const exemplar = workspace.drafts[0];
  return { name: "Synthetic history fixture", folderId: exemplar.folderId, children: exemplar.children, design: exemplar.design };
}

test("additive timestamp schema preserves old unknown revisions and records only future successful writes", async () => {
  const db = database();
  // Simulate the deployed legacy schema and saved history before migration.
  db.exec("DROP TRIGGER insert_revision_time; DROP TRIGGER delete_revision_time; DROP TABLE revision_times;");
  const owner = operations(db, "owner", origin, true, true);
  const workspace = await owner("workspace", {});
  const draft = workspace.drafts[0];
  const immutableBefore = await db.prepare("SELECT data FROM revisions WHERE uid=? AND draft=? AND revision=?")
    .bind("owner", draft.id, draft.revision).first();

  // Same SQL used by the shipped initialization code when new named objects
  // are missing. No rewrite of old revisions or synthesized save times.
  db.exec(readFileSync(new URL("./schema.sql", import.meta.url), "utf8"));
  assert.deepEqual(await owner("history_metadata", { id: draft.id }), []);
  assert.deepEqual(await db.prepare("SELECT data FROM revisions WHERE uid=? AND draft=? AND revision=?")
    .bind("owner", draft.id, draft.revision).first(), immutableBefore);

  const start = Math.floor(Date.now() / 1000) * 1000;
  const next = await owner("draft_save", { ...createArguments(workspace), id: draft.id, revision: draft.revision });
  const rev = next.drafts[0].revision;
  assert.equal(rev, draft.revision + 1);
  const stamps = await owner("history_metadata", { id: draft.id });
  assert.equal(stamps.length, 1);
  assert.equal(stamps[0].revision, rev);
  assert.ok(stamps[0].savedAt >= start && stamps[0].savedAt <= Date.now());
  assert.deepEqual(workspaceResult("history_metadata", stamps), stamps.map(row => ({ ...row })));
  assert.equal((await owner("history", { id: draft.id }))[0].revision, draft.revision);

  // Publication metadata changes on the same revision don't replace its savedAt.
  await owner("publish", { id: draft.id, revision: rev, slug: "test-stamp", pdfBase64: btoa(publicationPdf("Synthetic")) });
  assert.deepEqual(await owner("history_metadata", { id: draft.id }), stamps);
  await owner("publish", { id: draft.id, revision: rev, slug: null });
  assert.deepEqual(await owner("history_metadata", { id: draft.id }), stamps);

  // Rejected stale saves cannot create metadata.
  await assert.rejects(owner("draft_save", { ...createArguments(workspace), id: draft.id, revision: draft.revision }), /Revision conflict/u);
  assert.deepEqual(await owner("history_metadata", { id: draft.id }), stamps);
  const restored = await owner("restore", { id: draft.id, revision: rev, fromRevision: draft.revision });
  const current = restored.drafts[0].revision;
  assert.equal(current, rev + 1);
  assert.deepEqual((await owner("history_metadata", { id: draft.id })).map(row => row.revision), [current, rev]);

  await owner("remove", { collection: "drafts", id: draft.id });
  assert.equal((await db.prepare("SELECT count(*) AS n FROM revision_times WHERE uid=?").bind("owner").first()).n, 0);
  await assert.rejects(owner("history_metadata", { id: draft.id }), /Item unavailable/u);
});

test("revision timestamps stay owner-scoped and separate from private/snapshot/public projections", async () => {
  const DB = database();
  const call = operations(DB, "owner", origin, true, false);
  assert.equal(catalog.history_metadata.scope, "read");
  const state = await call("workspace", {});
  const created = await call("draft_save", createArguments(state));
  const draft = created.drafts.at(-1);
  assert.equal(draft.savedAt, undefined);
  assert.equal((await call("history_metadata", { id: draft.id })).length, 1);
  const other = operations(DB, "other-owner", origin, false, false);
  await assert.rejects(other("history_metadata", { id: draft.id }), /Item unavailable/u);

  // A direct anonymous HTTP request cannot access metadata.
  const response = await handle(new Request(origin + "/api/history_metadata", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id: draft.id }),
  }), { DB }, false);
  assert.equal(response.status, 401);
  const untrusted = new Request(origin + "/api/history_metadata", {
    method: "POST", headers: { "Content-Type": "application/json", "Authorization": "Bearer dev" },
    body: JSON.stringify({ id: draft.id }),
  });
  const anotherAccount = await handle(untrusted, { DB }, true);
  assert.equal(anotherAccount.status, 400);
  await call("publish", { id: draft.id, revision: draft.revision, slug: "metadata-private", pdfBase64: btoa(publicationPdf("Synthetic")) });
  const publicData = await (await handle(new Request(origin + "/api/public/metadata-private"), { DB }, false)).json();
  assert.equal(publicData.savedAt, undefined);
  assert.equal(publicData.revisionTimes, undefined);
  assert.deepEqual(await guestWorkspace().call("history_metadata", { id: "fictional" }), []);
});

test("read metadata decoder rejects malformed or duplicate timestamp rows", () => {
  for (const value of [[{ revision: 0, savedAt: 1 }], [{ revision: 1, savedAt: -1 }],
    [{ revision: 1, savedAt: "unknown" }], [{ revision: 1, savedAt: 1 }, { revision: 1, savedAt: 2 }]])
    assert.throws(() => workspaceResult("history_metadata", value), /response is invalid/u);
});

test("history metadata includes a live published revision outside the recent 30, not arbitrary older revisions", async () => {
  const db = database();
  const owner = operations(db, "fixture", origin, true, true);
  const state = await owner("workspace", {});
  const first = state.drafts[0];
  await owner("publish", { id: first.id, revision: first.revision, slug: "history-limit", pdfBase64: btoa(publicationPdf("Synthetic")) });
  let current = first;
  for (let count = 0; count < 33; ++count) {
    const saved = await owner("draft_save", { ...createArguments(state), id: first.id, revision: current.revision });
    current = saved.drafts[0];
  }
  const rows = await owner("history_metadata", { id: first.id });
  const history = await owner("history", { id: first.id });
  assert.equal(history.length, 30);
  assert.equal(rows.length, 32);
  assert.deepEqual(rows.map(row => row.revision), [current.revision, ...history.map(row => row.revision), first.revision]);
  await owner("publish", { id: first.id, revision: current.revision, slug: null });
  assert.equal((await owner("history_metadata", { id: first.id })).length, 31);
});
