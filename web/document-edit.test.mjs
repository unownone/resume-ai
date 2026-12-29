import test from "node:test";
import assert from "node:assert/strict";
import { validateExperienceTree } from "../packages/domain/experience.ts";
import {
  decorate,
  replaceText,
  relocate,
  canRelocate,
  canNest,
  nest,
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

test("caret style changes affect only the inserted characters", () => {
  const node = { text: "ab", richText: [{ text: "ab", bold: true }] };
  replaceText(node, "axb", 2, { bold: undefined, italic: true });
  assert.deepEqual(node.richText, [
    { text: "a", bold: true },
    { text: "x", italic: true },
    { text: "b", bold: true },
  ]);
});

const block = (id, type, fields = {}) => ({ id, type, text: id, ...fields });
const section = (children) =>
  block("work", "section", { kind: "experience", children });

test("nesting preserves the original subtree including hidden children", () => {
  const hidden = block("hidden", "bullet", {
    hidden: true,
    factId: "private-fact",
  });
  const role = block("role", "role", {
    dates: "2021–2025",
    richText: [{ text: "role", bold: true, href: "https://example.com" }],
    children: [block("list", "list", { children: [hidden] })],
  });
  const from = block("from", "experience", { children: [role] });
  const to = block("to", "experience");
  const nodes = [section([from, to])];
  const before = structuredClone(nodes);
  assert.ok(canNest(nodes, "role", "to"));
  assert.deepEqual(nodes, before);
  assert.ok(nest(nodes, "role", "to"));
  assert.deepEqual(from.children, []);
  assert.equal(to.children[0], role);
  assert.equal(to.children[0].children[0].children[0], hidden);
  assert.deepEqual(role, before[0].children[0].children[0]);
  assert.doesNotThrow(() => validateExperienceTree(nodes));
});

test("bullet nesting reuses a unique list and creates a stable one when absent", () => {
  const bullet = block("wins", "bullet");
  const from = block("source-list", "list", { children: [bullet] });
  const role = block("role", "role", {
    children: [block("list_wins", "list")],
  });
  const to = block("empty-role", "role");
  const nodes = [
    section([block("employer", "experience", { children: [from, role, to] })]),
  ];
  const simulated = structuredClone(nodes);
  assert.ok(nest(simulated, "wins", "empty-role"));
  assert.ok(nest(nodes, "wins", "empty-role"));
  assert.deepEqual(nodes, simulated);
  assert.equal(to.children[0].id, "list_wins_2");
  assert.equal(to.children[0].children[0], bullet);
  assert.ok(nest(nodes, "wins", "role"));
  assert.equal(role.children[0].children[0], bullet);
  assert.equal(to.children[0].children.length, 0);
  assert.doesNotThrow(() => validateExperienceTree(nodes));
});

test("nesting rejects ambiguous lists, hidden destinations, cycles and mixed legacy", () => {
  const list = block("list", "list", { children: [block("bullet", "bullet")] });
  const a = block("a", "role", { children: [list] });
  const b = block("b", "role", {
    children: [block("first", "list"), block("second", "list")],
  });
  const c = block("c", "role", {
    children: [block("hidden-list", "list", { hidden: true })],
  });
  const employer = block("employer", "experience", { children: [a, b, c] });
  const legacy = block("legacy", "section", {
    text: "Work Experience",
    children: [block("old-bullet", "bullet")],
  });
  const nodes = [section([employer]), legacy];
  const before = structuredClone(nodes);
  for (const [source, target] of [
    ["bullet", "b"],
    ["bullet", "c"],
    ["bullet", "hidden-list"],
    ["bullet", "list"],
    ["employer", "a"],
    ["a", "a"],
    ["work", "b"],
    ["employer", "legacy"],
    ["missing", "b"],
  ]) {
    assert.equal(
      canNest(nodes, source, target),
      false,
      `${source} → ${target}`,
    );
    assert.equal(nest(nodes, source, target), false, `${source} → ${target}`);
  }
  assert.deepEqual(nodes, before);
});

test("both move paths reject a legacy role with an incompatible subtree", () => {
  const oldRole = block("old-role", "role", {
    children: [block("old-bullet", "bullet")],
  });
  const legacy = block("legacy", "section", { children: [oldRole] });
  const employer = block("employer", "experience", {
    children: [block("role", "role")],
  });
  const nodes = [legacy, section([employer])];
  const before = structuredClone(nodes);
  assert.equal(canNest(nodes, "old-role", "employer"), false);
  assert.equal(nest(nodes, "old-role", "employer"), false);
  assert.equal(canRelocate(nodes, "old-role", "role"), false);
  assert.equal(relocate(nodes, "old-role", "role", true), false);
  assert.deepEqual(nodes, before);
  assert.doesNotThrow(() => validateExperienceTree(nodes));
});
