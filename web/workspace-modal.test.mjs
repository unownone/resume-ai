import test from "node:test";
import assert from "node:assert/strict";
import { formText, selectedMergeIds } from "./workspace-modal.ts";

test("workspace forms read strings without interpreting uploaded files as text", () => {
  const data = new FormData();
  data.set("name", "Platform engineer");
  data.set("file", new Blob(["example"]));
  assert.equal(formText(data, "name"), "Platform engineer");
  assert.equal(formText(data, "file"), "");
  assert.equal(formText(data, "missing"), "");
});

test("merge selection keeps block IDs and the null root reorder ID", () => {
  const data = new FormData();
  for (const value of ['"block-a"', 'null', '"nested-block"', '{}', '7', 'invalid']) {
    data.append("merge", value);
  }
  assert.deepEqual(selectedMergeIds(data), ["block-a", null, "nested-block"]);
});
