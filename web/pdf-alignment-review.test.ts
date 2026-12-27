import test from "node:test";
import assert from "node:assert/strict";
import { appendPdfPage, emptyPdfEvidence } from "./pdf-import-evidence.ts";
import { stageImport, type ImportEvidence } from "../server/import-evidence.ts";
import { proposePdfAlignment, applyPdfAlignment } from "./pdf-alignment-review.ts";

test("detects centered solo header and contact rows without centering left-aligned body lines", () => {
  const source = emptyPdfEvidence();
  const item = (str: string, x: number, y: number, w: number, sz = 10) => ({
    str, transform: [sz, 0, 0, sz, x, y], width: w, height: sz, fontName: "f", hasEOL: true,
  });
  appendPdfPage(source, {
    number: 1, width: 595.28, height: 841.89, rotation: 0,
    items: [
      item("Jordan Example", 200, 800, 195.28, 24),
      item("GitHub · jordan@example.test", 120, 775, 355.28, 10),
      item("Summary sentence spanning across the page left margin to right.", 28, 750, 539, 10),
      item("Short left label", 28, 725, 90, 10),
    ],
    annotations: [], fonts: new Map(), convert: (x, y) => [x, 841.89 - y],
  });
  const review: ImportEvidence = structuredClone(source.evidence);
  review.rows[0].kind = "header";
  review.rows[1].kind = "contact";
  const staged = stageImport(review);
  const proposals = proposePdfAlignment(source, staged.provenance, staged.children, 28, 28);
  assert.deepEqual(proposals.map(p => [p.sourceId, p.align]), [["pdf-row-1", "center"], ["pdf-row-2", "center"]]);
  const aligned = applyPdfAlignment(staged.children, proposals);
  assert.equal(aligned[0].typography?.align, "center");
  assert.equal(aligned[1].typography?.align, "center");
  assert.equal(aligned[2].typography?.align, undefined);
  assert.equal(aligned[3].typography?.align, undefined);
});
