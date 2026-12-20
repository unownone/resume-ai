import { test } from "node:test";
import assert from "node:assert/strict";
import { paginate } from "./paginate.ts";

const block = (height, keep = false) => ({ height, before: 5, keep });

test("drops leading spacing and preserves a precise fit", () => {
  const pages = paginate([block(60), block(35), block(1)], 100);
  assert.deepEqual(
    pages.map((p) => p.map((x) => x.before)),
    [[0, 5], [0]],
  );
});

test("keeps a title, role and first bullet together", () => {
  const pages = paginate(
    [block(55), block(10, true), block(12, true), block(30)],
    100,
  );
  assert.deepEqual(
    pages.map((p) => p.length),
    [1, 3],
  );
});

test("splits oversized text without dropping content or selection IDs", () => {
  const text = "x".repeat(247);
  const pages = paginate(
    [{ ...block(247), text, id: "a" }],
    100,
    (row, limit) =>
      [row.text.slice(0, limit), row.text.slice(limit)].map((text) => ({
        ...row,
        text,
        height: text.length,
      })),
  );
  assert.deepEqual(
    pages.flat().map((x) => x.height),
    [100, 100, 47],
  );
  assert.equal(
    pages
      .flat()
      .map((x) => x.text)
      .join(""),
    text,
  );
  assert.ok(pages.flat().every((p) => p.id === "a"));
});

test("the beginning of an oversized paragraph fits below a heading", () => {
  const pages = paginate(
    [block(10, true), { ...block(150), text: "a".repeat(150) }],
    100,
    (row, limit) =>
      [row.text.slice(0, limit), row.text.slice(limit)].map((text) => ({
        ...row,
        height: text.length,
        text,
      })),
  );
  assert.deepEqual(
    pages.map((p) => p.map((x) => x.height)),
    [[10, 85], [65]],
  );
});

test("fortifies an explicit page boundary without dragging a previous keep-with-next row across it", () => {
  const rows = [
    { ...block(72), id: "previous-content" },
    { ...block(12, true), id: "previous-final-row" },
    { ...block(12, true), id: "next-heading", pageBreakBefore: true },
    { ...block(15), id: "next-content" },
  ];
  assert.deepEqual(paginate(rows, 100).map((p) => p.map((r) => r.id)), [
    ["previous-content", "previous-final-row"],
    ["next-heading", "next-content"],
  ]);
});

test("a break before the first row does not manufacture an empty page", () => {
  const rows = [{ ...block(20), pageBreakBefore: true }, block(30)];
  assert.equal(paginate(rows, 100).length, 1);
  assert.equal(paginate(rows, 100, undefined, 75).length, 1);
});

test("only authored, fitting spacing survives a deliberate section break", () => {
  const section = { id: "study", height: 10, before: 12, keep: true, pageBreakBefore: true };
  const rows = [block(25), { ...section, explicitSpaceBefore: true }, {height: 20, before: 0}];
  assert.equal(paginate(rows, 100)[1][0].before, 12);
  assert.equal(paginate([rows[0], section, rows[2]], 100)[1][0].before, 0);
  assert.equal(paginate(rows, 35)[1][0].before, 0);
});
