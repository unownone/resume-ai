import type { ImportEvidence, ImportWarning } from "../server/import-evidence.ts";
import type { ResumeDraft, ResumeNode } from "../packages/domain/types.ts";
import { safeHref } from "../packages/domain/rich-text.ts";

type Kind = ImportEvidence["rows"][number]["kind"];
export type ReviewCorrection =
  | { kind: "row-kind"; sourceId: string; value: Kind }
  | { kind: "link"; sourceId: string; runIndex: number; value: string | null }
  | { kind: "date"; sourceId: string; value: "separate" | "omit" }
  | { kind: "omit-row"; sourceId: string }
  | { kind: "move-row"; sourceId: string; direction: -1 | 1 };

/** Never manufacture source values. Every correction is an explicitly selected operation. */
export function correctImport(evidence: ImportEvidence, correction: ReviewCorrection): ImportEvidence {
  const row = evidence.rows.find(row => row.sourceId === correction.sourceId);
  if (!row) throw Error("This row is no longer in review.");
  if (correction.kind === "omit-row") {
    if (evidence.rows.length === 1) throw Error("Keep at least one source row.");
    return {...evidence,rows:evidence.rows.filter(row => row.sourceId !== correction.sourceId)};
  }
  const next = structuredClone(evidence);
  const target = next.rows.find(row => row.sourceId === correction.sourceId)!;
  if(correction.kind==="move-row"){
    const from=next.rows.indexOf(target),to=from+correction.direction;
    if(to<0||to>=next.rows.length)throw Error("Row cannot move further.");
    [next.rows[from],next.rows[to]]=[next.rows[to],next.rows[from]];
  } else if (correction.kind === "row-kind") target.kind = correction.value;
  else if (correction.kind === "link") {
    const run = target.runs[correction.runIndex];
    if (!run || !run.link) throw Error("No source link to review.");
    if (correction.value === null) delete run.link;
    else {
      const href = correction.value.trim();
      if (href.length > 2048 || safeHref(href) !== href || /[\s\\\u0000-\u001f\u007f]/u.test(href) ||
          (/^https?:/i.test(href) && (new URL(href).username || new URL(href).password)))
        throw Error("Enter a verified HTTP, HTTPS, email or telephone URL.");
      run.link = {href,evidence:"explicit-source"};
    }
  } else {
    if (!target.date) throw Error("No separate source date to review.");
    if (correction.value === "omit") delete target.date;
    else {
      if (target.kind !== "role" || target.runs.some(run=>run.text.includes(target.date!.text)) ||
          target.runs.map(run=>run.text).join("").includes(target.date.text))
        throw Error("Separating a date requires a role and an independent source field; don't guess a split.");
      target.date.basis = "explicit-field";
    }
  }
  return next;
}

export function importWarningKey(warning: ImportWarning) {
  return [warning.sourceId,warning.code,warning.runIndex ?? ""].join(":");
}

export function reviewFinding(warning: ImportWarning, original: ImportEvidence, current: ImportEvidence, font: string, children?:readonly ResumeNode[]) {
  const source = original.rows.find(row=>row.sourceId===warning.sourceId);
  const row = current.rows.find(row=>row.sourceId===warning.sourceId);
  const location = (source?.page ? "Page "+source.page+" · " : "")+warning.sourceId+
    (warning.runIndex === undefined ? "" : " · text run "+(warning.runIndex+1));
  const sourceText = source?.runs.map(run=>run.text).join("") ?? "";
  const blockId = row ? "import-row-"+(current.rows.indexOf(row)+1) : null;
  function find(items:readonly ResumeNode[], id:string|null):ResumeNode|undefined {
    for(const node of items){if(node.id===id)return node;const child=find(node.children??[],id);if(child)return child;}
  }
  const result=children&&find(children,blockId);
  let before = (source?source.kind.replaceAll("-"," ")+": ":"")+sourceText,
    after = !row ? "Omitted source row" : result ? result.type+(result.kind?" ("+result.kind+")":"")+": "+result.text : row.kind.replaceAll("-", " ");
  let impact = "Changes grouping and reading order; check section and employer boundaries.";
  if (warning.code.startsWith("link_")) {
    before = source?.runs[warning.runIndex ?? -1]?.link?.href ?? "Unverified source link";
    const link = row?.runs[warning.runIndex ?? -1]?.link;
    after = !row ? "Omitted source row" : link?.evidence === "explicit-source" && safeHref(link.href) === link.href ? link.href : "No hyperlink; label stays as text";
    impact = "Only a source-confirmed, safe target becomes clickable.";
  } else if (warning.code.startsWith("date_")) {
    before = source?.date?.text ?? sourceText;
    after = !row ? "Omitted source row" : !row.date ? (source?.date ? "Separate date omitted; existing text retained" : "Existing title text retained") :
      row.kind === "role" && row.date.basis !== "ambiguous" &&
        !row.runs.map(run=>run.text).join("").includes(row.date.text) ? "Separate role date: "+row.date.text : "Retained as inline text: "+row.date.text;
    impact = "Dates are separated only with explicit source evidence. No date is inferred from a title.";
  } else if (warning.code.startsWith("observed_font")) {
    before = source?.observedFont ?? "Unverified source font";
    after = row ? font : "Omitted source row";
    impact = "The selected font is used throughout the edited draft; glyph widths, wrapping and page count may change.";
  } else if (warning.code === "experience_hierarchy_unconfirmed") {
    after = !row ? "Omitted source row" : result?.type==="section" && !result.kind ? "General section: "+result.text : after;
    impact = "An unsupported hierarchy is rendered as a general section until matching is corrected.";
  }
  return {location,sourceText,before,after,impact};
}

export function importCounts(nodes: readonly ResumeNode[]) {
  let sections=0,blocks=0;
  const visit=(items:readonly ResumeNode[])=>items.forEach(node=>{
    blocks++; if(node.type==="section") sections++; visit(node.children??[]);
  });
  visit(nodes);return {sections,blocks};
}

/** Replacement CAS anchor captured at opening, never silently advanced to a newer revision. */
export function replacementAllowed(anchor: ResumeDraft | null | undefined, current: ResumeDraft | null | undefined, dirty: boolean) {
  return !!anchor && !!current && !dirty && (!current.lockMode || current.lockMode === "unlocked") &&
    anchor.id===current.id && anchor.revision===current.revision;
}

/** A mutation may have committed without a usable response; require inspection before retry. */
export class ImportOutcomeUnknown extends Error {
  constructor() { super("Import outcome could not be confirmed. Your reviewed content is still here. Close and inspect your workspace before importing again."); }
}
export function clearImportRejection(error:unknown) {
  const status=error&&typeof error==="object"&&"status" in error?error.status:undefined;
  return typeof status==="number"&&[400,401,403,404,409,412,422,429].includes(status);
}

export type SourceNotice = { location:string; original:string; proposed:string; impact:string };
export function pdfSourceNotice(page:number, code:string):SourceNotice {
  const location="Page "+page;
  const details:Record<string,[string,string,string]>={
    source_visual_elements_require_review:["Images or drawn elements detected","Keep source observations locally","Images, rules and other decorations are not copied as editable assets; compare original page."],
    source_visual_metadata_unavailable:["Visual metadata unavailable","Use extracted text only","Font/color/path information may be incomplete; no decoration fidelity claim."],
    source_text_color_unverified:["Source text color not verified","Keep editable colors","No color is inferred from incomplete source metadata."],
    rotated_text_order_unverified:["Rotated or non-horizontal source text","Extracted text in source stream order","Review and reorder source rows; geometric reading order is not verified."],
    unsupported_link_annotation:["Unsupported source annotation","No unsupported hyperlink added","Text may remain visible but the target is not reproduced."],
    link_range_requires_review:["Partial or conflicting annotation span","Only exact link spans become clickable","Review links in source and preview; no ambiguous target is invented."],
    page_has_no_extractable_text:["Source page without extractable text","No editable rows recovered for this page","The page may contain image-only content; use OCR or explicitly accept the omission."],
    type3_text_substituted:["Type 3 text uses custom glyph drawings","Choose a substitute under Font for editable draft","Compare characters, links and page breaks with the original. If available, export a new PDF with embedded TrueType or OpenType fonts."],
    original_font_unverified:["Source font unavailable from extraction","Use the selected editable draft font","Text widths and pagination may differ."],
    multi_column_reading_order_requires_review:["Potential multiple-column source layout","Preserve extracted stream order","Review grouping and move source rows to the confirmed reading order."],
  };
  const [original,proposed,impact]=details[code]??[code.replaceAll("_"," "),"Source retained only where verified","Inspect the preview; this source property is not reproduced automatically."];
  return {location,original,proposed,impact};
}
