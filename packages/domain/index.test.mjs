import test from "node:test";
import assert from "node:assert/strict";
import {
  createDraft,
  forkDraft,
  knowledgeGraph,
  selectNode,
  proposePatch,
  acceptPatch,
  moveNode,
} from "./index.mjs";

const draft = createDraft({
  id: "one",
  name: "General",
  folderId: "folder",
  design: { font: "Inter" },
  children: [
    {
      id: "role",
      type: "section",
      text: "Experience",
      children: [
        {
          id: "bullet",
          type: "bullet",
          text: "Designed a form",
          provenance: "private",
        },
        {
          id: "hidden",
          type: "entry",
          text: "private",
          hidden: true,
          children: [{ id: "nested", type: "bullet", text: "private" }],
        },
      ],
    },
    { id: "other", type: "section", text: "private" },
  ],
});
const graph = knowledgeGraph(
  [
    {
      id: "a",
      category: "skill",
      revision: 1,
      text: "Design",
      source: "private",
    },
    { id: "b", category: "role", revision: 2, text: "private" },
  ],
  [{ from: "a", to: "b", type: "used-in" }],
);
const scope = selectNode(draft, "role", graph, ["a"]);
const patch = proposePatch(scope, [
  { blockId: "bullet", text: "Designed a signup form" },
]);

test("selection includes only permitted text and explicitly attached evidence", () => {
  assert.equal(JSON.stringify(scope).includes("private"), false);
  assert.deepEqual(scope.edges, []);
  assert.equal(scope.facts[0].text, "Design");
  assert.equal(selectNode(draft, "role", graph, ["a", "b"]).edges.length, 1);
  assert.throws(() => selectNode(draft, "nested"), /Unavailable/);
  assert.throws(() => selectNode(draft, "role", graph, ["missing"]), /Unknown/);
});

test("review is immutable and accepted changes invalidate stale proposals", () => {
  const edited = acceptPatch(draft, scope, patch);
  assert.equal(edited.revision, 2);
  assert.equal(edited.children[0].children[0].text, "Designed a signup form");
  assert.equal(draft.children[0].children[0].text, "Designed a form");
  assert.throws(() => acceptPatch(edited, scope, patch), /conflict/);
});

test("a model cannot overwrite another section, hidden child or metadata", () => {
  for (const blockId of ["hidden", "other", "nested"]) {
    const edits = [{ blockId, text: "edited" }];
    assert.throws(() => proposePatch(scope, edits), /Outside/);
    assert.throws(
      () => acceptPatch(draft, scope, { ...patch, edits }),
      /Outside/,
    );
  }
  assert.throws(
    () => proposePatch(scope, [{ blockId: "bullet", text: "x", hidden: true }]),
    /Only text/,
  );
  assert.throws(
    () => proposePatch(scope, [...patch.edits, ...patch.edits]),
    /duplicate/,
  );
});

test("fork has independent content and design, no publication and fresh history", () => {
  const fork = forkDraft(
    { ...draft, published: true, revision: 5 },
    { id: "two", name: "Design" },
  );
  assert.deepEqual(fork.origin, { draftId: "one", revision: 5 });
  assert.equal(fork.revision, 1);
  assert.equal(fork.published, undefined);
  assert.throws(() => acceptPatch(fork, scope, patch), /mismatch/);
  fork.design.font = "Lora";
  fork.children.pop();
  assert.equal(draft.design.font, "Inter");
  assert.equal(draft.children.length, 2);
});

test("move preserves stable IDs and prevents accidental reparenting", () => {
  const moved = moveNode(draft, {
    baseRevision: 1,
    blockId: "other",
    beforeId: "role",
  });
  assert.deepEqual(
    moved.children.map((c) => c.id),
    ["other", "role"],
  );
  assert.equal(moved.children[1].children[0].id, "bullet");
  assert.throws(
    () =>
      moveNode(draft, {
        baseRevision: 1,
        blockId: "bullet",
        beforeId: "other",
      }),
    /sibling/,
  );
  assert.throws(() => acceptPatch(moved, scope, patch), /conflict/);
});

test("invalid IDs and dangling facts are rejected", () => {
  assert.throws(
    () =>
      createDraft({
        ...draft,
        children: [...draft.children, draft.children[0]],
      }),
    /Duplicate/,
  );
  assert.throws(() => knowledgeGraph([], graph.edges), /Unknown/);
  assert.throws(
    () => knowledgeGraph([...graph.facts, graph.facts[0]]),
    /Duplicate/,
  );
});

import { compareDrafts, mergeDrafts } from "./index.mjs";

test("selective three-way merge preserves independent edits and keeps skipped changes available", () => {
  const fork = forkDraft(draft, { id: "two", name: "Design" });
  const selected = selectNode(fork, "role");
  const edited = acceptPatch(
    fork,
    selected,
    proposePatch(selected, patch.edits),
  );
  const source = moveNode(edited, {
    baseRevision: 2,
    blockId: "role",
    beforeId: null,
  });
  assert.deepEqual(source.parents, [{ draftId: "two", revision: 2 }]);
  const local = selectNode(draft, "other");
  const target = acceptPatch(
    draft,
    local,
    proposePatch(local, [{ blockId: "other", text: "Projects" }]),
  );
  const changes = compareDrafts(draft, target, source);
  assert.deepEqual(
    changes.map((c) => c.blockId),
    [null, "bullet"],
  );
  const options = { baseRevision: 2, sourceRevision: 3, blockIds: ["bullet"] };
  const { draft: merged, conflicts } = mergeDrafts(
    draft,
    target,
    source,
    options,
  );
  assert.deepEqual(conflicts, []);
  assert.equal(merged.children[0].children[0].text, patch.edits[0].text);
  assert.equal(merged.children[1].text, "Projects");
  assert.deepEqual(merged.parents, [{ draftId: "one", revision: 2 }]);
  assert.deepEqual(merged.cherryPick, {
    source: { draftId: "two", revision: 3 },
    blockIds: ["bullet"],
  });
  assert.deepEqual(
    compareDrafts(draft, merged, source).map((c) => c.blockId),
    [null],
  );
  const complete = mergeDrafts(draft, merged, source, {
    ...options,
    baseRevision: 3,
    blockIds: [null],
  });
  assert.deepEqual(complete.draft.parents, [
    { draftId: "one", revision: 3 },
    { draftId: "two", revision: 3 },
  ]);
  assert.equal(complete.draft.cherryPick, undefined);
  const reordered = mergeDrafts(draft, target, source, {
    ...options,
    blockIds: [null],
  });
  assert.equal(reordered.draft.children[0].id, "other");
  assert.throws(
    () => mergeDrafts(draft, target, source, { ...options, sourceRevision: 1 }),
    /conflict/,
  );
});

test("conflicting edits preserve both versions and abort the entire merge", () => {
  const fork = forkDraft(draft, { id: "two", name: "Design" });
  const selected = selectNode(fork, "role");
  const source = acceptPatch(
    fork,
    selected,
    proposePatch(selected, [
      { blockId: "role", text: "Work" },
      { blockId: "bullet", text: "Built a form" },
    ]),
  );
  const target = acceptPatch(draft, scope, patch);
  const result = mergeDrafts(draft, target, source, {
    baseRevision: 2,
    sourceRevision: 2,
    blockIds: ["role", "bullet"],
  });
  assert.equal(result.draft, target);
  assert.equal(result.conflicts[0].local, "Designed a signup form");
  assert.equal(result.conflicts[0].incoming, "Built a form");
  assert.equal(result.draft.children[0].text, "Experience");
  assert.throws(
    () => compareDrafts(draft, target, { ...source, children: [] }),
    /Structural/,
  );
});
