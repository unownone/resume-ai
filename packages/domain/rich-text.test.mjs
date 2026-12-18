import assert from "node:assert/strict";
import { test } from "node:test";
import {
  parseInlineMarkdown,
  plainInlineText,
  richTextForNode,
  safeHref,
  serializeInlineMarkdown,
  sliceInlineRuns,
  validateRichText,
} from "./rich-text.mjs";

test("renders legacy contact and accomplishment markup without changing content", () => {
  const raw =
    "[Portfolio](https://example.test/work_(2026)) · [Email](mailto:sample@example.test) · [Call](tel:+15550101010)";
  const runs = parseInlineMarkdown(raw);
  assert.equal(plainInlineText(runs), "Portfolio · Email · Call");
  assert.deepEqual(
    runs.filter((run) => run.href).map((run) => run.href),
    [
      "https://example.test/work_(2026)",
      "mailto:sample@example.test",
      "tel:+15550101010",
    ],
  );
  assert.deepEqual(parseInlineMarkdown("**Owned *distributed* services**"), [
    { text: "Owned ", bold: true },
    { text: "distributed", bold: true, italic: true },
    { text: " services", bold: true },
  ]);
});

test("structured marks round-trip through the text editor", () => {
  const source = [
    { text: "* ", bold: true },
    { text: "core", bold: true, italic: true, underline: true, strike: true },
    { text: " site ", italic: true, href: "https://example.test/x_(y)" },
    { text: "link", bold: true, href: "https://example.test/x_(y)" },
    { text: " C++ and a_b" },
  ];
  const restored = parseInlineMarkdown(serializeInlineMarkdown(source));
  assert.deepEqual(restored, source);
  assert.deepEqual(
    richTextForNode({ text: plainInlineText(source), richText: source }),
    source,
  );
  assert.deepEqual(
    richTextForNode({
      text: "unchanged",
      richText: [{ text: "other", bold: true }],
    }),
    [{ text: "unchanged" }],
  );
});

test("unsafe links never become clickable and unmatched punctuation is not lost", () => {
  const links = [
    "javascript:alert(1)",
    "//example.test",
    "data:text/html,h",
    "http://",
    "http://foo:pass@example.test",
    "mailto:a@example.test%0D%0A",
    "https://examp\u0000le.test",
  ];
  for (const link of links) {
    assert.equal(safeHref(link), null, link);
    assert.equal(
      parseInlineMarkdown("[untrusted](" + link + ")").some((run) => run.href),
      false,
      link,
    );
    assert.throws(
      () => validateRichText([{ text: "untrusted", href: link }], "untrusted"),
      /Unsafe/,
    );
  }
  assert.equal(
    plainInlineText(parseInlineMarkdown("Keep C++ and x_y; **incomplete")),
    "Keep C++ and x_y; **incomplete",
  );
  assert.throws(
    () => validateRichText([{ text: "extra", bold: true }], "plain"),
    /does not match/,
  );
  assert.deepEqual(validateRichText([], ""), []);
});

test("slicing for pagination preserves strong emphasis and safe link annotations", () => {
  const source = parseInlineMarkdown(
    "Before [**a long link**](https://example.test/) after",
  );
  assert.deepEqual(sliceInlineRuns(source, 9, 16), [
    { text: "long li", bold: true, href: "https://example.test/" },
  ]);
  assert.equal(
    plainInlineText(sliceInlineRuns(source, 0, 12)) +
      plainInlineText(sliceInlineRuns(source, 12)),
    plainInlineText(source),
  );
});
