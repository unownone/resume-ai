import test from "node:test";
import assert from "node:assert/strict";
import { copyDraftBody, sameEditableDraft } from "./editor-buffer.ts";

const initial = {
  id: "fixture", revision: 42, slug: "test", publishedRevision: 33,
  name: "Example", folderId: "local", photo: undefined,
  children: [{ id: "header", type: "header", text: "Synthetic Candidate" }],
  design: { font: "Inter", gap: 7 },
};
test("buffer equality ignores server metadata and property order", () => {
  assert.equal(sameEditableDraft(initial, { ...initial, design: { gap: 7, font: "Inter" }, photo: null, revision: 43 }), true);
  assert.equal(sameEditableDraft(initial, { ...initial, name: "Different" }), false);
  assert.equal(sameEditableDraft(initial, { ...initial, children: [] }), false);
});
test("revert restores editable body without changing publish state or CAS revision", () => {
  const previous = { ...initial, revision: 33, slug: "old-link", publishedRevision: 10, children: [{ ...initial.children[0], text: "Published fixture" }] };
  const draft = copyDraftBody(initial, previous);
  assert.notEqual(draft.children, previous.children);
  assert.equal(draft.children[0].text, "Published fixture");
  assert.equal(draft.revision, 42);
  assert.equal(draft.slug, "test");
  assert.equal(draft.publishedRevision, 33);
});
