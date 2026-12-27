import { stageImport, type ImportEvidence, type ImportWarning } from "../server/import-evidence.ts";
import { edgeMarginMm, nameSizePt } from "../packages/domain/page-design.ts";
import { resumeRowLeading } from "../packages/domain/row-metrics.ts";
import type { DateTypography, ResumeDesign, ResumeNode, RichTextRun, Typography } from "../packages/domain/types.ts";
import { uniformPdfPaper } from "./import-paper.ts";
import { isSymbolBulletFont } from "./pdf-import-evidence.ts";
import { resolvePdfCatalogFace, type PdfFontEvidence } from "./pdf-font-review.ts";
import { proposeRichPdfGroups } from "./pdf-group-review.ts";
import { proposePdfRoleDates, type DatePair } from "./pdf-role-date-review.ts";
import { proveSinglePdfRightDetails, type SingleRightDetailProof } from "./pdf-right-cell-evidence.ts";
import { proposePdfKeyValuePairs, proposePdfKeyValueSplits, attachPdfKeyValuePairs, applyPdfKeyValueTabWidth, type KeyValuePair, type KeyValueSplit } from "./pdf-keyvalue-review.ts";
import { proposeRichPdfContinuations, attachRichPdfContinuations, continuationSeparator, continuationSourceIds, type ContinuationPair } from "./pdf-continuation-review.ts";
import { proposePdfAlignment, applyPdfAlignment } from "./pdf-alignment-review.ts";
import { measureSingleColumnMargins } from "./pdf-side-insets-review.ts";
import { exactSourceTextColors, exactSpanColor } from "./pdf-source-link-color.ts";
import { exactPdfFaceCoversText } from "./pdf-font-review.ts";

type Row = ImportEvidence["rows"][number];
type Face = Required<Pick<Typography, "font" | "weight" | "italic">>;
type SpanStyle = { face?: Face; color?: string; sizePt?: number };
type SourceSegment = { sourceId: string; skipPrefix: number; startInOrig: number; endInOrig: number; sepBefore: string };

export type AutoStructuredPdfResult = {
  reviewEvidence: ImportEvidence;
  children: ResumeNode[];
  provenance: ReturnType<typeof stageImport>["provenance"];
  warnings: ImportWarning[];
  design: Partial<ResumeDesign>;
  datePairs: DatePair[];
  detailProofs: SingleRightDetailProof[];
  continuations: ContinuationPair[];
  keyValuePairs: KeyValuePair[];
  keyValueSplits: KeyValueSplit[];
  summary: {
    applied: boolean;
    paper?: "A4" | "Letter";
    bodyFont?: string;
    emphasisFont?: string;
    bodySizePt?: number;
    sections: number;
    employers: number;
    roles: number;
    bullets: number;
    continuations: number;
    dates: number;
    details: number;
    keyValues: number;
    dividers: number;
    borderlessLinks: boolean;
    linkColor?: string;
  };
};

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
const round2 = (n: number) => Math.round(n * 100) / 100;
const rowText = (row: Row) => row.runs.map(r => r.text).join("");
const hexRe = /^#[0-9a-f]{6}$/iu;

function trimTrailingBlankRuns(runs: Row["runs"]): Row["runs"] {
  const out = runs.map(r => ({ ...r }));
  while (out.length > 0) {
    const last = out[out.length - 1];
    if (!last.link && !last.text.trim()) { out.pop(); continue; }
    if (!last.link && /\s+$/u.test(last.text)) last.text = last.text.replace(/\s+$/u, "");
    break;
  }
  return out;
}

function buildCharStyleMap(
  source: PdfFontEvidence,
  sourceId: string,
): (SpanStyle | undefined)[] | undefined {
  const orig = source.evidence.rows.find(r => r.sourceId === sourceId);
  const obs = source.visualEvidence?.rows[sourceId];
  if (!orig || !obs?.length) return undefined;
  const text = rowText(orig);
  const styles = new Array<SpanStyle | undefined>(text.length);
  for (const span of obs) {
    if (!Number.isInteger(span.start) || !Number.isInteger(span.end) || span.start < 0 || span.end > text.length || span.start >= span.end) continue;
    if (text.slice(span.start, span.end) !== span.text) continue;
    const isSymbol = isSymbolBulletFont(span.faceName);
    const face = !isSymbol && span.faceName ? resolvePdfCatalogFace(span.faceName) : undefined;
    const color = span.color && hexRe.test(span.color) ? span.color.toLowerCase() : undefined;
    const sizePt = typeof span.sizePt === "number" && Number.isFinite(span.sizePt) && span.sizePt >= 6 && span.sizePt <= 60 ? span.sizePt : undefined;
    if (!face && !color && sizePt === undefined) continue;
    for (let i = span.start; i < span.end; i++) styles[i] = { face, color, sizePt };
  }
  return styles;
}

function composeCharStyles(
  source: PdfFontEvidence,
  segments: readonly SourceSegment[],
  targetLength: number,
): (SpanStyle | undefined)[] {
  const out = new Array<SpanStyle | undefined>(targetLength);
  let cursor = 0;
  for (const seg of segments) {
    cursor += seg.sepBefore.length;
    const map = buildCharStyleMap(source, seg.sourceId);
    const sliceLen = seg.endInOrig - (seg.startInOrig + seg.skipPrefix);
    if (map) {
      for (let i = 0; i < sliceLen && cursor + i < targetLength; i++) {
        out[cursor + i] = map[seg.startInOrig + seg.skipPrefix + i];
      }
    }
    cursor += sliceLen;
  }
  return out;
}

function styleKey(s: SpanStyle | undefined): string {
  if (!s) return "";
  return `${s.face?.font ?? ""}|${s.face?.weight ?? ""}|${s.face?.italic ?? ""}|${s.color ?? ""}`;
}

function paintRunsWithStyles(
  runs: readonly RichTextRun[],
  charStyles: readonly (SpanStyle | undefined)[],
  nodeText: string,
  baseFace: { font: string; weight: number; italic: boolean } | undefined,
  baseColor: string | undefined,
  emphasisFont: string | undefined,
  linkColor: string | undefined,
): { richText: RichTextRun[]; hasMixedWeight: boolean; hasMixedItalic: boolean; hasMixedColor: boolean } {
  // Re-segment each run only at verified style transitions (never splits text content).
  const out: RichTextRun[] = [];
  let cursor = 0;
  const seenWeights = new Set<number>();
  const seenItalics = new Set<boolean>();
  const seenColors = new Set<string>();

  for (const run of runs) {
    const start = cursor;
    const end = start + run.text.length;
    cursor = end;
    if (!run.text.trim()) {
      out.push({ ...run });
      continue;
    }

    // Collect effective style per non-whitespace char inside this run; let whitespace inherit left neighbor.
    const effective = new Array<SpanStyle | undefined>(run.text.length);
    let lastDefined: SpanStyle | undefined;
    for (let i = 0; i < run.text.length; i++) {
      const ch = run.text[i];
      const st = charStyles[start + i];
      if (/\S/u.test(ch)) {
        effective[i] = st;
        if (st) lastDefined = st;
      } else {
        effective[i] = lastDefined;
      }
    }
    // Backfill leading spaces inside run from first defined char.
    const firstDef = effective.find(Boolean);
    for (let i = 0; i < effective.length && !effective[i]; i++) effective[i] = firstDef;

    let segStart = 0;
    while (segStart < run.text.length) {
      const ref = effective[segStart];
      const refKey = styleKey(ref);
      let segEnd = segStart + 1;
      while (segEnd < run.text.length && styleKey(effective[segEnd]) === refKey) segEnd++;
      const piece = run.text.slice(segStart, segEnd);
      const nextRun: RichTextRun = { ...run, text: piece };

      const w = ref?.face?.weight;
      const it = ref?.face?.italic;
      const col = ref?.color;
      if (w !== undefined) seenWeights.add(w);
      if (it !== undefined) seenItalics.add(it);
      if (col !== undefined) seenColors.add(col);

      const isBold = w !== undefined && w >= 600 && (
        !baseFace || baseFace.weight < 600 || (ref?.face?.font === emphasisFont && baseFace.font !== emphasisFont)
      );
      const isItalic = it === true && (!baseFace || !baseFace.italic);
      if (isBold) nextRun.bold = true;
      else delete nextRun.bold;
      if (isItalic) nextRun.italic = true;
      else delete nextRun.italic;

      if (col && piece.trim()) {
        if (run.href && linkColor && col === linkColor) {
          // Link color comes from design.color; no redundant run color needed.
          delete nextRun.color;
        } else if (baseColor && col === baseColor) {
          delete nextRun.color;
        } else {
          nextRun.color = col;
        }
      }
      out.push(nextRun);
      segStart = segEnd;
    }
  }

  // Merge adjacent runs with identical properties to keep richText compact.
  const merged: RichTextRun[] = [];
  for (const r of out) {
    const prev = merged.at(-1);
    if (
      prev &&
      prev.href === r.href &&
      prev.color === r.color &&
      prev.sizePt === r.sizePt &&
      prev.spacePt === r.spacePt &&
      prev.bold === r.bold &&
      prev.italic === r.italic &&
      prev.underline === r.underline &&
      prev.strike === r.strike
    ) {
      prev.text += r.text;
    } else {
      merged.push(r);
    }
  }

  if (merged.map(r => r.text).join("") !== nodeText) {
    return { richText: [...runs], hasMixedWeight: false, hasMixedItalic: false, hasMixedColor: false };
  }
  return {
    richText: merged,
    hasMixedWeight: seenWeights.size > 1,
    hasMixedItalic: seenItalics.size > 1,
    hasMixedColor: seenColors.size > 1,
  };
}

/**
 * Automatically structure and style an extracted local PDF into a high-fidelity,
 * editable resume candidate. Leaves `source.evidence` completely untouched so
 * every step remains reversible in the import review dialog.
 */
export function autoStructurePdfImport(
  source: PdfFontEvidence,
  fallbackDesign: Partial<ResumeDesign>,
): AutoStructuredPdfResult {
  const hasColumnRisk = source.warnings.some(
    w => w.code === "multi_column_reading_order_requires_review" || w.code === "rotated_text_order_unverified",
  );
  const paper = uniformPdfPaper(source.pages);
  const margins = paper && !hasColumnRisk ? measureSingleColumnMargins(source, paper) : undefined;
  const contentRightByPage = new Map<number, number>();
  if (margins) {
    for (const p of source.pages) contentRightByPage.set(p.page, p.widthPt - margins.rightPt);
  }

  // Track exact provenance segments from each original row to the transformed row.
  const segmentMap = new Map<string, SourceSegment[]>();
  for (const row of source.evidence.rows) {
    const len = rowText(row).length;
    segmentMap.set(row.sourceId, [{ sourceId: row.sourceId, skipPrefix: 0, startInOrig: 0, endInOrig: len, sepBefore: "" }]);
  }

  let review: ImportEvidence = structuredClone(source.evidence);
  let datePairs: DatePair[] = [];
  let detailProofs: SingleRightDetailProof[] = [];
  let continuations: ContinuationPair[] = [];
  let keyValuePairs: KeyValuePair[] = [];
  let keyValueSplits: KeyValueSplit[] = [];

  if (!hasColumnRisk) {
    // 1. Structural classification (header, contact, headings, bullets, employers, roles).
    const stripPrefixFromRuns = (runs: Row["runs"], skip: number): Row["runs"] | undefined => {
      if (skip <= 0) return runs;
      let remaining = skip;
      const out: Row["runs"] = [];
      for (const run of runs) {
        if (remaining > 0) {
          if (run.link) return undefined;
          if (run.text.length <= remaining) {
            remaining -= run.text.length;
            continue;
          }
          out.push({ ...run, text: run.text.slice(remaining) });
          remaining = 0;
        } else {
          out.push(run);
        }
      }
      if (remaining > 0 || !out.some(r => r.text.length > 0)) return undefined;
      return out;
    };
    const groups = proposeRichPdfGroups(source, review);
    const groupById = new Map(groups.map(g => [g.sourceId, g]));
    review = {
      ...review,
      rows: review.rows.map(row => {
        const g = groupById.get(row.sourceId);
        if (!g) return row;
        if (g.marker) {
          const stripped = stripPrefixFromRuns(row.runs, g.marker.length);
          if (stripped) {
            const skip = g.marker.length;
            const origLen = rowText(row).length;
            segmentMap.set(row.sourceId, [{ sourceId: row.sourceId, skipPrefix: skip, startInOrig: 0, endInOrig: origLen, sepBefore: "" }]);
            return { ...row, kind: g.kind, runs: stripped };
          }
        }
        return { ...row, kind: g.kind };
      }),
    };

    // 2. Attach right-aligned dates to both role and employer rows.
    datePairs = proposePdfRoleDates(source, review);
    if (datePairs.length) {
      const byRole = new Map(datePairs.map(p => [p.roleSourceId, p]));
      const dropDates = new Set(datePairs.map(p => p.dateSourceId));
      review = {
        ...review,
        rows: review.rows.flatMap(row => {
          if (dropDates.has(row.sourceId)) return [];
          const pair = byRole.get(row.sourceId);
          if (!pair) return [row];
          const trimmed = trimTrailingBlankRuns(row.runs);
          const newLen = trimmed.reduce((n, r) => n + r.text.length, 0);
          const seg = segmentMap.get(row.sourceId)?.[0];
          if (seg) segmentMap.set(row.sourceId, [{ ...seg, endInOrig: Math.min(seg.endInOrig, seg.skipPrefix + newLen) }]);
          return [{ ...row, runs: trimmed, date: { text: pair.text, basis: "separate-right-aligned-cell" as const } }];
        }),
      };
    }

    // 3. Attach flush-right non-date trailing details (single or repeated, plain or linked).
    const firstRight = margins ? source.pages[0].widthPt - margins.rightPt : undefined;
    detailProofs = proveSinglePdfRightDetails(source, review, firstRight);
    if (detailProofs.length) {
      const byLabel = new Map(detailProofs.map(d => [d.labelSourceId, d]));
      const dropDetails = new Set(detailProofs.map(d => d.detailSourceId));
      review = {
        ...review,
        rows: review.rows.flatMap(row => {
          if (dropDetails.has(row.sourceId)) return [];
          const proof = byLabel.get(row.sourceId);
          if (!proof) return [row];
          const trimmed = trimTrailingBlankRuns(row.runs);
          const newLen = trimmed.reduce((n, r) => n + r.text.length, 0);
          const seg = segmentMap.get(row.sourceId)?.[0];
          if (seg) segmentMap.set(row.sourceId, [{ ...seg, endInOrig: Math.min(seg.endInOrig, seg.skipPrefix + newLen) }]);
          return [{
            ...row,
            runs: trimmed,
            detail: {
              text: proof.text,
              ...(proof.href ? { href: proof.href } : {}),
              basis: "separate-right-aligned-cell" as const,
            },
          }];
        }),
      };
    }

    // 4. Detect 2-column key-value tables (pairs + single-row wide-label splits).
    keyValuePairs = proposePdfKeyValuePairs(source, review, margins?.leftPt);
    keyValueSplits = proposePdfKeyValueSplits(source, review, keyValuePairs);
    if (keyValuePairs.length || keyValueSplits.length) {
      const origRowMap = new Map(review.rows.map(r => [r.sourceId, r]));
      for (const pair of keyValuePairs) {
        const keyRow = origRowMap.get(pair.keySourceId);
        const valRow = origRowMap.get(pair.valueSourceId);
        if (!keyRow || !valRow) continue;
        const trimmedKey = trimTrailingBlankRuns(keyRow.runs);
        const keyLen = trimmedKey.reduce((n, r) => n + r.text.length, 0);
        const kSeg = segmentMap.get(pair.keySourceId)?.[0];
        const vSeg = segmentMap.get(pair.valueSourceId)?.[0];
        if (kSeg && vSeg) {
          segmentMap.set(pair.keySourceId, [
            { ...kSeg, endInOrig: kSeg.skipPrefix + keyLen },
            { ...vSeg, sepBefore: "\t" },
          ]);
        }
      }
      for (const split of keyValueSplits) {
        const row = origRowMap.get(split.sourceId);
        if (!row) continue;
        const full = rowText(row);
        const leftLen = full.slice(0, split.charOffset).replace(/\s+$/u, "").length;
        const seg = segmentMap.get(split.sourceId)?.[0];
        if (seg) {
          segmentMap.set(split.sourceId, [
            { sourceId: seg.sourceId, skipPrefix: 0, startInOrig: seg.skipPrefix, endInOrig: seg.skipPrefix + leftLen, sepBefore: "" },
            { sourceId: seg.sourceId, skipPrefix: 0, startInOrig: seg.skipPrefix + split.charOffset, endInOrig: seg.endInOrig, sepBefore: "\t" },
          ]);
        }
      }
      review = attachPdfKeyValuePairs(review, keyValuePairs, keyValueSplits);
    }

    // 5. Join wrapped lines (paragraphs and bullets, including uppercase/digit/symbol starts).
    const excludeFromJoin = new Set<string>([
      ...keyValuePairs.flatMap(p => [p.keySourceId, p.valueSourceId]),
      ...keyValueSplits.map(s => s.sourceId),
    ]);
    continuations = proposeRichPdfContinuations(source, review, {
      contentRightByPage,
      excludeSourceIds: excludeFromJoin,
    });
    if (continuations.length) {
      const rowMap = new Map(review.rows.map(r => [r.sourceId, r]));
      for (const pair of continuations) {
        const ids = continuationSourceIds(pair);
        const composed: SourceSegment[] = [];
        for (let idx = 0; idx < ids.length; idx++) {
          const segs = segmentMap.get(ids[idx]) ?? [];
          const sep = idx > 0 ? continuationSeparator(rowMap.get(ids[idx - 1])!, rowMap.get(ids[idx])!) : "";
          segs.forEach((s, si) => composed.push({ ...s, sepBefore: si === 0 ? sep : s.sepBefore }));
        }
        segmentMap.set(ids[0], composed);
      }
      review = attachRichPdfContinuations(review, continuations);
    }
  }

  // Stage into canonical resume tree.
  const staged = stageImport(review);
  let children: ResumeNode[] = staged.children;

  // Apply tabWidth for key-value tables.
  if (keyValuePairs.length || keyValueSplits.length) {
    children = applyPdfKeyValueTabWidth(children, staged.provenance, keyValuePairs, keyValueSplits);
  }

  // Apply centered alignment on solo centered rows.
  if (!hasColumnRisk) {
    const rightPt = margins?.rightPt;
    const alignProposals = proposePdfAlignment(source, staged.provenance, children, margins?.leftPt, rightPt);
    if (alignProposals.length) children = applyPdfAlignment(children, alignProposals);
  }

  // Determine document-level verified visual properties (ONLY from real embedded evidence).
  const bodySizeCounts = new Map<number, number>();
  const regFamilyCounts = new Map<string, number>();
  const boldFamilyCounts = new Map<string, number>();
  const baseColorCounts = new Map<string, number>();
  const bodyPitches: number[] = [];

  for (const page of source.pages) {
    for (let i = 0; i < page.rows.length; i++) {
      const g = page.rows[i];
      const obs = source.visualEvidence?.rows[g.sourceId];
      const orig = source.evidence.rows.find(r => r.sourceId === g.sourceId);
      const len = orig ? rowText(orig).trim().length : 0;
      if (g.measuredSizePt !== undefined && len > 0) {
        bodySizeCounts.set(round2(g.measuredSizePt), (bodySizeCounts.get(round2(g.measuredSizePt)) ?? 0) + len);
      }
      if (obs) {
        for (const span of obs) {
          const n = span.text.trim().length;
          if (!n || isSymbolBulletFont(span.faceName)) continue;
          const face = span.faceName ? resolvePdfCatalogFace(span.faceName) : undefined;
          if (face) {
            if (face.weight >= 600 && !face.italic) {
              boldFamilyCounts.set(face.font, (boldFamilyCounts.get(face.font) ?? 0) + n);
            } else if (face.weight <= 500 && !face.italic) {
              regFamilyCounts.set(face.font, (regFamilyCounts.get(face.font) ?? 0) + n);
            }
          }
          if (span.color && hexRe.test(span.color)) {
            const c = span.color.toLowerCase();
            baseColorCounts.set(c, (baseColorCounts.get(c) ?? 0) + n);
          }
        }
      }
      if (i > 0 && g.measuredSizePt !== undefined) {
        const prev = page.rows[i - 1];
        if (prev.measuredSizePt === g.measuredSizePt && g.measuredSizePt <= 14) {
          const d = g.bbox[3] - prev.bbox[3];
          if (d >= g.measuredSizePt * 0.95 && d <= g.measuredSizePt * 1.5) bodyPitches.push(d);
        }
      }
    }
  }

  const pickTop = <T>(m: Map<T, number>): T | undefined => {
    let best: T | undefined, bestN = 0;
    for (const [k, n] of m) if (n > bestN) { best = k; bestN = n; }
    return best;
  };
  const bodySizePt = pickTop(bodySizeCounts);
  const bodyFont = pickTop(regFamilyCounts);
  const boldFont = pickTop(boldFamilyCounts);
  // Only set emphasisFont when a distinct catalog family is used consistently for bold runs.
  const emphasisFont = bodyFont && boldFont && boldFont !== bodyFont ? boldFont : undefined;
  const bodyColor = pickTop(baseColorCounts);

  // Measure body wrapped line-height ratio (e.g. 13.55 / 10.91 = 1.24).
  let bodyLineHeight: number | undefined;
  if (bodySizePt && bodyPitches.length >= 2) {
    bodyPitches.sort((a, b) => a - b);
    const pitch = bodyPitches[Math.floor(bodyPitches.length * 0.35)];
    bodyLineHeight = clamp(round2(pitch / bodySizePt), 1.05, 1.8);
  }

  // Verify borderless links across the entire document.
  const totalAnnotations = source.pages.reduce((n, p) => {
    const linksOnPage = source.evidence.rows
      .filter(r => r.page === p.page)
      .flatMap(r => r.runs)
      .filter(run => !!run.link).length;
    return n + linksOnPage;
  }, 0);
  const verifiedBorderlessCount = source.visualEvidence?.pages.reduce(
    (n, p) => n + (p.verifiedBorderlessLinks?.length ?? 0), 0,
  ) ?? 0;
  const borderlessLinks = totalAnnotations > 0 && verifiedBorderlessCount >= totalAnnotations;

  // Verify uniform link accent color across all exact source links.
  let linkColor: string | undefined;
  if (totalAnnotations > 0 && source.visualEvidence) {
    const linkColors = new Set<string>();
    let allCovered = true;
    for (const row of source.evidence.rows) {
      if (!row.runs.some(r => r.link)) continue;
      const colors = exactSourceTextColors(source, row.sourceId);
      if (!colors) { allCovered = false; break; }
      const full = rowText(row);
      let cursor = 0;
      for (const run of row.runs) {
        const end = cursor + run.text.length;
        if (run.link) {
          const c = exactSpanColor(full, colors, cursor, end);
          if (!c) { allCovered = false; break; }
          linkColors.add(c);
        }
        cursor = end;
      }
      if (!allCovered) break;
    }
    if (allCovered && linkColors.size === 1) linkColor = [...linkColors][0];
  }

  // Verify consistent date typography across attached dates.
  let dateTypography: DateTypography | undefined;
  if (datePairs.length > 0 && source.visualEvidence) {
    const faces = new Set<string>(), sizes = new Set<number>(), colors = new Set<string>();
    let ok = true;
    for (const pair of datePairs) {
      const obs = source.visualEvidence.rows[pair.dateSourceId];
      const geom = source.pages.find(p => p.page === pair.page)?.rows.find(r => r.sourceId === pair.dateSourceId);
      if (!obs?.length || geom?.measuredSizePt === undefined) { ok = false; break; }
      const face = obs[0].faceName ? resolvePdfCatalogFace(obs[0].faceName) : undefined;
      if (!face) { ok = false; break; }
      faces.add(JSON.stringify(face));
      sizes.add(round2(geom.measuredSizePt));
      const c = obs.every(s => !s.text.trim() || (s.color && s.color === obs[0].color)) ? obs[0].color : undefined;
      if (c && hexRe.test(c)) colors.add(c.toLowerCase());
    }
    if (ok && faces.size === 1 && sizes.size === 1) {
      const face = JSON.parse([...faces][0]) as Face;
      dateTypography = {
        font: face.font,
        size: [...sizes][0],
        italic: face.italic,
        ...(colors.size === 1 ? { color: [...colors][0] } : {}),
      };
    }
  }

  // Measure header size.
  const headerRef = staged.provenance.find(p => {
    const node = children.find(n => n.id === p.blockId);
    return node?.type === "header";
  });
  const headerGeom = headerRef ? source.pages.find(p => p.page === headerRef.page)?.rows.find(r => r.sourceId === headerRef.sourceId) : undefined;
  const headerSize = headerGeom?.measuredSizePt ? clamp(round2(headerGeom.measuredSizePt), nameSizePt.min, nameSizePt.max) : undefined;

  // Build design overrides cleanly (only verified evidence, never guesses!).
  const design: Partial<ResumeDesign> = {
    ...fallbackDesign,
    ...(paper ? { paper } : {}),
    ...(bodyFont ? { font: bodyFont } : {}),
    ...(bodySizePt ? { size: clamp(bodySizePt, 6, 60) } : {}),
    ...(headerSize ? { nameSize: headerSize } : {}),
    ...(linkColor ? { color: linkColor } : {}),
    ...(margins ? {
      marginLeft: clamp(margins.leftMm, edgeMarginMm.min, edgeMarginMm.max),
      marginRight: clamp(margins.rightMm, edgeMarginMm.min, edgeMarginMm.max),
      ...(margins.topMm !== undefined ? {
        marginTop: clamp(margins.topMm, edgeMarginMm.min, edgeMarginMm.max),
        marginBottom: clamp(margins.topMm, edgeMarginMm.min, edgeMarginMm.max),
      } : {}),
    } : {}),
    ...((emphasisFont || borderlessLinks || dateTypography) ? {
      typography: {
        ...fallbackDesign.typography,
        ...(emphasisFont ? { emphasisFont } : {}),
        ...(borderlessLinks ? { underlineLinks: false } : {}),
        ...(dateTypography ? { date: dateTypography } : {}),
      },
    } : {}),
  };

  // Compute compact gap from measured bullet-to-bullet vertical delta.
  const bulletGaps: number[] = [];
  if (bodySizePt && bodyLineHeight && !hasColumnRisk) {
    const bulletGeoms = source.evidence.rows
      .filter(r => /^\s*[•◦▪‣⁃–*]\s+/u.test(rowText(r)))
      .map(r => ({ r, g: source.pages.find(p => p.page === r.page)?.rows.find(x => x.sourceId === r.sourceId) }))
      .filter(x => !!x.g);
    for (let i = 1; i < bulletGeoms.length; i++) {
      const prev = bulletGeoms[i - 1], cur = bulletGeoms[i];
      if (prev.r.page !== cur.r.page) continue;
      // Find last line of previous bullet before current bullet.
      const pageRows = source.pages.find(p => p.page === cur.r.page)!.rows;
      const curIdx = pageRows.findIndex(x => x.sourceId === cur.r.sourceId);
      if (curIdx > 0) {
        const lastPrev = pageRows[curIdx - 1];
        const gap = cur.g!.bbox[3] - lastPrev.bbox[3] - bodySizePt * bodyLineHeight;
        if (gap >= 0 && gap <= 18) bulletGaps.push(gap);
      }
    }
  }
  if (bulletGaps.length) {
    bulletGaps.sort((a, b) => a - b);
    design.gap = clamp(round2(bulletGaps[Math.floor(bulletGaps.length / 2)]), 0, 24);
  }

  // Index provenance by blockId + detail proofs + section dividers.
  const provByBlock = new Map(staged.provenance.map(p => [p.blockId, p]));
  const detailByLabelId = new Map(detailProofs.map(d => [d.labelSourceId, d]));
  let dividerCount = 0;

  const findDividerAfter = (pageNum: number | undefined, bbox: readonly number[] | undefined, widthPt: number) => {
    if (!pageNum || !bbox) return undefined;
    const visPage = source.visualEvidence?.pages.find(p => p.page === pageNum);
    if (!visPage) return undefined;
    const rule = visPage.elements.find(e =>
      e.kind === "rule" &&
      e.color && hexRe.test(e.color) &&
      e.strokeWidthPt && e.strokeWidthPt >= 0.25 && e.strokeWidthPt <= 3 &&
      Math.abs(e.bbox[1] - e.bbox[3]) <= 0.5 &&
      e.bbox[2] - e.bbox[0] >= widthPt * 0.5 &&
      e.bbox[1] >= bbox[3] - 1 &&
      e.bbox[1] <= bbox[3] + 14,
    );
    if (!rule) return undefined;
    return {
      color: rule.color!.toLowerCase(),
      widthPt: clamp(round2(rule.strokeWidthPt!), 0.25, 3),
      gapPt: clamp(round2(Math.max(0, rule.bbox[1] - bbox[3] - 2)), 0, 24),
    };
  };

  // Detect source section page breaks (top-level section starting near top of page 2+).
  const pageBreakBlocks = new Set<string>();
  if (source.pages.length >= 2 && !hasColumnRisk) {
    for (const root of children) {
      if (root.type !== "section") continue;
      const ref = provByBlock.get(root.id);
      if (!ref?.page || ref.page <= 1) continue;
      const page = source.pages.find(p => p.page === ref.page);
      const prevPage = source.pages.find(p => p.page === ref.page! - 1);
      if (!page || !prevPage || !prevPage.rows.length) continue;
      const isFirstOnPage = page.rows[0]?.sourceId === ref.sourceId;
      const prevMaxY = Math.max(...prevPage.rows.map(r => r.bbox[3]));
      const bottomMarginPt = margins?.topPt ?? 36;
      const remainingPt = prevPage.heightPt - bottomMarginPt - prevMaxY;
      if (isFirstOnPage && remainingPt >= 120 && prevMaxY >= prevPage.heightPt * 0.15) {
        pageBreakBlocks.add(root.id);
      }
    }
  }

  // Apply exact per-node & per-run typography, colors, emphasis, dividers, details, and list indents.
  const applyVisuals = (nodes: readonly ResumeNode[], isRoot = false): ResumeNode[] => nodes.map(node => {
    const ref = provByBlock.get(node.id);
    const page = ref?.page ? source.pages.find(p => p.page === ref.page) : undefined;
    const geom = page && ref ? page.rows.find(r => r.sourceId === ref.sourceId) : undefined;
    const segments = ref ? segmentMap.get(ref.sourceId) : undefined;

    let next: ResumeNode = { ...node };
    const nextTypo: Typography = { ...node.typography };

    // Copy explicit font/size/weight/italic/color only when embedded visual evidence exists.
    if (segments && node.text.trim() && source.visualEvidence) {
      const charStyles = composeCharStyles(source, segments, node.text.length);
      const definedStyles = charStyles.filter((s): s is SpanStyle => !!s);
      if (definedStyles.length > 0) {
        const faceCounts = new Map<string, number>();
        const colorCounts = new Map<string, number>();
        const nonLinkColorCounts = new Map<string, number>();
        for (const st of definedStyles) {
          if (st.face) faceCounts.set(JSON.stringify(st.face), (faceCounts.get(JSON.stringify(st.face)) ?? 0) + 1);
          if (st.color) colorCounts.set(st.color, (colorCounts.get(st.color) ?? 0) + 1);
        }
        if (node.richText) {
          let runCursor = 0;
          for (const run of node.richText) {
            if (!run.href) {
              for (let i = runCursor; i < runCursor + run.text.length; i++) {
                const c = charStyles[i]?.color;
                if (c && /\S/u.test(node.text[i])) nonLinkColorCounts.set(c, (nonLinkColorCounts.get(c) ?? 0) + 1);
              }
            }
            runCursor += run.text.length;
          }
        }
        const topFaceJson = pickTop(faceCounts);
        const topFace = topFaceJson ? (JSON.parse(topFaceJson) as Face) : undefined;
        const uniformFace = faceCounts.size === 1 ? topFace : undefined;
        const topColor = pickTop(nonLinkColorCounts) ?? pickTop(colorCounts);

        // Determine base face for this node (avoid letting bold headings inherit onto children).
        const isContainer = node.type === "section" || node.type === "header";
        if (uniformFace && exactPdfFaceCoversText(uniformFace, node.text)) {
          if (!isContainer || !node.children?.length || node.type === "section") {
            if (uniformFace.font !== bodyFont || node.type === "section" || node.type === "header" || node.type === "experience" || node.type === "role") {
              nextTypo.font = uniformFace.font;
            }
            nextTypo.weight = uniformFace.weight;
            if (uniformFace.italic) nextTypo.italic = true;
            else nextTypo.italic = false;
          }
        } else if (topFace && !node.children?.length) {
          // Mixed-font leaf (e.g. body Noto Sans + bold Space Grotesk, or key-value row).
          const regularStyle = [...faceCounts.entries()]
            .map(([j, c]) => ({ face: JSON.parse(j) as Face, c }))
            .filter(x => x.face.weight <= 500 && !x.face.italic)
            .sort((a, b) => b.c - a.c)[0]?.face;
          const nodeBase = regularStyle ?? topFace;
          nextTypo.font = nodeBase.font;
          nextTypo.weight = nodeBase.weight;
          nextTypo.italic = nodeBase.italic;
        }

        if (colorCounts.size === 1 && topColor && topColor !== linkColor) {
          if (!isContainer || !node.children?.length || node.type === "section") {
            nextTypo.color = topColor;
          }
        } else if (topColor && !isContainer && !node.children?.length) {
          nextTypo.color = topColor;
        } else if (nonLinkColorCounts.size >= 1 && topColor && !isContainer) {
          nextTypo.color = topColor;
        }

        if (node.richText && node.richText.length > 0 && (node.type === "paragraph" || node.type === "bullet" || node.type === "contact" || node.type === "experience" || node.type === "role" || node.type === "subtitle")) {
          const baseFace: Face | undefined = nextTypo.font || bodyFont
            ? { font: nextTypo.font ?? bodyFont!, weight: nextTypo.weight ?? 400, italic: nextTypo.italic ?? false }
            : undefined;
          const painted = paintRunsWithStyles(
            node.richText,
            charStyles,
            node.text,
            baseFace,
            nextTypo.color ?? bodyColor,
            emphasisFont,
            linkColor,
          );
          next.richText = painted.richText;
        }
      }
    }

    // Apply measured size where distinct from document default body size (or on scaled row types like contact/experience/role/subtitle).
    if (geom?.measuredSizePt !== undefined && node.type !== "list") {
      const sz = round2(geom.measuredSizePt);
      if ((node.type !== "paragraph" && node.type !== "bullet") || !bodySizePt || Math.abs(sz - bodySizePt) > 0.15) {
        nextTypo.size = clamp(sz, 6, 60);
      }
    }

    // Apply consistent lineHeight on prose, bullets, and body-sized structured rows.
    if (bodyLineHeight && (
      node.type === "paragraph" ||
      node.type === "bullet" ||
      ((node.type === "contact" || node.type === "experience" || node.type === "role" || node.type === "subtitle") &&
        (!bodySizePt || Math.abs((nextTypo.size ?? bodySizePt) - bodySizePt) <= 1.2))
    )) {
      nextTypo.lineHeight = bodyLineHeight;
    }

    // Detect justified multi-line paragraphs/bullets when every non-final line ends flush at contentRight.
    if (
      (node.type === "paragraph" || node.type === "bullet") &&
      !hasColumnRisk &&
      margins &&
      page &&
      segments &&
      segments.length >= 2 &&
      !nextTypo.align &&
      !next.trailingDetail
    ) {
      const contentRight = page.widthPt - margins.rightPt;
      const bodySpan = page.widthPt - margins.leftPt - margins.rightPt;
      const nonFinal = segments.slice(0, -1);
      const allFlush = nonFinal.every(seg => {
        const segGeom = page.rows.find(r => r.sourceId === seg.sourceId);
        return Boolean(
          segGeom &&
          Math.abs(segGeom.bbox[2] - contentRight) <= 2.5 &&
          segGeom.bbox[2] - segGeom.bbox[0] >= bodySpan * 0.7,
        );
      });
      if (allFlush) nextTypo.align = "justify";
    }

    // Attach horizontal divider rule under headings cleanly.
    if ((node.type === "section" || node.type === "header" || node.type === "subtitle") && page && geom && !node.dates && !node.trailingDetail) {
      const divider = findDividerAfter(ref?.page, geom.bbox, page.widthPt);
      if (divider) {
        next.dividerAfter = divider;
        dividerCount++;
      }
    }

    // Apply independent typography on trailing details (single or repeated).
    if (next.trailingDetail && ref) {
      const detail = detailByLabelId.get(ref.sourceId);
      if (detail) {
        const dTypo = {
          ...(detail.detailFace ? { font: detail.detailFace.font, weight: detail.detailFace.weight, italic: detail.detailFace.italic } : {}),
          ...(detail.sizePt !== undefined ? { size: clamp(round2(detail.sizePt), 6, 60) } : {}),
          ...(detail.detailColor ? { color: detail.detailColor } : {}),
        };
        if (Object.keys(dTypo).length > 0) {
          next.trailingDetail = { ...next.trailingDetail, typography: dTypo };
        }
      }
    }

    if (isRoot && pageBreakBlocks.has(node.id)) {
      next.pageBreakBefore = true;
    }

    if (node.type === "list" && node.children?.length && margins) {
      const firstBulletRef = provByBlock.get(node.children[0].id);
      const firstBulletGeom = firstBulletRef?.page
        ? source.pages.find(p => p.page === firstBulletRef.page)?.rows.find(r => r.sourceId === firstBulletRef.sourceId)
        : undefined;
      if (firstBulletGeom) {
        const markerInset = clamp(round2(Math.max(0, firstBulletGeom.bbox[0] - margins.leftPt)), 0, 30);
        next.listStyle = { ...next.listStyle, markerInset, gap: design.gap ?? 4 };
      }
    }

    if (Object.keys(nextTypo).length > 0) next.typography = nextTypo;
    if (node.children) next.children = applyVisuals(node.children, false);
    return next;
  });

  // Protect children of `section` from inheriting section's bold/large heading typography.
  const normalizeSectionChildren = (nodes: readonly ResumeNode[]): ResumeNode[] => nodes.map(node => {
    if (node.type !== "section" || !node.children?.length) return node;
    const ensureChildBase = (items: readonly ResumeNode[]): ResumeNode[] => items.map(c => {
      if (c.type === "list") return { ...c, children: c.children ? ensureChildBase(c.children) : undefined };
      const cTypo: Typography = { ...c.typography };
      if (!cTypo.font && bodyFont) cTypo.font = bodyFont;
      if (!cTypo.size && bodySizePt) cTypo.size = clamp(bodySizePt, 6, 60);
      if (cTypo.weight === undefined) cTypo.weight = (c.type === "experience" || c.type === "role" || c.type === "subtitle") ? 700 : 400;
      if (!cTypo.color && bodyColor) cTypo.color = bodyColor;
      return {
        ...c,
        typography: cTypo,
        ...(c.children ? { children: ensureChildBase(c.children) } : {}),
      };
    });
    return { ...node, children: ensureChildBase(node.children) };
  });

  if (source.visualEvidence) {
    children = applyVisuals(children, true);
    children = normalizeSectionChildren(children);
    if (!hasColumnRisk) {
      const visibleNodes: ResumeNode[] = [];
      const flattenVisible = (nodes: ResumeNode[]) => {
        for (const node of nodes) {
          if (node.text.trim().length > 0) visibleNodes.push(node);
          if (node.children) flattenVisible(node.children);
        }
      };
      flattenVisible(children);
      for (let i = 1; i < visibleNodes.length; i++) {
        const prev = visibleNodes[i - 1];
        const curr = visibleNodes[i];
        if (pageBreakBlocks.has(curr.id)) continue;
        const prevRef = provByBlock.get(prev.id);
        const currRef = provByBlock.get(curr.id);
        if (!prevRef?.page || !currRef?.page || prevRef.page !== currRef.page) continue;
        const page = source.pages.find(p => p.page === prevRef.page);
        if (!page) continue;
        const prevLastSourceId = segmentMap.get(prevRef.sourceId)?.at(-1)?.sourceId ?? prevRef.sourceId;
        const currFirstSourceId = segmentMap.get(currRef.sourceId)?.[0]?.sourceId ?? currRef.sourceId;
        const prevGeom = page.rows.find(r => r.sourceId === prevLastSourceId);
        const currGeom = page.rows.find(r => r.sourceId === currFirstSourceId);
        if (!prevGeom || !currGeom) continue;
        const prevSize = prev.typography?.size ?? (prev.type === "header" ? design.nameSize : undefined) ?? bodySizePt ?? 11;
        const currSize = curr.typography?.size ?? bodySizePt ?? 11;
        const prevLH = prev.typography?.lineHeight ?? resumeRowLeading(prev.type);
        const currLH = curr.typography?.lineHeight ?? resumeRowLeading(curr.type);
        const naturalPitch = 0.25 * (prevSize * prevLH) + 0.75 * (currSize * currLH);
        const dividerExtra = prev.dividerAfter ? prev.dividerAfter.gapPt + prev.dividerAfter.widthPt : 0;
        const rawGap = (currGeom.bbox[3] - prevGeom.bbox[3]) - naturalPitch - dividerExtra;
        if (Number.isFinite(rawGap)) {
          curr.typography = { ...curr.typography, spaceBefore: clamp(round2(Math.max(0, rawGap)), 0, 32) };
        }
      }
    }
  }

  // Compute summary metrics.
  const countType = (items: readonly ResumeNode[], t: ResumeNode["type"]): number =>
    items.reduce((n, item) => n + (item.type === t ? 1 : 0) + (item.children ? countType(item.children, t) : 0), 0);

  const resolvedWarnings = staged.warnings.filter(w => {
    if (w.code !== "observed_font_not_in_catalog") return true;
    const prov = provByBlock.get(w.blockId);
    return !(prov?.observedFont && resolvePdfCatalogFace(prov.observedFont));
  });

  return {
    reviewEvidence: review,
    children,
    provenance: staged.provenance,
    warnings: resolvedWarnings,
    design,
    datePairs,
    detailProofs,
    continuations,
    keyValuePairs,
    keyValueSplits,
    summary: {
      applied: !hasColumnRisk,
      paper,
      bodyFont,
      emphasisFont,
      bodySizePt,
      sections: countType(children, "section"),
      employers: countType(children, "experience"),
      roles: countType(children, "role"),
      bullets: countType(children, "bullet"),
      continuations: continuations.length,
      dates: datePairs.length,
      details: detailProofs.length,
      keyValues: keyValuePairs.length + keyValueSplits.length,
      dividers: dividerCount,
      borderlessLinks,
      linkColor,
    },
  };
}
