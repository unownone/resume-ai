import {applicableEditableFlowPlan,applicableNativeDisplayBaselines,applicableNativeAdvanceWitnesses,sourceLexicalPreviewWitness,applicableNativeMixedBaselines,applicableNativePitchWitness,applicableNativeAuthoredRegions,applicableNativePdfAdjacent,applicableNativeStyledBlanks} from "./flow-layout.ts";
import type { PaperSize, ResumeDraft, ResumeNode } from "./types.ts";
import {resolveTrailingDetailTypography} from "./trailing-detail.ts";
import { plainInlineText, richTextForNode, safeHref } from "./rich-text.ts";

export type ResumeExportFormat = "pdf" | "docx" | "latex";
export interface ResumeExportOptions {
  format: ResumeExportFormat;
  /** undefined selects all visible sections; [] selects no sections. */
  sectionIds?: readonly string[];
  includeContact: boolean;
  includeLinks: boolean;
  includeImages: boolean;
  paper?: PaperSize;
  filename?: string;
  /** Explicit editor-only per-export consent. Defaults to ordinary native LaTeX. */
  useReviewedMarkedSpacing?: boolean;
}
export const resumeExportFormats = {
  pdf: { extension: "pdf", mime: "application/pdf" },
  docx: { extension: "docx", mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" },
  latex: { extension: "zip", mime: "application/zip" },
} as const;

export function resumeExportFilename(raw: string, format: ResumeExportFormat) {
  const stem = raw.normalize("NFC").replace(/\.(pdf|docx|zip|tex)$/iu, "")
    .replace(/[<>:"/\\|?*\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/gu, "_")
    .trim().replace(/^[. ]+|[. ]+$/gu, "").slice(0, 100).trim();
  return `${stem || "resume"}.${resumeExportFormats[format].extension}`;
}

/** Imported PDF/TeX sources may represent the contact line as a plain
 * paragraph to preserve its physical typography. Recognize only compact
 * display-lead contact carriers, not arbitrary mail links in résumé body
 * text. A direct email/phone carrier plus bounded independent contact
 * separators/labels is required. This is content projection, never a
 * mutation or a reclassification of the saved document. */
function importedLeadContactIds(draft:ResumeDraft):Set<string>{
 const ids=new Set<string>(),visible=draft.children.filter(n=>!n.hidden),first=visible[0];
 if(!first||first.children?.length||first.type!=="header"&&!(first.type==="paragraph"&&typeof first.typography?.size==="number"&&first.typography.size>=18)||
    first.text.length>100||!first.text.trim()||/[\r\n@]/u.test(first.text)||first.dates||first.trailingDetail||richTextForNode(first).some(r=>r.href))return ids;
 const flow=applicableEditableFlowPlan(draft),firstSegment=flow?.[0];
 const lead=firstSegment?.mode==="columns"?new Set(firstSegment.lead):undefined;
 const email=/^[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9-]+(?:\.[A-Z0-9-]+)+$/iu;
 const phone=/^\+?[\d(). -]{7,24}$/u;
 const shortLabel=(v:string)=>v.length<=55&&v.split(/\s+/u).length<=6&&!/[!?;:\r\n]/u.test(v)&&!/[.][ ]+[A-Z]/u.test(v);
 const compact=(node:ResumeNode):boolean=>{
  if(node.type!=="paragraph"&&node.type!=="subtitle"||node.children?.length||node.dates||node.trailingDetail||node.style?.layout||node.text.length>220||/[\r\n]/u.test(node.text))return false;
  const runs=richTextForNode(node);
  if(!runs.length||runs.map(r=>r.text).join("")!==node.text&&plainInlineText(runs)!==node.text)return false;
  const segments:{text:string;hrefs:Set<string|null>}[]=[];let current={text:"",hrefs:new Set<string|null>()};
  const flush=()=>{if(current.text.trim())segments.push(current);current={text:"",hrefs:new Set<string|null>()};};
  for(const run of runs){
   // Existing measured wide separators and literal contact dividers are
   // boundaries. Ordinary spaces inside a label are not separators.
   if(run.text===" "&&typeof run.spacePt==="number"&&run.spacePt>=4){flush();continue;}
   for(const chunk of run.text.split(/(\s+[|·•]\s+)/u)){
    if(/^\s+[|·•]\s+$/u.test(chunk)){flush();continue;}
    if(!chunk)continue;current.text+=chunk;if(chunk.trim())current.hrefs.add(run.href??null);
   }
  }
  flush();if(!segments.length||segments.length>6)return false;
  let direct=0,plain=0;
  for(const part of segments){const text=part.text.trim();if(part.hrefs.size!==1)return false;const href=[...part.hrefs][0];
   if(href){
    if(safeHref(href)!==href)return false;
    if(/^mailto:/iu.test(href)&&email.test(href.slice(7))&&(email.test(text)&&text.toLowerCase()===href.slice(7).toLowerCase()||/^email$/iu.test(text))){direct++;continue;}
    if(/^tel:/iu.test(href)&&phone.test(href.slice(4))&&(phone.test(text)&&text.replace(/\D/gu,"")===href.slice(4).replace(/\D/gu,"")||/^phone$/iu.test(text))){direct++;continue;}
    if(/^https?:\/\//iu.test(href)&&shortLabel(text))continue;
    return false;
   }
   if(email.test(text)||phone.test(text)&&text.replace(/\D/gu,"").length>=7){direct++;continue;}
   if(shortLabel(text)&&++plain<=1)continue;
   return false;
  }
  return direct>0;
 };
 // Limit to leading display rows after a proven name-style header; never
 // inspect sections or descendants as a contact inference fallback.
 let titleSeen=false;
 for(const node of visible.slice(1,5)){
  if(lead&&!lead.has(node.id)||!["paragraph","subtitle","contact"].includes(node.type)||node.children?.length)break;
  if(node.type==="contact"||compact(node)){ids.add(node.id);continue;}
  // A normal job title may precede the compact contact line, but prose,
  // links or a second large heading ends the display preamble.
  if(ids.size||titleSeen||node.text.length>85||/[\r\n@]/u.test(node.text)||richTextForNode(node).some(r=>r.href)||node.typography?.size!==undefined&&first.typography?.size!==undefined&&node.typography.size>=first.typography.size)break;
  titleSeen=true;
 }
 return ids;
}

/** Project an already-access-checked draft; only this projection reaches a writer.
 * The editor may pass working edits. A server/MCP caller must resolve an authorized
 * draft and exact revision before invoking this pure operation. */
export function selectResumeExport(draft: ResumeDraft, options: ResumeExportOptions) {
  const selected = options.sectionIds && new Set(options.sectionIds);
  const importedContact=options.includeContact?new Set<string>():importedLeadContactIds(draft);
  const excluded = { sections: 0, contactBlocks: 0, linkTargets: 0, images: 0 };
  let hasText = false;
  function node(input: ResumeNode): ResumeNode | null {
    if (input.hidden) return null;
    if (!options.includeContact&&(input.type === "contact"||importedContact.has(input.id))) {
      excluded.contactBlocks += 1;
      return null;
    }
    const { id, type, kind, dates, pageBreakBefore, typography, listStyle, style, dividerAfter, inlineAfter } = input;
    const children = input.children?.map(node).filter((child): child is ResumeNode => child !== null);
    // Resolve legacy Markdown before removing link destinations: otherwise a writer
    // would parse the original Markdown again, reintroducing those targets.
    const runs = options.includeLinks ? input.richText : richTextForNode(input);
    const richText = runs?.map(({ href, ...run }) => {
      if (href && !options.includeLinks) excluded.linkTargets += 1;
      return href && options.includeLinks ? { ...run, href } : run;
    });
    const text = options.includeLinks ? input.text : plainInlineText(richText ?? []);
    const detailTypography=resolveTrailingDetailTypography(input.trailingDetail?.typography);
    const trailingDetail = input.trailingDetail ? { text: input.trailingDetail.text,...(Object.keys(detailTypography).length?{typography:detailTypography}:{}) } as NonNullable<ResumeNode["trailingDetail"]> : undefined;
    if (input.trailingDetail?.href && trailingDetail) {
      if (options.includeLinks) trailingDetail.href = input.trailingDetail.href;
      else excluded.linkTargets += 1;
    }
    if (text.trim() || dates?.trim() || trailingDetail?.text.trim() || richText?.some((run) => run.text.trim())) hasText = true;
    return { id, type, text, kind, dates, pageBreakBefore, typography, listStyle, style, children, richText, trailingDetail, dividerAfter, ...(inlineAfter===undefined?{}:{inlineAfter}) };
  }
  const children: ResumeNode[] = [];
  for (const input of draft.children) {
    if (input.hidden) continue;
    if (input.type === "section" && selected && !selected.has(input.id)) {
      excluded.sections += 1;
      continue;
    }
    const projected = node(input);
    if (projected) children.push(projected);
  }
  // A projected heading cannot disclose an excluded predecessor ID. A stale
  // relation whose nodes remain is checked again by the actual region writer.
  const visibleIds=new Set<string>();
  const collect=(nodes:ResumeNode[])=>nodes.forEach(n=>{visibleIds.add(n.id);collect(n.children??[]);});
  collect(children);
  const prune=(nodes:ResumeNode[])=>nodes.forEach(n=>{if(n.inlineAfter&&!visibleIds.has(n.inlineAfter))delete n.inlineAfter;prune(n.children??[]);});
  prune(children);
  const photo = options.includeImages ? draft.photo : undefined;
  if (draft.photo && !options.includeImages) excluded.images += 1;
  const filename = resumeExportFilename(options.filename ?? (options.includeContact ? draft.name : "resume"), options.format);
  let design={...draft.design, ...(options.paper ? {paper:options.paper}:{})};
  if(design.flowPlan&&(excluded.contactBlocks||design.flowPlan.some(segment=>segment.mode==="columns"&&(segment.firstDisplayBox||segment.thirdLeadBaseline)))){
    const plan=applicableEditableFlowPlan({children,design,photo}),{flowPlan,...ordinary}=design;
    design=plan?{...ordinary,flowPlan:plan}:ordinary;
  }
  if(design.nativeDisplayBaselines&&(options.format!=="docx"||!applicableNativeDisplayBaselines({children,design,photo}))){const {nativeDisplayBaselines:_,...ordinary}=design;design=ordinary;}
  if(design.nativeAdvanceWitnesses){
    const witness=applicableNativeAdvanceWitnesses({children,design,photo});
    if(options.format==="pdf"&&(witness?.texSentenceGaps?.preview===true||witness?.texPlainPreview===true)){
      design={...design,nativeAdvanceWitnesses:{basis:"reviewed-adopted-font",documentSha256:witness.documentSha256,rows:witness.rows.filter(r=>witness.texSentenceGaps?.preview===true&&witness.texSentenceGaps.rows.some(g=>g.blockId===r.blockId)||witness.texPlainPreview===true&&r.plainRaggedWidthPt!==undefined),...(witness.texSentenceGaps?.preview===true?{texSentenceGaps:witness.texSentenceGaps}:{}),...(witness.texPlainPreview===true?{texPlainPreview:true as const,...(witness.titleRows?{titleRows:witness.titleRows}:{}),...(witness.texLinkedBullets?{texLinkedBullets:witness.texLinkedBullets}:{})}:{}),...(witness.texMarkedGlue?.preview===true?{texMarkedGlue:witness.texMarkedGlue}:{})}};
    }else if(options.format==="pdf"&&witness?.texMarkedGlue?.preview===true){
      // Only the exact unchanged physical marked model participates in PDF
      // rendering. Do not export the unrelated native-only lexical evidence.
      design={...design,nativeAdvanceWitnesses:{basis:"reviewed-adopted-font",documentSha256:witness.documentSha256,rows:[],texMarkedGlue:witness.texMarkedGlue}};
    }else if(options.format==="pdf"&&witness?.sourcePreview===true){
      const selected=sourceLexicalPreviewWitness({children,design,photo}),{nativeAdvanceWitnesses:_,...ordinary}=design;
      design=selected?{...ordinary,nativeAdvanceWitnesses:selected}:ordinary;
    }else if(options.format==="latex"&&options.useReviewedMarkedSpacing===true&&witness?.texMarkedGlue){
      // Separate selected export consent. The PDF preview flag and native
      // lexical metrics must not cross into this format.
      const {preview:_,...marked}=witness.texMarkedGlue;
      design={...design,nativeAdvanceWitnesses:{basis:"reviewed-adopted-font",documentSha256:witness.documentSha256,rows:[],texMarkedGlue:marked}};
    }else if(options.format!=="docx"||!witness){const {nativeAdvanceWitnesses:_,...ordinary}=design;design=ordinary;}
  }
  if(design.nativeMixedBaselines&&(options.format!=="docx"||!applicableNativeMixedBaselines({children,design,photo}))){const {nativeMixedBaselines:_,...ordinary}=design;design=ordinary;}
  if(design.nativeStyledBlanks&&(options.format!=="docx"||!applicableNativeStyledBlanks({children,design,photo}))){const {nativeStyledBlanks:_,...ordinary}=design;design=ordinary;}
  if(design.nativePdfAdjacent&&(options.format!=="docx"||!applicableNativePdfAdjacent({children,design,photo}))){const {nativePdfAdjacent:_,...ordinary}=design;design=ordinary;}
  if(design.nativeAuthoredRegions&&(options.format!=="docx"||!applicableNativeAuthoredRegions({children,design,photo}))){const {nativeAuthoredRegions:_,...ordinary}=design;design=ordinary;}
  if(design.nativePitchWitness&&(options.format!=="docx"||!applicableNativePitchWitness({children,design,photo}))){const {nativePitchWitness:_,...ordinary}=design;design=ordinary;}
  return {
    format: options.format, filename, mime: resumeExportFormats[options.format].mime,
    draft: { name: options.includeContact ? draft.name : "Resume", children, design, photo },
    revision: draft.revision, excluded, empty: selected?.size === 0 || (!hasText && !photo),
  };
}
