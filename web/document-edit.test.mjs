import test from "node:test";
import assert from "node:assert/strict";
import {
  decorate,
  replaceText,
  relocate,
  canRelocate,
} from "./document-edit.ts";
test("typing, replacement and marks retain neighbouring styles", () => {
  const n = {
    text: "aabb",
    richText: [
      { text: "aa", bold: true },
      { text: "bb", italic: true },
    ],
  };
  replaceText(n, "aaabb", 3);
  assert.deepEqual(n.richText, [
    { text: "aaa", bold: true },
    { text: "bb", italic: true },
  ]);
  decorate(n, 2, 4, "underline");
  assert.equal(
    n.richText
      .filter((r) => r.underline)
      .map((r) => r.text)
      .join(""),
    "ab",
  );
  replaceText(n, "");
  assert.equal(n.richText, undefined);
});
test("moving preserves children and rejects incompatible destinations", () => {
  const n = [1, 2].map((i) => ({
    type: "section",
    id: "s" + i,
    children: [{ type: "bullet", id: "b" + i }],
  }));
  assert.equal(relocate(n, "s1", "b2", false), false);
  assert.ok(relocate(n, "b1", "b2", true));
  assert.ok(relocate(n, "s2", "s1", false));
  assert.deepEqual(
    n[0].children.map((x) => x.id),
    ["b2", "b1"],
  );
});

test("drop indicators reject incompatible blocks and moves retain descendants", () => {
  const nodes = [
    {
      id: "s",
      type: "section",
      text: "Experience",
      kind: "experience",
      children: [
        {
          id: "a",
          type: "experience",
          children: [{ id: "role", type: "role", text: "Lead" }],
        },
        { id: "b", type: "experience" },
      ],
    },
  ];
  assert.equal(canRelocate(nodes, "role", "b"), false);
  assert.equal(canRelocate(nodes, "a", "a"), false);
  assert.ok(canRelocate(nodes, "a", "b"));
  assert.ok(relocate(nodes, "a", "b", true));
  assert.equal(nodes[0].children[1].children[0].id, "role");
});
