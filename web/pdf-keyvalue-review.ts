import type { ImportEvidence } from "../server/import-evidence.ts";
import type { PdfEvidence } from "./pdf-import-evidence.ts";
import type { ResumeNode } from "../packages/domain/types.ts";

type Row = ImportEvidence["rows"][number];
export type KeyValuePair = {
  keySourceId: string;
  valueSourceId: string;
  page: number;
  tabXPt: number;
  tabWidthPt: number;
};

const textOf = (row: Row) => row.runs.map(r => r.text).join("");

/**
 * Detect consecutive 2-column key-value rows (e.g. Skills / Technologies tables)
 * where left labels share the section left edge and right values share a
 * consistent tab column (>= 8pt past the label).
 */
export function proposePdfKeyValuePairs(
  source: PdfEvidence,
  review: ImportEvidence,
  leftMarginPt?: number,
): KeyValuePair[] {
  if (review.format !== "pdf") return [];
  const rawPairs: { keyRow: Row; valRow: Row; page: number; leftX: number; tabX: number; baseline: number }[] = [];
  for (let i = 0; i < review.rows.length - 1; i++) {
    const a = review.rows[i], b = review.rows[i + 1];
    if (a.kind !== "paragraph" || b.kind !== "paragraph" || a.date || b.date || a.detail || b.detail) continue;
    if (a.page === undefined || a.page !== b.page) continue;
    const page = source.pages.find(p => p.page === a.page);
    if (!page || page.rotation) continue;
    const ga = page.rows.find(r => r.sourceId === a.sourceId);
    const gb = page.rows.find(r => r.sourceId === b.sourceId);
    if (!ga || !gb) continue;
    const [ax, , ar, ab] = ga.bbox, [bx, , br, bb] = gb.bbox;
    if (![ax, ar, ab, bx, br, bb].every(Number.isFinite)) continue;
    if (Math.abs(ab - bb) > 1.5) continue;
    if (page.rows.filter(r => Math.abs(r.bbox[3] - ab) <= 1.5).length !== 2) continue;
    if (ax >= page.widthPt * 0.25 || ar - ax > page.widthPt * 0.35 || bx - ar < 8 || bx > page.widthPt * 0.45 || br <= bx) continue;
    const lt = textOf(a).trim(), rt = textOf(b).trim();
    if (!lt || !rt || lt.length > 40 || /[.!?]$/u.test(lt) || /^\s*[•◦▪‣⁃–*]\s+/u.test(lt)) continue;
    rawPairs.push({ keyRow: a, valRow: b, page: a.page, leftX: ax, tabX: bx, baseline: ab });
  }
  const out: KeyValuePair[] = [];
  for (let i = 0; i < rawPairs.length; i++) {
    let end = i + 1;
    while (
      end < rawPairs.length &&
      rawPairs[end].page === rawPairs[i].page &&
      Math.abs(rawPairs[end].tabX - rawPairs[i].tabX) <= 1.5 &&
      Math.abs(rawPairs[end].leftX - rawPairs[i].leftX) <= 1.5 &&
      rawPairs[end].baseline - rawPairs[end - 1].baseline <= 28
    ) {
      end++;
    }
    if (end - i >= 2) {
      const avgTabX = rawPairs.slice(i, end).reduce((s, p) => s + p.tabX, 0) / (end - i);
      const baseLeft = leftMarginPt ?? Math.min(...rawPairs.slice(i, end).map(p => p.leftX));
      const tabWidthPt = Math.max(12, Math.min(240, Math.round((avgTabX - baseLeft) * 100) / 100));
      for (let k = i; k < end; k++) {
        const p = rawPairs[k];
        out.push({
          keySourceId: p.keyRow.sourceId,
          valueSourceId: p.valRow.sourceId,
          page: p.page,
          tabXPt: Math.round(avgTabX * 100) / 100,
          tabWidthPt,
        });
      }
    }
    i = end - 1;
  }
  return out;
}

function trimTrailingSpaceRuns(runs: Row["runs"]): Row["runs"] {
  const copy = runs.map(r => ({ ...r }));
  while (copy.length > 0) {
    const last = copy[copy.length - 1];
    if (!last.link && !last.text.trim()) { copy.pop(); continue; }
    if (!last.link && /\s+$/u.test(last.text)) { last.text = last.text.replace(/\s+$/u, ""); }
    break;
  }
  return copy;
}

export type KeyValueSplit = {
  sourceId: string;
  page: number;
  charOffset: number;
  tabXPt: number;
  tabWidthPt: number;
};

/**
 * If a key-value table has a wider label on one row (e.g. gap < 18pt), PDF.js
 * merges the key and value onto one line. When that adjacent line has a visual
 * span starting at the exact table tab column, split it back with a `\t` run.
 */
export function proposePdfKeyValueSplits(
  source: PdfEvidence,
  review: ImportEvidence,
  pairs: readonly KeyValuePair[],
): KeyValueSplit[] {
  if (!pairs.length || !source.visualEvidence) return [];
  const splits: KeyValueSplit[] = [];
  const used = new Set(pairs.flatMap(p => [p.keySourceId, p.valueSourceId]));
  const lastByPage = new Map<string, KeyValuePair>();
  for (const p of pairs) lastByPage.set(`${p.page}:${p.tabXPt}`, p);
  for (const table of lastByPage.values()) {
    const valIdx = review.rows.findIndex(r => r.sourceId === table.valueSourceId);
    const valPage = source.pages.find(p => p.page === table.page);
    const valGeom = valPage?.rows.find(r => r.sourceId === table.valueSourceId);
    if (valIdx < 0 || !valPage || !valGeom) continue;
    let prevBaseline = valGeom.bbox[3];
    for (let i = valIdx + 1; i < review.rows.length; i++) {
      const row = review.rows[i];
      if (used.has(row.sourceId) || row.kind !== "paragraph" || row.page !== table.page || row.date || row.detail) break;
      const g = valPage.rows.find(r => r.sourceId === row.sourceId);
      if (!g || g.bbox[3] - prevBaseline > 28 || g.bbox[0] >= table.tabXPt - 8) break;
      const obs = source.visualEvidence.rows[row.sourceId];
      const match = obs?.find(o => o.start > 0 && Math.abs(o.bbox[0] - table.tabXPt) <= 1.5 && o.text.trim());
      if (!match) break;
      const full = textOf(row);
      const before = full.slice(0, match.start).trim();
      if (!before || before.length > 40 || /[.!?]$/u.test(before)) break;
      splits.push({
        sourceId: row.sourceId,
        page: table.page,
        charOffset: match.start,
        tabXPt: table.tabXPt,
        tabWidthPt: table.tabWidthPt,
      });
      used.add(row.sourceId);
      prevBaseline = g.bbox[3];
    }
  }
  return splits;
}

function splitRunsAt(runs: Row["runs"], offset: number): Row["runs"] {
  const left: Row["runs"] = [], right: Row["runs"] = [];
  let cursor = 0;
  for (const r of runs) {
    const end = cursor + r.text.length;
    if (end <= offset) left.push(r);
    else if (cursor >= offset) right.push(r);
    else {
      const a = r.text.slice(0, offset - cursor), b = r.text.slice(offset - cursor);
      if (a) left.push({ ...r, text: a });
      if (b) right.push({ ...r, text: b });
    }
    cursor = end;
  }
  return [...trimTrailingSpaceRuns(left), { text: "\t" }, ...right];
}

export function attachPdfKeyValuePairs(
  review: ImportEvidence,
  pairs: readonly KeyValuePair[],
  splits: readonly KeyValueSplit[] = [],
): ImportEvidence {
  if (!pairs.length && !splits.length) return review;
  const byKey = new Map(pairs.map(p => [p.keySourceId, p]));
  const drop = new Set(pairs.map(p => p.valueSourceId));
  const splitById = new Map(splits.map(s => [s.sourceId, s]));
  const rowMap = new Map(review.rows.map(r => [r.sourceId, r]));
  return {
    ...review,
    rows: review.rows.flatMap(row => {
      if (drop.has(row.sourceId)) return [];
      const split = splitById.get(row.sourceId);
      if (split) return [{ ...row, runs: splitRunsAt(row.runs, split.charOffset) }];
      const pair = byKey.get(row.sourceId);
      if (!pair) return [row];
      const val = rowMap.get(pair.valueSourceId);
      if (!val) return [row];
      const keyRuns = trimTrailingSpaceRuns(row.runs);
      const runs = [...keyRuns, { text: "\t" }, ...val.runs];
      return [{ ...row, runs }];
    }),
  };
}

export function applyPdfKeyValueTabWidth(
  nodes: readonly ResumeNode[],
  provenance: readonly { sourceId: string; blockId: string; page?: number }[],
  pairs: readonly KeyValuePair[],
  splits: readonly KeyValueSplit[] = [],
): ResumeNode[] {
  const tabByBlock = new Map<string, number>();
  for (const pair of pairs) {
    const ref = provenance.find(p => p.sourceId === pair.keySourceId && p.page === pair.page);
    if (ref) tabByBlock.set(ref.blockId, pair.tabWidthPt);
  }
  for (const split of splits) {
    const ref = provenance.find(p => p.sourceId === split.sourceId && p.page === split.page);
    if (ref) tabByBlock.set(ref.blockId, split.tabWidthPt);
  }
  if (!tabByBlock.size) return [...nodes];
  const visit = (items: readonly ResumeNode[]): ResumeNode[] => items.map(node => ({
    ...node,
    ...(tabByBlock.has(node.id) ? { typography: { ...node.typography, tabWidth: tabByBlock.get(node.id)! } } : {}),
    ...(node.children ? { children: visit(node.children) } : {}),
  }));
  return visit(nodes);
}
