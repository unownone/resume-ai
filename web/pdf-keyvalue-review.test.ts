import test from "node:test";
import assert from "node:assert/strict";
import { appendPdfPage, emptyPdfEvidence } from "./pdf-import-evidence.ts";
import { stageImport } from "../server/import-evidence.ts";
import { proposePdfKeyValuePairs, attachPdfKeyValuePairs, applyPdfKeyValueTabWidth } from "./pdf-keyvalue-review.ts";

test("detects aligned 2-column key-value rows, merges with tab, and preserves tabWidth", () => {
  const source = emptyPdfEvidence();
  const item = (str: string, x: number, y: number, w: number, hasEOL = true) => ({
    str, transform: [10, 0, 0, 10, x, y], width: w, height: 10, fontName: "f", hasEOL,
  });
  appendPdfPage(source, {
    number: 1, width: 595.28, height: 841.89, rotation: 0,
    items: [
      item("Skills", 28, 700, 40),
      item("Languages", 28, 680, 55, false),
      item("Go, TypeScript, Python", 125, 680, 130, true),
      item("Databases", 28, 665, 52, false),
      item("PostgreSQL, Redis", 125, 665, 110, true),
      item("Payments", 28, 650, 48, false),
      item("Stripe, Adyen", 125, 650, 80, true),
    ],
    annotations: [], fonts: new Map(), convert: (x, y) => [x, 841.89 - y],
  });
  const pairs = proposePdfKeyValuePairs(source, source.evidence, 28);
  assert.equal(pairs.length, 3);
  assert.equal(pairs[0].tabWidthPt, 97);
  const merged = attachPdfKeyValuePairs(source.evidence, pairs);
  assert.equal(merged.rows.length, 4);
  assert.equal(merged.rows[1].runs.map(r => r.text).join(""), "Languages\tGo, TypeScript, Python");
  const staged = stageImport(merged);
  const styled = applyPdfKeyValueTabWidth(staged.children, staged.provenance, pairs);
  assert.equal(styled[1].typography?.tabWidth, 97);
  assert.equal(styled[2].typography?.tabWidth, 97);
  assert.equal(styled[3].typography?.tabWidth, 97);
});
