import {resolvePdfReviewedFace} from "./historical-font-review.ts";
import {continuationSourceIds} from "./pdf-continuation-review.ts";
import {proposePdfSideInsets} from "./pdf-side-insets-review.ts";
import type {DatePair} from "./pdf-role-date-review.ts";
import type { ResumeNode,ResumeDesign } from "../packages/domain/types.ts";
import type { ImportEvidence } from "../server/import-evidence.ts";
import {exactBundledPdfFace,type PdfFontEvidence} from "./pdf-font-review.ts";
import {attachPdfContinuation,detachPdfContinuation,type ContinuationPair} from "./pdf-continuation-review.ts";
const same=(x:unknown,y:unknown)=>JSON.stringify(x)===JSON.stringify(y);
const flat=(nodes:readonly ResumeNode[]):ResumeNode[]=>nodes.flatMap(n=>[n,...flat(n.children??[])]);
export type SourcePitch={blockId:string;sourceId:string;page:number;pitchPt:number;lineHeight:number};
/** Source line pitch is meaningful only for a reviewed, reversible two-line
 * continuation and verified same bundled face. No negative gaps or font resizing. */
export function proposePdfLinePitch(source:PdfFontEvidence,review:ImportEvidence,provenance:readonly {sourceId:string;blockId:string;page?:number}[],nodes:readonly ResumeNode[],pairs:readonly ContinuationPair[],dates:readonly DatePair[]=[],paper?:ResumeDesign["paper"]):SourcePitch[]{
 const leaves=flat(nodes);
 return pairs.flatMap(pair=>{
  if(source.warnings.some(w=>w.page===pair.page&&w.code==="rotated_text_order_unverified"))return [];
  if(source.warnings.some(w=>w.page===pair.page&&w.code==="multi_column_reading_order_requires_review")&&!proposePdfSideInsets(source,review,dates,paper))return [];
  if(pairs.filter(p=>continuationSourceIds(p).some(id=>continuationSourceIds(pair).includes(id))).length!==1)return [];
  const row=review.rows.find(r=>r.sourceId===pair.firstSourceId&&r.page===pair.page);
  if(!row||(row.kind!=="paragraph"&&row.kind!=="bullet")||row.date||review.rows.some(r=>continuationSourceIds(pair).slice(1).includes(r.sourceId)))return [];
  const refs=provenance.filter(p=>p.sourceId===row.sourceId&&p.page===row.page),node=refs.length===1&&leaves.find(n=>n.id===refs[0].blockId);
  if(!node||node.hidden||node.children?.length||node.type!==row.kind||node.text!==row.runs.map(r=>r.text).join(""))return [];
  try{const isolated={...review,rows:[row]};if(!same(attachPdfContinuation(source,detachPdfContinuation(source,isolated,pair),pair).rows,[row]))return [];}catch{return [];}
  const page=source.pages.find(p=>p.page===pair.page&&!p.rotation),ids=continuationSourceIds(pair),rows=ids.map(id=>page?.rows.find(g=>g.sourceId===id));
  const first=source.observedFaceNames?.[ids[0]],f=resolvePdfReviewedFace(source,ids,first,node.typography?.font),size=rows[0]?.measuredSizePt;
  if(size===undefined||!Number.isFinite(size)||!f||rows.some(r=>!r||size!==r.measuredSizePt)||
    ids.some(id=>{const name=source.observedFaceNames?.[id];return !name||!same(resolvePdfReviewedFace(source,[id],name,node.typography?.font),f);})||
    node.typography?.font!==f.font||node.typography.weight!==f.weight||!!node.typography.italic!==f.italic||node.typography.size!==size)return [];
  const pitches=rows.slice(1).map((r,k)=>r!.bbox[3]-rows[k]!.bbox[3]),pitch=pitches[0];
  if(pitches.some(v=>!Number.isFinite(v)||v<size||v>size*1.35||Math.abs(v-pitch)>.25))return [];
  return [{blockId:node.id,sourceId:row.sourceId,page:pair.page,pitchPt:pitch,lineHeight:Math.round(pitch/size*10000)/10000}];
 });
}
export function applyPdfLinePitch(nodes:readonly ResumeNode[],proposals:readonly SourcePitch[]):ResumeNode[]{
 const byId=new Map(proposals.map(p=>[p.blockId,p.lineHeight]));
 return nodes.map(node=>({...node,...(byId.has(node.id)?{typography:{...node.typography,lineHeight:byId.get(node.id)}}:{}),...(node.children?{children:applyPdfLinePitch(node.children,proposals)}:{})}));
}
