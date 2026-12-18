import assert from "node:assert/strict";
import { test } from "node:test";
import { draftInput, field, startContent } from "./workspace-content.ts";

test("new resumes start with editable, independently identified experience groups", () => {
  const initial = startContent();
  const work = initial.find(node => node.kind === "experience");
  assert.equal(work.children[0].type, "experience");
  assert.equal(work.children[0].children[0].type, "list");
  assert.equal(work.children[0].children[0].children[0].type, "bullet");
  const flatten = (nodes) => nodes.flatMap(n => [n.id, ...flatten(n.children ?? [])]);
  const ids = flatten(initial);
  assert.equal(new Set(ids).size, ids.length);
  assert(!flatten(startContent()).some(id => ids.includes(id)));
});

test("draft-save payload includes only accepted attributes", () => {
  const children = [field("section", "Example")];
  const design = { paper: "A4" };
  assert.deepEqual(draftInput({
    id: "sample", revision: 5, name: "Draft", folderId: "folder",
    children, design, photo: null, parents: ["historical"], pending: true,
  }), { id: "sample", revision: 5, name: "Draft", folderId: "folder", children, design, photo: null });
});
