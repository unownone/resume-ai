import assert from "node:assert/strict";
import test from "node:test";
import { database } from "./local-db.ts";
import { operations, projectPublic } from "./service.ts";
import { publicationPdf } from "../test/fixtures/publication-pdf.mjs";

const ref = ({ id, revision }) => ({ id, revision });
const origin = "https://batch.example";
async function fixture() {
  const db = database();
  const owner = operations(db, "owner", origin, true, true);
  const agent = operations(db, "owner", origin, true, false);
  const workspace = () => owner("workspace", {});
  const first = (await workspace()).drafts[0];
  const create = {
    folderId: first.folderId,
    name: "Fictional",
    children: first.children,
    design: first.design,
  };
  const second = (await owner("draft_save", create)).drafts.at(-1);
  const batch = (action, ...drafts) =>
    owner("draft_batch", { action, targets: drafts.map(ref) });
  return { db, owner, agent, workspace, first, create, second, batch };
}
test("archive records original folder, persists through saves and restores without touching tags", async () => {
  const { first, second, owner, agent, create, batch } = await fixture();
  const state = await batch("archive", first, second);
  const [a, b] = state.drafts;
  assert.equal(a.archivedAt, b.archivedAt);
  assert(a.archivedAt > 0);
  assert.equal(a.folderId, first.folderId);
  assert.deepEqual(a.archivedFrom, state.folders[0]);
  assert.deepEqual(a.parents, [
    { draftId: first.id, revision: first.revision },
  ]);
  assert.equal((await batch("archive", a, b)).version, state.version);
  await owner("folder_save", { id: a.folderId, name: "Renamed" });
  const tagged = (await batch("tag_ai", a)).drafts[0];
  const edited = (await owner("draft_save", { ...create, ...ref(tagged) }))
    .drafts[0];
  assert(edited.aiTagged);
  assert.equal(edited.archivedAt, a.archivedAt);
  assert.deepEqual(edited.archivedFrom, a.archivedFrom);
  const restored = (await batch("restore", edited)).drafts[0];
  assert.equal(restored.archivedFrom, undefined);
  assert.equal(restored.archivedAt, undefined);
  assert.equal(restored.folderId, a.folderId);
  assert(restored.aiTagged);
  const untagged = (await batch("untag_ai", restored)).drafts[0];
  assert.equal(
    (await agent("draft_save", { ...create, ...ref(untagged) })).drafts[0]
      .aiTagged,
    undefined,
  );
  for (const key of ["archivedAt", "archivedFrom", "aiTagged"])
    assert(!(key in projectPublic(edited)));
});
test("invalid, stale, cross-owner, duplicate, locked and published deletions leave every head unchanged", async () => {
  const { first, second, db, owner, workspace, create, batch } =
    await fixture();
  const other = operations(db, "other", origin, true, true);
  const foreign = (await other("draft_save", create)).drafts.at(-1);
  const before = await workspace();
  await assert.rejects(batch("delete", first, foreign), /unavailable/);
  await assert.rejects(
    batch("tag_ai", first, { ...second, revision: 999 }),
    /Revision conflict/,
  );
  await assert.rejects(batch("archive", first, first), /Duplicate/);
  await assert.rejects(batch("archive"));
  await assert.rejects(batch("archive", ...Array(101).fill(first)));
  await assert.rejects(
    owner("draft_batch", {
      action: "archive",
      targets: [{ ...ref(first), aiTagged: true }],
    }),
  );
  assert.deepEqual(await workspace(), before);
  let target = second;
  for (const mode of ["resume", "template"]) {
    const locked = await owner("draft_lock", { ...ref(target), mode });
    target = locked.drafts.at(-1);
    for (const action of ["delete", "archive", "restore", "tag_ai", "untag_ai"])
      await assert.rejects(batch(action, first, target), /locked/);
    assert.deepEqual(await workspace(), locked);
  }
  target = (
    await owner("draft_lock", { ...ref(target), mode: "unlocked" })
  ).drafts.at(-1);
  const published = await owner("publish", {
    ...ref(target),
    slug: "example",
    pdfBase64: btoa(publicationPdf()),
  });
  await assert.rejects(batch("delete", first, target), /Unpublish/);
  assert.deepEqual(await workspace(), published);
  const archived = (await batch("archive", target)).drafts.at(-1);
  assert.equal(archived.publishedRevision, target.revision);
  assert.equal(archived.slug, "example");
  assert.equal(archived.publishedPdfId, published.drafts.at(-1).publishedPdfId);
  await owner("publish", { ...ref(archived), slug: null });
  const result = await batch("delete", first, archived);
  assert.equal(result.drafts.length, 0);
  assert.equal(
    (
      await db
        .prepare("SELECT count(*) AS n FROM revisions WHERE uid=?")
        .bind("owner")
        .first()
    ).n,
    0,
  );
  assert(
    (await other("workspace", {})).drafts.some((d) => d.id === foreign.id),
  );
});
