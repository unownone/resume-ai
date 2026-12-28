import assert from "node:assert/strict";
import test from "node:test";
import { database } from "./local-db.ts";
import { operations } from "./service.ts";
import { readReviewRevision, prepareReviewRevision, freezeReviewLens } from "./review-source.ts";

test("review reads only the requested owner's exact visible revision without writes", async () => {
  const db = database();
  const owner = operations(db, "alice", "https://example.test", true, true);
  const { drafts: [sample] } = await owner("workspace", {});
  const input = {
    id: sample.id, revision: sample.revision, folderId: sample.folderId,
    name: "Synthetic", design: sample.design,
    children: [
      { id: "one", type: "paragraph", text: "Visible", richText: [{ text: "Visible" }] },
      { id: "two", type: "section", hidden: true, text: "Private",
        children: [{ id: "nested", type: "paragraph", text: "Secret" }] },
    ],
  };
  await owner("draft_save", input);
  const ref = { id: sample.id, revision: sample.revision + 1 };
  await owner("draft_save", { ...input, ...ref, children: [{ id: "one", type: "paragraph", text: "New" }] });
  const state = () => db.prepare("SELECT * FROM workspaces WHERE uid=?").bind("alice").first();
  const before = await state();
  const result = await readReviewRevision(db, "alice", ref);
  assert.deepEqual(result, { ...ref, children: [{ ...input.children[0], children: [] }] });
  await assert.rejects(readReviewRevision(db, "bob", ref), /unavailable/);
  await assert.rejects(readReviewRevision(db, "alice", { ...ref, uid: "bob" }));
  await assert.rejects(readReviewRevision(db, "alice", { ...ref, revision: 9999 }), /unavailable/);
  assert.deepEqual(await state(), before);
  assert.equal((await db.prepare("SELECT count(*) AS n FROM publications").bind().first()).n, 0);
});

test("fail closed on forged revision binding, duplicate anchors or malformed rich text", async () => {
  const db = database();
  const ref = { id: "draft", revision: 1 };
  const block = { id: "one", type: "paragraph", text: "Visible" };
  for (const patch of [{ revision: 2 }, { children: [block, block] },
    { children: [{ ...block, richText: [{ text: "different" }] }] }]) {
    await db.prepare("INSERT OR REPLACE INTO revisions VALUES (?,?,?,?)")
      .bind("alice", ref.id, ref.revision, JSON.stringify({ ...ref, design: {}, children: [block], ...patch })).run();
    await assert.rejects(readReviewRevision(db, "alice", ref), /unavailable|Invalid review source|Ambiguous/);
  }
});

test("confirmed lens binds exact JD spans, canonical order and unique criteria", async () => {
  const first = { id: "one", start: 0, end: 3, dimension: "mandatory_requirements" };
  const second = { ...first, id: "two", start: 4, end: 9 };
  const lens = { confirmed: true, text: "SQL\nLinux", criteria: [first, second] };
  const result = await freezeReviewLens(lens);
  assert.deepEqual(result.criteria.map(c => c.text), ["SQL", "Linux"]);
  assert.deepEqual(await freezeReviewLens({ ...lens, criteria: [second, first] }), result);
  assert.notEqual((await freezeReviewLens({ ...lens, text: "SQL\nLinux!" })).hash, result.hash);
  for (const change of [{ confirmed: false }, { text: "SQL\n sql " }, { text: "SQL" },
    { criteria: [first, { ...second, start: 1 }] }, { criteria: [{ ...first, text: "Invented" }] }])
    await assert.rejects(freezeReviewLens({ ...lens, ...change }));
});

test("provider projection omits identity fields, preserves offsets and fails on white text", async () => {
  const db = database();
  const ref = { id: "draft", revision: 1 };
  const text = "Contact test@example.test for SQL";
  const save = color => db.prepare("INSERT OR REPLACE INTO revisions VALUES (?,?,?,?)")
    .bind("alice", ref.id, ref.revision, JSON.stringify({ ...ref, design: {}, children: [
      { id: "head", type: "header", text: "Example Person" },
      { id: "one", type: "paragraph", text, richText: [{ text, color }] },
    ] })).run();
  await save("#000000");
  const result = await prepareReviewRevision(db, "alice", ref);
  assert.equal(result.blocks.length, 1);
  assert.equal(result.blocks[0].text.indexOf("SQL"), text.indexOf("SQL"));
  assert.doesNotMatch(JSON.stringify(result), /example/i);
  await save("#FFFFFF");
  await assert.rejects(prepareReviewRevision(db, "alice", ref), /visibility/);
});
