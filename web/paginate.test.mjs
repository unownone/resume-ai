import { test } from "node:test";
import assert from "node:assert/strict";
import { paginate } from "./paginate.mjs";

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
