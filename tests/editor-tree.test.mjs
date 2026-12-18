import assert from "node:assert/strict";
import test from "node:test";
import { allowedEditorChildren, moveSibling, nodePath, walkNodes } from "../web/editor-tree.mjs";

const make = (id, type, children = [], rest = {}) => ({ id, type, text: id, children, ...rest });
const sample = () => [make("careers", "section", [
  make("studio", "experience", [
    make("role", "role", [make("list", "list", [make("proof", "bullet")])]),
    make("general", "list", [make("general-proof", "bullet")]),
  ]),
  make("lab", "experience"),
], { kind: "experience" })];

test("deep selection resolves stable ancestors on a renamed experience section", () => {
  const [section] = sample();
  assert.deepEqual(nodePath([section], "proof").map((node) => node.id),
    ["careers", "studio", "role", "list", "proof"]);
  assert.equal(walkNodes([section]).length, 8);
  assert.deepEqual(nodePath([section], "missing"), []);
  assert.deepEqual(allowedEditorChildren(section), ["experience"]);
  assert.deepEqual(allowedEditorChildren(section.children[0]), ["role", "list"]);
});

test("moving an employer moves the entire subtree; children stay owned and ordered", () => {
  const tree = sample();
  assert.equal(moveSibling(tree, "studio", -1), false);
  assert.equal(moveSibling(tree, "missing", 1), false);
  assert.equal(moveSibling(tree, "studio", 1), true);
  assert.deepEqual(tree[0].children.map(({ id }) => id), ["lab", "studio"]);
  assert.deepEqual(nodePath(tree, "proof").map((node) => node.id),
    ["careers", "studio", "role", "list", "proof"]);
  assert.equal(moveSibling(tree, "general", -1), true);
  assert.deepEqual(tree[0].children[1].children.map(({ id }) => id), ["general", "role"]);
});

test("flat legacy experience never offers an employer sibling before opt-in grouping", () => {
  const flat = make("Work Experience", "section", [make("old-role", "role"), make("old-bullet", "bullet")]);
  assert.equal(allowedEditorChildren(flat).includes("experience"), false);
  assert.equal(allowedEditorChildren(flat).includes("bullet"), true);
});
