import test from "node:test";
import assert from "node:assert/strict";
import { appendPdfPage, emptyPdfEvidence } from "./pdf-import-evidence.ts";
import {
  applyAllPdfGroups,
  applyAllPdfRoleDates,
  applyAllPdfContinuations,
  applyAllPdfStructureProposals,
} from "./import-review-batch.ts";
import { detachPdfRoleDate } from "./pdf-role-date-review.ts";
import { detachPdfContinuation } from "./pdf-continuation-review.ts";

function item(str: string, x: number, y: number, w: number, size = 10, fontName = "regular") {
  return { str, transform: [size, 0, 0, size, x, y], fontName, width: w, height: size, hasEOL: true };
}

function buildSyntheticPdf() {
  const source = emptyPdfEvidence();
  const fonts = new Map([
    ["regular", "ABCDEF+Inter-Regular"],
    ["bold", "ABCDEF+Inter-Bold"],
  ]);
  appendPdfPage(source, {
    number: 1,
    width: 612,
    height: 792,
    rotation: 0,
    fonts,
    annotations: [],
    convert: (x, y) => [x, 792 - y],
    items: [
      item("ALEX EXAMPLE", 44, 740, 180, 22, "bold"),
      item("Experience", 44, 700, 90, 13, "bold"),
      item("Harbor Labs — Platform Engineer", 44, 676, 190, 10, "bold"),
      item("2022–2026", 500, 676, 60, 10, "regular"),
      item("• Built idempotent pipelines across distributed queues for", 44, 658, 520, 10, "regular"),
      item("multiple regions with zero silent data loss.", 52, 646, 220, 10, "regular"),
      item("• Reduced p95 API latency across core endpoints by 35%.", 44, 632, 310, 10, "regular"),
    ],
  });
  return source;
}

test("applyAllPdfStructureProposals applies verified groups, dates, and wraps in order and remains reversible", () => {
  const source = buildSyntheticPdf();
  const original = structuredClone(source.evidence);

  const result = applyAllPdfStructureProposals(source, source.evidence, {
    datePairs: [],
    detailPairs: [],
    continuations: [],
  });

  assert.ok(result.counts.groups >= 4, JSON.stringify(result.counts));
  assert.equal(result.counts.dates, 1, JSON.stringify(result.counts));
  assert.equal(result.datePairs.length, 1);
  assert.equal(result.datePairs[0].text, "2022–2026");

  const header = result.review.rows.find(r => r.sourceId === "pdf-row-1");
  const exp = result.review.rows.find(r => r.sourceId === "pdf-row-2");
  const role = result.review.rows.find(r => r.sourceId === "pdf-row-3");
  assert.equal(header?.kind, "header");
  assert.equal(exp?.kind, "experience-heading");
  assert.equal(role?.kind, "role");
  assert.deepEqual(role?.date, { text: "2022–2026", basis: "separate-right-aligned-cell" });
  assert.equal(result.review.rows.some(r => r.sourceId === "pdf-row-4"), false);

  // Original source evidence stays completely untouched.
  assert.deepEqual(source.evidence, original);

  // Running batch apply a second time is idempotent.
  const second = applyAllPdfStructureProposals(source, result.review, {
    datePairs: result.datePairs,
    detailPairs: result.detailPairs,
    continuations: result.continuations,
  });
  assert.equal(second.counts.total, 0);

  // Individual detach helpers reverse attached dates/joins cleanly.
  let restored = result.review;
  for (const join of [...result.continuations].reverse()) {
    restored = detachPdfContinuation(source, restored, join);
  }
  for (const pair of [...result.datePairs].reverse()) {
    restored = detachPdfRoleDate(source, restored, pair);
  }
  assert.ok(restored.rows.some(r => r.sourceId === "pdf-row-4"));
  assert.equal(restored.rows.find(r => r.sourceId === "pdf-row-3")?.date, undefined);
});

test("individual batch helpers work independently and skip safely when no proposals remain", () => {
  const source = buildSyntheticPdf();
  const grouped = applyAllPdfGroups(source, source.evidence);
  assert.ok(grouped.applied >= 4);
  const dated = applyAllPdfRoleDates(source, grouped.review, []);
  assert.equal(dated.applied, 1);
  const joined = applyAllPdfContinuations(source, dated.review, []);
  assert.equal(joined.review.rows.length, dated.review.rows.length - joined.applied);
});
