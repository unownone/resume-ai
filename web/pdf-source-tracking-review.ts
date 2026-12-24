import {resolvePdfReviewedFace} from "./historical-font-review.ts";
import type { ResumeNode, ResumeDesign } from "../packages/domain/types.ts";
import type { ImportEvidence } from "../server/import-evidence.ts";
import { exactBundledPdfFace, exactPdfFaceCoversText, type PdfFontEvidence } from "./pdf-font-review.ts";

export type SourceTrackingMetric={
 id:string;text:string;font:string;sizePt:number;weight:number;italic:boolean;
 naturalWidthPt:number;renderedWidthPt:number;trackingPt:number;
 loadedFace:boolean;singleLine:boolean;
};
export type SourceTrackingProposal={sourceId:string;blockId:string;page:number;
 sourceWidthPt:number;naturalWidthPt:number;renderedWidthPt:number;letterSpacing:0};
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const text=(r:ImportEvidence["rows"][number])=>r.runs.map(v=>v.text).join("");
const finite=(n:unknown):n is number=>typeof n==="number"&&Number.isFinite(n);
const close=(a:number,b:number,tolerance:number)=>Math.abs(a-b)<=tolerance;
const graphemes=(value:string)=>typeof Intl.Segmenter==="function"?[...new Intl.Segmenter(undefined,{granularity:"grapheme"}).segment(value)].length:Array.from(value).length;
// Explicit normal tracking on an inheriting heading must not silently
// override another descendant header/section's own default negative tracking.
const nestedDefaultTracking=(nodes:readonly ResumeNode[]):boolean=>nodes.some(n=>!n.hidden&&(
  ((n.type==="header"||n.type==="section")&&n.typography?.letterSpacing===undefined&&n.text.trim()!=="")||
  nestedDefaultTracking(n.children??[])));

export function proposePdfSourceTracking(source:PdfFontEvidence,review:ImportEvidence,
 refs:readonly {sourceId:string;blockId:string;page?:number}[],nodes:readonly ResumeNode[],
 metrics:readonly SourceTrackingMetric[],design?:Partial<ResumeDesign>):SourceTrackingProposal[]{
 if(review.format!=="pdf"||!source.observedFaceNames||!source.visualEvidence||design?.layout)return [];
 const byId=new Map<string,{node:ResumeNode;inheritedTracking?:number}>();
 function walk(items:readonly ResumeNode[],inheritedTracking?:number){for(const node of items){
  if(node.hidden)continue;byId.set(node.id,{node,inheritedTracking});
  walk(node.children??[],node.type==="section"||node.type==="header"?node.typography?.letterSpacing??inheritedTracking:inheritedTracking);
 }}
 walk(nodes);
 return review.rows.flatMap(row=>{
  const original=source.evidence.rows.find(r=>r.sourceId===row.sourceId);
  if(!original||row.page===undefined||row.page!==original.page||row.date||
   !same(row.runs,original.runs)||row.runs.some(r=>r.link)||review.rows.filter(r=>r.sourceId===row.sourceId).length!==1)return [];
  const match=refs.filter(r=>r.sourceId===row.sourceId&&r.page===row.page);
  if(match.length!==1||refs.filter(r=>r.blockId===match[0].blockId).length!==1)return [];
  const entry=byId.get(match[0].blockId),node=entry?.node;
  if(!node||!(node.type==="header"||node.type==="section")||
   row.kind!==(node.type==="header"?"header":row.kind==="experience-heading"?"experience-heading":"heading")||
   node.typography?.letterSpacing!==undefined||entry?.inheritedTracking!==undefined||nestedDefaultTracking(node.children??[])||
   node.dates||node.trailingDetail||node.text!==text(row)||node.text!==node.text.trim()||/[\t\r\n]/u.test(node.text))return [];
  const faceName=source.observedFaceNames![row.sourceId],face=resolvePdfReviewedFace(source,[row.sourceId],faceName,node.typography?.font);
  if(!face||!exactPdfFaceCoversText(face,node.text)||node.typography?.font!==face.font||node.typography.weight!==face.weight||
   !!node.typography.italic!==face.italic||!finite(node.typography.size))return [];
  const page=source.pages.find(p=>p.page===row.page&&!p.rotation),geometry=page?.rows.filter(r=>r.sourceId===row.sourceId);
  if(!geometry||geometry.length!==1||source.warnings.some(w=>w.page===row.page&&w.code==="rotated_text_order_unverified"))return [];
  const g=geometry[0],size=g.measuredSizePt;
  if(!finite(size)||size<6||size>60||!close(node.typography.size!,size,.02)||g.bbox.length!==4||!g.bbox.every(finite))return [];
  // Every exact source span carries the independently verified same face/size,
  // including spaces only where the source text matches verbatim.
  const spans=source.visualEvidence!.rows[row.sourceId];if(!spans?.length)return [];
  let cursor=0;
  for(const s of spans){
   if(!Number.isInteger(s.start)||!Number.isInteger(s.end)||s.start<cursor||s.end<=s.start||s.end>node.text.length||
      node.text.slice(s.start,s.end)!==s.text||node.text.slice(cursor,s.start).trim()||
      !s.faceName||!same(resolvePdfReviewedFace(source,[row.sourceId],s.faceName,node.typography?.font),face)||!finite(s.sizePt)||!close(s.sizePt,size,.02))return [];
   cursor=s.end;
  }
  if(node.text.slice(cursor).trim())return [];
  const observed=metrics.filter(m=>m.id===node.id);if(observed.length!==1)return [];
  const m=observed[0],width=g.bbox[2]-g.bbox[0],defaultTracking=size*(node.type==="header"?-.035:-.02);
  if(!m.loadedFace||!m.singleLine||m.text!==node.text||m.font!==face.font||m.weight!==face.weight||m.italic!==face.italic||
    ![m.sizePt,m.naturalWidthPt,m.renderedWidthPt,m.trackingPt,width].every(finite)||!close(m.sizePt,size,.02)||
    m.naturalWidthPt<=0||m.renderedWidthPt<=0||width<=0||!close(m.trackingPt,defaultTracking,.025))return [];
  // Natural measured glyph width must closely agree with the independent
  // source. The tracking-induced delta must account for the actual current
  // width discrepancy, not compensate unrelated content or font differences.
  const tolerance=Math.max(.15,Math.min(.4,size*.015)),count=graphemes(node.text);
  if(count<3||!close(m.naturalWidthPt,width,tolerance)||
     !close(m.naturalWidthPt-m.renderedWidthPt,-m.trackingPt*count,.5)||
     width-m.renderedWidthPt<Math.max(.5,tolerance*2))return [];
  return [{sourceId:row.sourceId,blockId:node.id,page:row.page,sourceWidthPt:width,naturalWidthPt:m.naturalWidthPt,renderedWidthPt:m.renderedWidthPt,letterSpacing:0 as const}];
 });
}
export function applyPdfSourceTracking(nodes:readonly ResumeNode[],proposals:readonly SourceTrackingProposal[]):ResumeNode[]{
 const ids=new Set(proposals.map(p=>p.blockId));
 return nodes.map(n=>({...n,...(ids.has(n.id)?{typography:{...n.typography,letterSpacing:0}}:{}),...(n.children?{children:applyPdfSourceTracking(n.children,proposals)}:{})}));
}
