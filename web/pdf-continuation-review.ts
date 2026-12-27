import { IMPORT_LIMITS } from "../packages/domain/import-limits.ts";
import type { ImportEvidence } from "../server/import-evidence.ts";
import {classifyPdfSourceRegions} from "./pdf-region-review.ts";
import type { PdfEvidence } from "./pdf-import-evidence.ts";

type Row = ImportEvidence["rows"][number];
export type ContinuationPair = { firstSourceId: string; nextSourceId: string; page: number; additionalSourceIds?:string[] };
export const continuationSourceIds=(pair:ContinuationPair)=>[pair.firstSourceId,pair.nextSourceId,...(pair.additionalSourceIds??[])];
const MAX_LINES=4;
const text = (row: Row) => row.runs.map(run => run.text).join("");
const bullet = /^\s*[•◦▪‣⁃–*]\s+/u;
const equalRuns = (a: Row, b: Row) => a.runs.length === b.runs.length &&
  a.runs.every((run, i) => {
    const other = b.runs[i];
    return run.text === other.text && run.link?.href === other.link?.href &&
      run.link?.evidence === other.link?.evidence && run.color===other.color && run.sizePt===other.sizePt &&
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

function literalHyphen(first:Row,next:Row){
 const a=first.runs.at(-1),b=next.runs[0];
 return !!a&&!!b&&/\p{L}-$/u.test(a.text)&&/^\p{Ll}/u.test(b.text)&&a.link?.href===b.link?.href&&a.link?.evidence===b.link?.evidence;
}
// The independently observed source line boundary is ordinary layout
// whitespace. A literal terminal hyphen is preserved, never dehyphenated
// or joined across that boundary by guessing the author's compound word.
export const continuationSeparator=(first:Row,next:Row)=>!/\s$/u.test(text(first))&&!/^\s/u.test(text(next))?" ":"";
function merged(first: Row, next: Row): Row {
  const runs = [...first.runs];
  if(continuationSeparator(first,next))runs.push({text:" "});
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
  const regions=classifyPdfSourceRegions(source);
  const occupied = new Set<string>();
  // Additional chain lines and literal hyphen joins require complete
  // independent embedded-face/size correspondence, not the coarse PDF.js
  // row font guess. Original marker and intervening whitespace remain exact.
  function exactFace(row:Row,size:number):string|undefined{
    const raw=originals.get(row.sourceId)?.row,spans=source.visualEvidence?.rows[row.sourceId];
    if(!raw||!spans?.length)return;
    const face=spans[0].faceName,body=text(raw);
    if(!face||spans.some(s=>s.faceName!==face||s.sizePt!==size))return;
    let i=0;
    for(const s of spans){
      if(!Number.isInteger(s.start)||!Number.isInteger(s.end)||s.start<i||s.end<=s.start||s.end>body.length||body.slice(i,s.start).trim()||body.slice(s.start,s.end)!==s.text)return;
      i=s.end;
    }
    return body.slice(i).trim()?undefined:face;
  }
  const notTerminal=(a:Row,b:Row,verified=false)=>!/[.!?:\p{Pd}\u00ad/]$/u.test(text(a).trim())||
    verified&&literalHyphen(a,b);
  const pairs: ContinuationPair[] = [];
  for (const [index, first] of review.rows.entries()) {
    const next = review.rows[index + 1];
    if (!next || occupied.has(first.sourceId) || occupied.has(next.sourceId)) continue;
    const a = originals.get(first.sourceId), b = originals.get(next.sourceId);
    if (!a || !b || b.i !== a.i + 1 || !exact(first, a.row) || next.kind!=="paragraph" || !exact(next, b.row) ||
      first.page === undefined || first.page !== next.page) continue;
    const firstText = text(first).trim(), nextText = text(next).trim();
    if (!firstText || !nextText || bullet.test(nextText) ||
      !notTerminal(first,next,literalHyphen(first,next)) || /;$/u.test(firstText)&&first.kind!=="bullet" || !/^\p{Ll}/u.test(nextText) ||
      /^(?:19|20)\d{2}/u.test(nextText)) continue;
    const page = source.pages.find(p => p.page === first.page);
    if (!page || page.rotation || source.warnings.some(w => w.page === page.page && w.code === "rotated_text_order_unverified")) continue;
    const g = page.rows.find(row => row.sourceId === first.sourceId);
    const h = page.rows.find(row => row.sourceId === next.sourceId);
    const size = g?.measuredSizePt;
    if (!g || !h || size === undefined || !Number.isFinite(size) || h.measuredSizePt !== size ||
      size < 6 || size > 24 || (first.observedFont !== next.observedFont)) continue;
    const face=exactFace(first,size),nextFace=exactFace(next,size),verified=!!face&&face===nextFace;
    if(literalHyphen(first,next)&&!verified)continue;
    const region=regions?.find(r=>r.page===first.page);
    const groups=region?.mode==="columns"?[region.lead,region.left,region.right]:region?.mode==="single"?[region.main]:undefined;
    const members=groups?.find(ids=>ids.includes(first.sourceId));
    if(groups&&(!members||!members.includes(next.sourceId)))continue;
    const column=region?.mode==="columns"&&members!==region.lead;
    if(!region&&source.warnings.some(w=>w.page===page.page&&w.code==="multi_column_reading_order_requires_review"))continue;
    const groupRows=members?page.rows.filter(row=>members.includes(row.sourceId)):page.rows;
    // Date cells in a proven single region still count as baseline conflicts.
    const regionLeft=column?Math.min(...groupRows.map(row=>row.bbox[0])):0;
    const regionRight=column?Math.max(...groupRows.map(row=>row.bbox[2])):page.widthPt;
    const regionWidth=regionRight-regionLeft;
    const [left, top, right, baseline] = g.bbox;
    const [nextLeft, nextTop, nextRight, nextBaseline] = h.bbox;
    if (![left, top, right, baseline, nextLeft, nextTop, nextRight, nextBaseline].every(Number.isFinite) ||
      left < 0 || nextLeft < 0 || top < 0 || nextTop < 0 || right > page.widthPt + .75 || nextRight > page.widthPt + .75 ||
      right - left < regionWidth * .58 || right < regionLeft+regionWidth * .75 ||
      nextRight <= nextLeft || nextRight > right + size * 1.5 ||
      nextBaseline - baseline < size * .95 || nextBaseline - baseline > size * 1.35 ||
      nextBaseline > page.heightPt || baseline <= top || nextBaseline <= nextTop ||
      groupRows.some(row => row !== g && row !== h && (Math.abs(row.bbox[3] - baseline) <= .75 ||
        Math.abs(row.bbox[3] - nextBaseline) <= .75))) continue;
    const indent = nextLeft - left;
    if ((first.kind==="bullet"||bullet.test(firstText)) ? indent < size * .3 || indent > size * 1.5 : Math.abs(indent) > .75) continue;
    if(column){
      // A source region is only eligible for a local wrap if at least one
      // other adjacent same-font same-size line pair corroborates this pitch.
      // Physical source bounds are used, never a column-wide guessed width.
      const pitch=nextBaseline-baseline;
      const corroborated=groupRows.some((row,i)=>{
        const other=groupRows[i+1];if(!other||row===g||row===h||other===g||other===h||row.measuredSizePt!==size||other.measuredSizePt!==size)return false;
        const a=originals.get(row.sourceId)?.row,b=originals.get(other.sourceId)?.row;
        return !!a&&!!b&&a.observedFont===first.observedFont&&b.observedFont===first.observedFont&&Math.abs(other.bbox[3]-row.bbox[3]-pitch)<=.25&&Math.abs(other.bbox[0]-row.bbox[0])<=size*1.5;
      });
      if(!corroborated)continue;
    }
    let combined:Row;try { combined=merged(first,next); } catch { continue; }
    const chain=[first,next],pitch=nextBaseline-baseline;
    if(verified)for(let j=index+2;j<review.rows.length&&chain.length<MAX_LINES+1;j++){
      const prior=chain.at(-1)!,candidate=review.rows[j],raw=originals.get(candidate.sourceId),priorRaw=originals.get(prior.sourceId);
      if(!raw||!priorRaw||raw.i!==priorRaw.i+1||candidate.page!==first.page||candidate.kind!=="paragraph"||
         occupied.has(candidate.sourceId)||!exact(candidate,raw.row)||!notTerminal(prior,candidate,true)||/;$/u.test(text(prior).trim())||
         !/^\p{Ll}/u.test(text(candidate).trim())||bullet.test(text(candidate).trim())||exactFace(candidate,size)!==face||
         (members&&!members.includes(candidate.sourceId)))break;
      const a=groupRows.find(r=>r.sourceId===prior.sourceId),z=groupRows.find(r=>r.sourceId===candidate.sourceId);if(!a||!z||a.measuredSizePt!==size||z.measuredSizePt!==size)break;
      const [al,at,ar,ab]=a.bbox,[zl,zt,zr,zb]=z.bbox;
      if(![al,at,ar,ab,zl,zt,zr,zb].every(Number.isFinite)||al<0||zl<0||at<0||zt<0||ab<=at||zb<=zt||zb>page.heightPt||
        ar>page.widthPt+.75||zr>page.widthPt+.75||ar-al<regionWidth*.58||ar<regionLeft+regionWidth*.75||
        zr<=zl||zr>ar+size*1.5||Math.abs(zl-nextLeft)>.75||Math.abs(zl-al)>.75||Math.abs(zb-ab-pitch)>.25||
        groupRows.some(row=>row!==a&&row!==z&&(Math.abs(row.bbox[3]-ab)<=.75||Math.abs(row.bbox[3]-zb)<=.75)))break;
      try{combined=merged(combined,candidate);}catch{break;}
      chain.push(candidate);
    }
    // Never silently truncate a longer proven source paragraph.
    if(chain.length>MAX_LINES){for(const row of chain)occupied.add(row.sourceId);continue;}
    const additionalSourceIds=chain.slice(2).map(r=>r.sourceId);
    pairs.push({firstSourceId:first.sourceId,nextSourceId:next.sourceId,page:page.page,...(additionalSourceIds.length?{additionalSourceIds}:{})});
    for(const row of chain)occupied.add(row.sourceId);
  }
  return pairs;
}
function samePair(a: ContinuationPair, b: ContinuationPair) {
  return a.page===b.page&&JSON.stringify(continuationSourceIds(a))===JSON.stringify(continuationSourceIds(b));
}
export function attachPdfContinuation(source: PdfEvidence, review: ImportEvidence, pair: ContinuationPair): ImportEvidence {
  if (!proposePdfContinuations(source, review).some(p => samePair(p, pair)))
    throw Error("Review an unchanged adjacent PDF continuation before joining it.");
  const ids=continuationSourceIds(pair),rows=ids.map(id=>review.rows.find(r=>r.sourceId===id)!);
  const mergedRow=rows.slice(1).reduce(merged,rows[0]);
  return {...review,rows:review.rows.flatMap(row=>row===rows[0]?[mergedRow]:ids.includes(row.sourceId)?[]:[row])};
}
export function detachPdfContinuation(source: PdfEvidence, review: ImportEvidence, pair: ContinuationPair): ImportEvidence {
  const ids=continuationSourceIds(pair),firstIndex=source.evidence.rows.findIndex(row=>row.sourceId===pair.firstSourceId);
  const originals=source.evidence.rows.slice(firstIndex,firstIndex+ids.length);
  const first=originals[0],current=review.rows.find(row=>row.sourceId===pair.firstSourceId);
  const restoredFirst=current?.kind==="bullet"&&first?groupedPdfBullet(first):first;
  if(firstIndex<0||ids.length<2||ids.length>MAX_LINES||new Set(ids).size!==ids.length||
    originals.length!==ids.length||originals.some((r,i)=>r.sourceId!==ids[i]||r.page!==pair.page)||
    !current||!restoredFirst||current.kind!==restoredFirst.kind||current.page!==first.page||current.date||
    current.observedFont!==first.observedFont||!equalRuns(current,originals.slice(1).reduce(merged,restoredFirst))||
    review.rows.some(row=>ids.slice(1).includes(row.sourceId)))
    throw Error("The joined rows no longer match the reviewed source.");
  return {...review,rows:review.rows.flatMap(row=>row===current?[restoredFirst,...originals.slice(1)]:[row])};
}

const MAX_RICH_LINES = 12;

/**
 * Rich wrapped-line continuation detector for single-column PDF resumes.
 * Joins consecutive wrapped lines of paragraphs and bullets even when the
 * next line starts with an uppercase letter, digit, or symbol, or contains
 * inline bold/italic font switches, using measured content width, hanging
 * indent alignment, and consistent line pitch.
 */
export function proposeRichPdfContinuations(
  source: PdfEvidence,
  review: ImportEvidence,
  options: { contentRightByPage?: ReadonlyMap<number, number>; excludeSourceIds?: ReadonlySet<string> } = {},
): ContinuationPair[] {
  if (review.format !== "pdf") return [];
  const excluded = options.excludeSourceIds ?? new Set<string>();
  const originals = new Map(source.evidence.rows.map((row, i) => [row.sourceId, { row, i }]));
  const occupied = new Set<string>();
  const pairs: ContinuationPair[] = [];

  // Estimate body line pitch per page from tight consecutive same-size rows.
  const pagePitch = new Map<number, number>();
  const pageRight = new Map<number, number>();
  for (const page of source.pages) {
    if (page.rotation) continue;
    const steps: number[] = [];
    for (let i = 0; i < page.rows.length - 1; i++) {
      const a = page.rows[i], b = page.rows[i + 1];
      const sz = a.measuredSizePt;
      if (!sz || b.measuredSizePt !== sz || sz < 6 || sz > 16) continue;
      const d = b.bbox[3] - a.bbox[3];
      if (d >= sz * 0.95 && d <= sz * 1.65) steps.push(d);
    }
    if (steps.length) {
      steps.sort((a, b) => a - b);
      // Use the lower-quartile-to-median cluster (wrapped pitch is tighter than paragraph gaps).
      pagePitch.set(page.page, steps[Math.floor(steps.length * 0.35)]);
    }
    const maxR = Math.max(...page.rows.map(r => r.bbox[2]));
    pageRight.set(page.page, options.contentRightByPage?.get(page.page) ?? maxR);
  }

  const approxWordWidth = (value: string, sizePt: number) => {
    const word = value.trim().split(/\s+/u)[0] ?? "";
    return word.length * sizePt * 0.5;
  };

  for (let i = 0; i < review.rows.length - 1; i++) {
    const first = review.rows[i];
    if (occupied.has(first.sourceId) || excluded.has(first.sourceId)) continue;
    if (first.kind !== "paragraph" && first.kind !== "bullet") continue;
    if (first.date || first.detail || first.page === undefined) continue;
    const page = source.pages.find(p => p.page === first.page);
    if (!page || page.rotation || source.warnings.some(w => w.page === page.page && w.code === "rotated_text_order_unverified")) continue;
    if (source.warnings.some(w => w.page === page.page && w.code === "multi_column_reading_order_requires_review")) continue;

    const firstOrig = originals.get(first.sourceId);
    const firstGeom = page.rows.find(r => r.sourceId === first.sourceId);
    const size = firstGeom?.measuredSizePt;
    if (!firstOrig || !firstGeom || size === undefined || size < 6 || size > 18) continue;
    const contentRight = pageRight.get(page.page) ?? page.widthPt;
    const contentLeft = Math.min(...page.rows.filter(r => r.bbox[0] < page.widthPt * 0.3).map(r => r.bbox[0]));
    const contentWidth = Math.max(100, contentRight - contentLeft);
    const pitchLimit = Math.min(size * 1.65, (pagePitch.get(page.page) ?? size * 1.35) * 1.18);

    const chain: Row[] = [first];
    let prevRow = first, prevGeom = firstGeom, prevOrigIdx = firstOrig.i;
    let bodyLeft: number | undefined = first.kind === "bullet" ? undefined : firstGeom.bbox[0];

    for (let j = i + 1; j < review.rows.length && chain.length < MAX_RICH_LINES; j++) {
      const next = review.rows[j];
      if (occupied.has(next.sourceId) || excluded.has(next.sourceId)) break;
      if (next.kind !== "paragraph" || next.date || next.detail || next.page !== first.page) break;
      const nextOrig = originals.get(next.sourceId);
      const nextGeom = page.rows.find(r => r.sourceId === next.sourceId);
      if (!nextOrig || !nextGeom || nextOrig.i !== prevOrigIdx + 1) break;
      if (nextGeom.measuredSizePt !== size) break;

      const nextText = text(next).trim();
      if (!nextText || bullet.test(nextText) || /^(?:19|20)\d{2}\s*[-–—]/u.test(nextText)) break;
      // Reject lines sharing baseline with another cell.
      if (page.rows.some(r => r !== prevGeom && Math.abs(r.bbox[3] - prevGeom.bbox[3]) <= 1.25)) break;
      if (page.rows.some(r => r !== nextGeom && Math.abs(r.bbox[3] - nextGeom.bbox[3]) <= 1.25)) break;

      const baselineGap = nextGeom.bbox[3] - prevGeom.bbox[3];
      if (baselineGap < size * 0.9 || baselineGap > pitchLimit) break;

      // Validate horizontal alignment (hanging indent for bullets, same left for paragraphs).
      if (first.kind === "bullet") {
        if (bodyLeft === undefined) {
          const indent = nextGeom.bbox[0] - firstGeom.bbox[0];
          if (indent < size * 0.25 || indent > size * 2.0) break;
          bodyLeft = nextGeom.bbox[0];
        } else if (Math.abs(nextGeom.bbox[0] - bodyLeft) > 1.5) {
          break;
        }
      } else if (Math.abs(nextGeom.bbox[0] - bodyLeft!) > 1.5) {
        break;
      }

      // Line-fill or first-word wrap proof against measured content right edge.
      const prevFillOk = prevGeom.bbox[2] >= contentRight - Math.max(90, contentWidth * 0.22);
      const firstWordOverflow = prevGeom.bbox[2] + approxWordWidth(nextText, size) + size * 0.25 > contentRight - 4;
      if (!prevFillOk && !firstWordOverflow) break;

      // Ensure sentence-end without line fill doesn't accidentally join two paragraphs.
      const prevTrim = text(prevRow).trim();
      if (/[.!?]$/u.test(prevTrim) && !firstWordOverflow && prevGeom.bbox[2] < contentRight - 36) break;
      if (nextGeom.bbox[2] > contentRight + 4) break;

      chain.push(next);
      prevRow = next;
      prevGeom = nextGeom;
      prevOrigIdx = nextOrig.i;
    }

    if (chain.length >= 2) {
      const ids = chain.map(r => r.sourceId);
      pairs.push({
        firstSourceId: ids[0],
        nextSourceId: ids[1],
        page: first.page,
        ...(ids.length > 2 ? { additionalSourceIds: ids.slice(2) } : {}),
      });
      for (const id of ids) occupied.add(id);
    }
  }
  return pairs;
}

export function attachRichPdfContinuations(review: ImportEvidence, pairs: readonly ContinuationPair[]): ImportEvidence {
  if (!pairs.length) return review;
  const byFirst = new Map(pairs.map(p => [p.firstSourceId, p]));
  const drop = new Set(pairs.flatMap(p => continuationSourceIds(p).slice(1)));
  const rowMap = new Map(review.rows.map(r => [r.sourceId, r]));
  return {
    ...review,
    rows: review.rows.flatMap(row => {
      if (drop.has(row.sourceId)) return [];
      const pair = byFirst.get(row.sourceId);
      if (!pair) return [row];
      const rows = continuationSourceIds(pair).map(id => rowMap.get(id)).filter((r): r is Row => !!r);
      try {
        return [rows.slice(1).reduce(merged, rows[0])];
      } catch {
        return [row];
      }
    }),
  };
}
