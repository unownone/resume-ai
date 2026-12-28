import type {ImportEvidence} from "../server/import-evidence.ts";
import type {PdfEvidence} from "./pdf-import-evidence.ts";
import {proposePdfRoleDates} from "./pdf-role-date-review.ts";
type Kind=ImportEvidence["rows"][number]["kind"];
type Proposal={sourceId:string;page:number;kind:Kind;reason:string;marker?:string};
const text=(row:ImportEvidence["rows"][number])=>row.runs.map(r=>r.text).join("");
const exact=(a:ImportEvidence["rows"][number],b:ImportEvidence["rows"][number])=>a.kind===b.kind&&a.page===b.page&&a.date===undefined&&JSON.stringify(a.runs)===JSON.stringify(b.runs);
const experienceHeadingRe = /^(?:work |professional |relevant )?experience$/iu;
const contactCueRe = /(?:@|mailto:|tel:|\+\d{1,3}[\s.-]?\d|\bgithub\b|\blinkedin\b|\bportfolio\b|\s[·|•]\s)/iu;
const dateCellRe = /^(?:(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+)?(?:19|20)\d{2}(?:\s*(?:[-–—]|\bto\b)\s*(?:(?:(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+)?(?:19|20)\d{2}|Present|Current|Now))?$/iu;
const boldFaceRe = /(?:bold|semibold|demibold|extrabold|black|heavy)/iu;
const bulletStartRe = /^\s*([•◦▪‣⁃–*])\s+/u;

function hasRuleUnder(source: PdfEvidence, pageNum: number, bbox: readonly number[], widthPt: number): boolean {
  const pageVisual = source.visualEvidence?.pages.find(p => p.page === pageNum);
  if (!pageVisual) return false;
  return pageVisual.elements.some(e =>
    e.kind === "rule" &&
    Math.abs(e.bbox[1] - e.bbox[3]) <= 0.5 &&
    e.bbox[2] - e.bbox[0] >= widthPt * 0.5 &&
    e.bbox[1] >= bbox[3] - 1 &&
    e.bbox[1] <= bbox[3] + 14,
  );
}

function rowIsBold(source: PdfEvidence, row: ImportEvidence["rows"][number]): boolean {
  const obs = row.observedFont ?? "";
  if (boldFaceRe.test(obs)) return true;
  const spans = source.visualEvidence?.rows[row.sourceId];
  return !!spans?.length && spans.every(s => !s.text.trim() || boldFaceRe.test(s.faceName ?? ""));
}

function isHeaderSubtitle(
  source: PdfEvidence,
  page: PdfEvidence["pages"][number],
  geometry: PdfEvidence["pages"][number]["rows"][number],
  current: ImportEvidence["rows"][number],
  nextRow: ImportEvidence["rows"][number] | undefined,
  value: string,
): boolean {
  if (experienceHeadingRe.test(value)) return false;
  if (hasRuleUnder(source, page.page, geometry.bbox, page.widthPt)) return false;
  const hasFontEvidence = Boolean(current.observedFont || source.visualEvidence?.rows[current.sourceId]?.length);
  const nonBold = hasFontEvidence && !rowIsBold(source, current);
  const nextIsContact = Boolean(nextRow && (nextRow.runs.some(r => r.link) || contactCueRe.test(text(nextRow).trim())));
  return nonBold || nextIsContact;
}

/** Simple visible clues only; preserve original reading order until a user reviews proposed roles. */
export function proposePdfGroups(source:PdfEvidence,review:ImportEvidence):Proposal[]{
 if(review.format!=="pdf")return [];
 const out:Proposal[]=[];
 const originals=new Map(source.evidence.rows.map(r=>[r.sourceId,r])),currentRows=new Map(review.rows.map(r=>[r.sourceId,r]));
 // Preserve preexisting first-match semantics if an invalid duplicate ID
 // arrives outside normal validated import evidence.
 if(originals.size!==source.evidence.rows.length||currentRows.size!==review.rows.length)return [];
 for(const page of source.pages){
   if(page.rotation||source.warnings.some(w=>w.page===page.page&&w.code==="rotated_text_order_unverified"))continue;
   const crowded=source.warnings.some(w=>w.page===page.page&&w.code==="multi_column_reading_order_requires_review");
   const sizes=page.rows.map(r=>r.measuredSizePt).filter((s):s is number=>s!==undefined&&s>=6&&s<=60).sort((a,b)=>a-b);
   const median=sizes[Math.floor(sizes.length/2)];
   const firstRow=page.rows[0];
   const hasPage1Header=page.page===1&&!crowded&&sizes.length>=3&&!!median&&
     firstRow?.measuredSizePt!==undefined&&firstRow.bbox[1]<page.heightPt*.20&&firstRow.measuredSizePt>=median*1.5;
   for(const geometry of page.rows){
     const original=originals.get(geometry.sourceId);
     const current=currentRows.get(geometry.sourceId);
     if(!original||!current||!exact(current,original)||current.kind!=="paragraph")continue;
     const value=text(current).trim();
     // A literal standard marker may be replaced by the editable list marker, never silently removed.
     const prefix=/^\s*•\s+/u.exec(current.runs[0]?.text??"")?.[0];
     if(prefix&&current.runs[0]&&!current.runs[0].link&&current.runs[0].text.length>prefix.length){
       out.push({sourceId:current.sourceId,page:page.page,kind:"bullet",reason:"Explicit standard bullet marker in source text; use editable marker instead.",marker:prefix});continue;
     }
     if(crowded||sizes.length<3||geometry.measuredSizePt===undefined||!median||value.length>90)continue;
     if(page.page===1&&page.rows[0]===geometry&&geometry.bbox[1]<page.heightPt*.20&&geometry.measuredSizePt>=median*1.5){
       out.push({sourceId:current.sourceId,page:page.page,kind:"header",reason:"First top-area row with substantially larger measured type."});continue;
     }
     if(geometry.measuredSizePt>=median*1.15&&value.length<=60&&!/[.!?;:]$/u.test(value)&&geometry.bbox[0]<page.widthPt*.35){
       if(page.page===1&&geometry===page.rows[1]&&hasPage1Header){
         const thirdRow=page.rows[2]?currentRows.get(page.rows[2].sourceId):undefined;
         if(isHeaderSubtitle(source,page,geometry,current,thirdRow,value))continue;
       }
       const kind=experienceHeadingRe.test(value)?"experience-heading":"heading";
       out.push({sourceId:current.sourceId,page:page.page,kind,reason:"Short left-aligned label with larger measured type."});
     }
   }
 }
 // A date pair must meet the same independent exact adjacent geometry contract.
 for(const [index,row] of review.rows.entries()){
   if(row.kind!=="paragraph"||!row.page||out.some(p=>p.sourceId===row.sourceId))continue;
   const original=originals.get(row.sourceId);
   if(!original||!exact(row,original)||text(row).length>120)continue;
   const next=review.rows[index+1];if(!next)continue;
   // Date proof examines only the candidate and its immediate following
   // reviewed date, and independently checks original order and all page
   // geometry. Avoid rescanning a complete review for every hypothetical role.
   const roleReview={...review,rows:[{...row,kind:"role" as const},next]};
   if(proposePdfRoleDates(source,roleReview).some(pair=>pair.roleSourceId===row.sourceId))out.push({sourceId:row.sourceId,page:row.page,kind:"role",reason:"Aligned independent date on the same baseline. Review employer assignment and date separately."});
 }
 return out;
}
export function applyPdfGroup(source:PdfEvidence,review:ImportEvidence,proposal:Proposal):ImportEvidence{
 const selected=proposePdfGroups(source,review).find(p=>p.sourceId===proposal.sourceId&&p.kind===proposal.kind&&p.page===proposal.page&&p.marker===proposal.marker);
 if(!selected)throw Error("Source grouping proposal changed; review the new evidence.");
 return {...review,rows:review.rows.map(row=>row.sourceId!==selected.sourceId?row:({...row,kind:selected.kind,...(selected.marker?{runs:[{...row.runs[0],text:row.runs[0].text.slice(selected.marker.length)},...row.runs.slice(1)]}:{})}))};
}

/**
 * Rich single-column structural detector used by auto-import.
 * Identifies header (left or centered), contact, headings (larger type, bold+rule,
 * or ALL-CAPS), bullets, and experience hierarchy (employers with nested roles
 * and either role-level or employer-level right-aligned dates).
 */
export function proposeRichPdfGroups(
  source: PdfEvidence,
  review: ImportEvidence,
): Proposal[] {
  if (review.format !== "pdf") return [];
  const allRows = review.rows;
  const geomById = new Map<string, { page: PdfEvidence["pages"][number]; g: PdfEvidence["pages"][number]["rows"][number] }>();
  const allSizes: number[] = [];
  for (const page of source.pages) {
    if (page.rotation || source.warnings.some(w => w.page === page.page && w.code === "rotated_text_order_unverified")) continue;
    for (const g of page.rows) {
      geomById.set(g.sourceId, { page, g });
      if (g.measuredSizePt !== undefined && g.measuredSizePt >= 6 && g.measuredSizePt <= 60) allSizes.push(g.measuredSizePt);
    }
  }
  if (allSizes.length < 3) return proposePdfGroups(source, review);
  allSizes.sort((a, b) => a - b);
  const median = allSizes[Math.floor(allSizes.length / 2)];

  const proposals: Proposal[] = [];
  const assigned = new Map<string, Kind>();
  const push = (row: ImportEvidence["rows"][number], kind: Kind, reason: string, marker?: string) => {
    if (assigned.has(row.sourceId) || !row.page) return;
    assigned.set(row.sourceId, kind);
    proposals.push({ sourceId: row.sourceId, page: row.page, kind, reason, ...(marker ? { marker } : {}) });
  };

  const hasRightDate = (idx: number): boolean => {
    const cur = allRows[idx], next = allRows[idx + 1];
    if (!cur || !next || cur.page !== next.page) return false;
    const a = geomById.get(cur.sourceId), b = geomById.get(next.sourceId);
    if (!a || !b) return false;
    const dt = text(next).trim();
    if (!dateCellRe.test(dt) || next.runs.some(r => r.link)) return false;
    return Math.abs(a.g.bbox[3] - b.g.bbox[3]) <= 1.25 &&
      b.g.bbox[0] - a.g.bbox[2] >= 18 &&
      a.g.bbox[0] < a.page.widthPt * 0.45 &&
      b.g.bbox[0] > b.page.widthPt * 0.55;
  };
  const dateRowIds = new Set<string>();
  for (let i = 0; i < allRows.length - 1; i++) {
    if (hasRightDate(i)) dateRowIds.add(allRows[i + 1].sourceId);
  }
  const isBoldRow = (row: ImportEvidence["rows"][number]) => rowIsBold(source, row);
  const bulletPrefixOf = (row: ImportEvidence["rows"][number]): string | undefined => {
    const first = row.runs[0];
    if (!first || first.link) return undefined;
    const m = bulletStartRe.exec(text(row));
    if (!m) return undefined;
    const prefix = m[0];
    if (text(row).length <= prefix.length) return undefined;
    // Allow prefix inside run[0] OR split across run[0] ("•") + whitespace in run[1].
    if (first.text.length >= prefix.length) return prefix;
    if (/^\s*[•◦▪‣⁃–*]\s*$/u.test(first.text) && !row.runs[1]?.link && prefix.startsWith(first.text)) return prefix;
    return undefined;
  };
  const isBulletRow = (row: ImportEvidence["rows"][number]) => !!bulletPrefixOf(row);

  // Pass 1: header, contact, headings, bullets.
  for (let i = 0; i < allRows.length; i++) {
    const row = allRows[i];
    if (row.kind !== "paragraph" || dateRowIds.has(row.sourceId)) continue;
    const entry = geomById.get(row.sourceId);
    if (!entry) continue;
    const { page, g } = entry;
    const value = text(row).trim();
    const crowded = source.warnings.some(w => w.page === page.page && w.code === "multi_column_reading_order_requires_review");

    const bulletPrefix = bulletPrefixOf(row);
    if (bulletPrefix) {
      push(row, "bullet", "Explicit bullet marker in source text; use editable marker instead.", bulletPrefix);
      continue;
    }
    if (crowded || g.measuredSizePt === undefined || value.length > 90) continue;

    if (page.page === 1 && i === 0 && g.bbox[1] < page.heightPt * 0.2 && g.measuredSizePt >= median * 1.45) {
      push(row, "header", "First top-area row with substantially larger measured type.");
      continue;
    }
    if (page.page === 1 && i > 0 && i <= 2 && assigned.get(allRows[0].sourceId) === "header" &&
        (row.runs.some(r => r.link) || contactCueRe.test(value)) &&
        g.measuredSizePt <= median * 1.15 && !hasRightDate(i)) {
      push(row, "contact", "Contact/link line directly below header.");
      continue;
    }
    const larger = g.measuredSizePt >= median * 1.12;
    const ruled = isBoldRow(row) && hasRuleUnder(source, page.page, g.bbox, page.widthPt);
    const allCaps = value.length >= 3 && value === value.toUpperCase() && /[A-Z]{3}/.test(value) && isBoldRow(row);
    if (value.length <= 60 && !/[.!?;:]$/u.test(value) && !hasRightDate(i) && g.bbox[0] < page.widthPt * 0.35 && (larger || ruled || allCaps)) {
      if (page.page === 1 && i === 1 && assigned.get(allRows[0].sourceId) === "header" &&
          isHeaderSubtitle(source, page, g, row, allRows[2], value)) {
        continue;
      }
      const kind: Kind = experienceHeadingRe.test(value) ? "experience-heading" : "heading";
      push(row, kind, larger ? "Short heading with larger measured type." : ruled ? "Bold heading with full-width rule underneath." : "Uppercase bold heading.");
    }
  }

  // Pass 2: inside experience sections, detect employers and roles cleanly.
  const isRightCell = (idx: number) => dateRowIds.has(allRows[idx]?.sourceId ?? "");
  const isShortStandalone = (idx: number) => {
    const r = allRows[idx];
    if (!r || assigned.has(r.sourceId) || dateRowIds.has(r.sourceId)) return false;
    const v = text(r).trim();
    return v.length > 0 && v.length <= 85 && !/[.!?]$/u.test(v) && !isBulletRow(r);
  };
  let inExp = false;
  for (let i = 0; i < allRows.length; i++) {
    const row = allRows[i];
    const kind = assigned.get(row.sourceId) ?? row.kind;
    if (kind === "experience-heading") { inExp = true; continue; }
    if (kind === "heading" || kind === "header") { inExp = false; continue; }
    if (!inExp || assigned.has(row.sourceId) || dateRowIds.has(row.sourceId)) continue;

    // Skip date rows when peeking ahead.
    const nextIdxAfter = (from: number) => {
      let j = from + 1;
      while (j < allRows.length && isRightCell(j)) j++;
      return j;
    };
    const nextIdx = nextIdxAfter(i);
    const nextRow = allRows[nextIdx];
    const nextKind = nextRow ? (assigned.get(nextRow.sourceId) ?? nextRow.kind) : undefined;
    const rowHasDate = hasRightDate(i);
    const nextHasDate = nextRow ? hasRightDate(nextIdx) : false;

    if (rowHasDate) {
      // Dated employer followed immediately by an undated role title -> employer + role.
      if (isShortStandalone(nextIdx) && !nextHasDate && isBoldRow(nextRow)) {
        const afterNext = nextIdxAfter(nextIdx);
        const afterKind = allRows[afterNext] ? (assigned.get(allRows[afterNext].sourceId) ?? allRows[afterNext].kind) : undefined;
        if (afterKind === "bullet") {
          push(row, "employer", "Dated employer header followed by role title and bullets.");
          push(nextRow, "role", "Role title under dated employer header.");
          i = nextIdx;
          continue;
        }
      }
      push(row, "role", "Aligned independent date on the same baseline.");
    } else if (isShortStandalone(i) && (nextHasDate || (isShortStandalone(nextIdx) && nextKind !== "bullet" && isBoldRow(row)))) {
      if (nextHasDate) {
        push(row, "employer", "Employer heading directly preceding dated role.");
      } else {
        const afterNext = nextIdxAfter(nextIdx);
        const afterKind = allRows[afterNext] ? (assigned.get(allRows[afterNext].sourceId) ?? allRows[afterNext].kind) : undefined;
        if (afterKind === "bullet" && isBoldRow(row)) {
          push(row, "employer", "Employer heading preceding role title and bullets.");
          push(nextRow, "role", "Role title under employer heading.");
          i = nextIdx;
        }
      }
    }
  }

  return proposals;
}
