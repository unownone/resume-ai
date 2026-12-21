import assert from "node:assert/strict";
import { test } from "node:test";
import { describeImportWarning, indexReviewBlocks, omitImportWarning, reviewSectionCounts } from "../web/import-warning-review.ts";
import type { ResumeNode } from "../packages/domain/types.ts";

const ambiguous = { sourceId: "source", kind: "role", page: 2, observedFont: "Unknown Example Font",
  runs: [{ text: "Role", link: { href: "https://example.invalid/unconfirmed", evidence: "ambiguous" } }],
  date: { text: "2020–2021", basis: "ambiguous" } };
const preserved = { sourceId: "other", kind: "paragraph", runs: [{ text: "Other content" }] };
const warning = { sourceId: "source", blockId: "role", code: "link_unconfirmed", page: 2, runIndex: 0 };
test("warning details use actual staged fields and leave unverifiable values unresolved", () => {
  const role: ResumeNode = { id: "role", type: "role", text: "Role 2020–2021", richText: [{ text: "Role" }] };
  const children: ResumeNode[] = [{ id: "work", type: "section", text: "Work", children: [{
    id: "employer", type: "experience", text: "Company", children: [role],
  }] }];
  const block = indexReviewBlocks(children).get("role");
  assert.equal(block?.parent?.id, "employer");
  assert.deepEqual(reviewSectionCounts(children), [{ id: "work", label: "Work", count: 2 }]);
  const link = describeImportWarning(warning, ambiguous, block, "Inter");
  assert.equal(link.original, "https://example.invalid/unconfirmed");
  assert.equal(link.proposed, "No clickable target");
  const date = describeImportWarning({ ...warning, code: "date_unconfirmed" }, ambiguous, block, "Inter");
  assert.equal(date.original, "2020–2021");
  assert.equal(date.proposed, "Shown as text: Role 2020–2021");
  const font = describeImportWarning({ ...warning, code: "observed_font_not_in_catalog" }, ambiguous, block, "Inter");
  assert.equal(font.original, "Unknown Example Font");
  assert.equal(font.proposed, "Inter (configured)");
});

test("explicit omissions change only the selected field or row, never the original evidence", () => {
  const original = { format: "pdf", rows: [ambiguous, preserved] };
  const snapshot = JSON.stringify(original);
  const result = omitImportWarning(original, warning, "link");
  assert.deepEqual(result.rows, [{ ...ambiguous, runs: [{ text: "Role" }] }, preserved]);
  const noFont = { ...ambiguous } as { observedFont?: string };
  delete noFont.observedFont;
  assert.deepEqual(omitImportWarning(original, warning, "font").rows, [noFont, preserved]);
  const noDate = { ...ambiguous } as { date?: unknown };
  delete noDate.date;
  assert.deepEqual(omitImportWarning(original, warning, "date").rows, [noDate, preserved]);
  assert.deepEqual(omitImportWarning(original, warning, "row").rows, [preserved]);
  assert.throws(() => omitImportWarning({ ...original, rows: [ambiguous] }, warning, "row"), /at least one source row/);
  assert.throws(() => omitImportWarning(original, { ...warning, runIndex: 4 }, "link"), /No matching source link/);
  assert.equal(JSON.stringify(original), snapshot);
});
