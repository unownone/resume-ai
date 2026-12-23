import { IMPORT_LIMITS } from "../packages/domain/import-limits.ts";
import type { ImportEvidence } from "../server/import-evidence.ts";
import type { PdfEvidence } from "./pdf-import-evidence.ts";

type Row = ImportEvidence["rows"][number];
export type ContinuationPair = { firstSourceId: string; nextSourceId: string; page: number };
const text = (row: Row) => row.runs.map(run => run.text).join("");
const bullet = /^\s*[•◦▪‣⁃–*]\s+/u;
const equalRuns = (a: Row, b: Row) => a.runs.length === b.runs.length &&
  a.runs.every((run, i) => {
    const other = b.runs[i];
    return run.text === other.text && run.link?.href === other.link?.href &&
      run.link?.evidence === other.link?.evidence && run.color===other.color &&
      (["bold", "italic", "underline", "strike"] as const).every(key => run[key] === other[key]);
  });
/** Exact editable replacement for the literal standard bullet; keep every
 * authored run and mark. A linked marker or empty body is not eligible. */
export function groupedPdfBullet(original: Row): Row | undefined {
  const first=original.runs[0], prefix=/^\s*•\s+/u.exec(first?.text??"")?.[0];
  if(original.kind!=="paragraph"||original.date||!prefix||first.link||first.text.length<=prefix.length)return;
  return {...original,kind:"bullet",runs:[{...first,text:first.text.slice(prefix.length)},...original.runs.slice(1)]};
}
const exact = (row: Row, original: Row) => row.sourceId === original.sourceId &&
  !row.date && !original.date && row.page === original.page && row.observedFont === original.observedFont &&
  (row.kind === "paragraph" && original.kind === "paragraph" && equalRuns(row, original) ||
    row.kind === "bullet" && Boolean(groupedPdfBullet(original) && equalRuns(row, groupedPdfBullet(original)!)));

function merged(first: Row, next: Row): Row {
  const runs = [...first.runs];
  if (!/\s$/u.test(text(first)) && !/^\s/u.test(text(next))) runs.push({ text: " " });
  runs.push(...next.runs);
  if (runs.length > IMPORT_LIMITS.runsPerRow ||
      runs.reduce((size, run) => size + run.text.length + (run.link?.href.length ?? 0), 0) > IMPORT_LIMITS.rowText)
    throw Error("Joined source rows exceed the evidence size budget.");
  return { ...first, runs };
}

/**
 * Advisory only: two consecutive, unchanged horizontal PDF rows in a wide text
 * column, with a tight baseline interval and compatible start positions.
 * Never join across pages, columns or a visible new bullet. The wide first
 * line and absence of other items at either baseline make this deliberately
 * inapplicable to ambiguous sidebar layouts and aligned date cells.
 */
export function proposePdfContinuations(source: PdfEvidence, review: ImportEvidence): ContinuationPair[] {
  if (review.format !== "pdf") return [];
  const originals = new Map(source.evidence.rows.map((row, i) => [row.sourceId, { row, i }]));
  const occupied = new Set<string>();
  const pairs: ContinuationPair[] = [];
  for (const [index, first] of review.rows.entries()) {
    const next = review.rows[index + 1];
    if (!next || occupied.has(first.sourceId) || occupied.has(next.sourceId)) continue;
    const a = originals.get(first.sourceId), b = originals.get(next.sourceId);
    if (!a || !b || b.i !== a.i + 1 || !exact(first, a.row) || next.kind!=="paragraph" || !exact(next, b.row) ||
      first.page === undefined || first.page !== next.page) continue;
    const firstText = text(first).trim(), nextText = text(next).trim();
    if (!firstText || !nextText || bullet.test(nextText) ||
      /[.!?;:\p{Pd}\u00ad/]$/u.test(firstText) || !/^\p{Ll}/u.test(nextText) ||
      /^(?:19|20)\d{2}/u.test(nextText)) continue;
    const page = source.pages.find(p => p.page === first.page);
    if (!page || page.rotation || source.warnings.some(w => w.page === page.page && w.code === "rotated_text_order_unverified")) continue;
    const g = page.rows.find(row => row.sourceId === first.sourceId);
    const h = page.rows.find(row => row.sourceId === next.sourceId);
    const size = g?.measuredSizePt;
    if (!g || !h || size === undefined || !Number.isFinite(size) || h.measuredSizePt !== size ||
      size < 6 || size > 24 || (first.observedFont !== next.observedFont)) continue;
    const [left, top, right, baseline] = g.bbox;
    const [nextLeft, nextTop, nextRight, nextBaseline] = h.bbox;
    if (![left, top, right, baseline, nextLeft, nextTop, nextRight, nextBaseline].every(Number.isFinite) ||
      left < 0 || nextLeft < 0 || top < 0 || nextTop < 0 || right > page.widthPt + .75 || nextRight > page.widthPt + .75 ||
      right - left < page.widthPt * .58 || right < page.widthPt * .75 ||
      nextRight <= nextLeft || nextRight > right + size * 1.5 ||
      nextBaseline - baseline < size * .95 || nextBaseline - baseline > size * 1.35 ||
      nextBaseline > page.heightPt || baseline <= top || nextBaseline <= nextTop ||
      page.rows.some(row => row !== g && row !== h && (Math.abs(row.bbox[3] - baseline) <= .75 ||
        Math.abs(row.bbox[3] - nextBaseline) <= .75))) continue;
    const indent = nextLeft - left;
    if ((first.kind==="bullet"||bullet.test(firstText)) ? indent < size * .3 || indent > size * 1.5 : Math.abs(indent) > .75) continue;
    try { merged(first, next); } catch { continue; }
    pairs.push({ firstSourceId: first.sourceId, nextSourceId: next.sourceId, page: page.page });
    occupied.add(first.sourceId); occupied.add(next.sourceId);
  }
  return pairs;
}
function samePair(a: ContinuationPair, b: ContinuationPair) {
  return a.firstSourceId === b.firstSourceId && a.nextSourceId === b.nextSourceId && a.page === b.page;
}
export function attachPdfContinuation(source: PdfEvidence, review: ImportEvidence, pair: ContinuationPair): ImportEvidence {
  if (!proposePdfContinuations(source, review).some(p => samePair(p, pair)))
    throw Error("Review an unchanged adjacent PDF continuation before joining it.");
  const first = review.rows.find(row => row.sourceId === pair.firstSourceId)!;
  const next = review.rows.find(row => row.sourceId === pair.nextSourceId)!;
  return { ...review, rows: review.rows.flatMap(row => row === first ? [merged(first, next)] : row === next ? [] : [row]) };
}
export function detachPdfContinuation(source: PdfEvidence, review: ImportEvidence, pair: ContinuationPair): ImportEvidence {
  const firstIndex = source.evidence.rows.findIndex(row => row.sourceId === pair.firstSourceId);
  const first = source.evidence.rows[firstIndex], next = source.evidence.rows[firstIndex + 1];
  const current = review.rows.find(row => row.sourceId === pair.firstSourceId);
  const restoredFirst = current?.kind==="bullet"&&first ? groupedPdfBullet(first) : first;
  if (!first || !next || next.sourceId !== pair.nextSourceId || first.page !== pair.page || next.page !== pair.page ||
    !current || !restoredFirst || current.kind !== restoredFirst.kind || current.page !== first.page || current.date ||
    current.observedFont !== first.observedFont || !equalRuns(current, merged(restoredFirst, next)) ||
    review.rows.some(row => row.sourceId === pair.nextSourceId))
    throw Error("The joined rows no longer match the reviewed source.");
  return { ...review, rows: review.rows.flatMap(row => row === current ? [restoredFirst, next] : [row]) };
}
