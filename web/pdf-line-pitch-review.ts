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
  if(pairs.filter(p=>[p.firstSourceId,p.nextSourceId].some(id=>id===pair.firstSourceId||id===pair.nextSourceId)).length!==1)return [];
  const row=review.rows.find(r=>r.sourceId===pair.firstSourceId&&r.page===pair.page);
  if(!row||(row.kind!=="paragraph"&&row.kind!=="bullet")||row.date||review.rows.some(r=>r.sourceId===pair.nextSourceId))return [];
  const refs=provenance.filter(p=>p.sourceId===row.sourceId&&p.page===row.page),node=refs.length===1&&leaves.find(n=>n.id===refs[0].blockId);
  if(!node||node.hidden||node.children?.length||node.type!==row.kind||node.text!==row.runs.map(r=>r.text).join(""))return [];
  try{const isolated={...review,rows:[row]};if(!same(attachPdfContinuation(source,detachPdfContinuation(source,isolated,pair),pair).rows,[row]))return [];}catch{return [];}
  const page=source.pages.find(p=>p.page===pair.page&&!p.rotation),a=page?.rows.find(g=>g.sourceId===pair.firstSourceId),b=page?.rows.find(g=>g.sourceId===pair.nextSourceId);
  const first=source.observedFaceNames?.[pair.firstSourceId],next=source.observedFaceNames?.[pair.nextSourceId];
  const f=first&&exactBundledPdfFace(first),g=next&&exactBundledPdfFace(next),size=a?.measuredSizePt;
  if(size===undefined||!Number.isFinite(size)||size!==b?.measuredSizePt||!f||!g||!same(f,g)||node.typography?.font!==f.font||node.typography.weight!==f.weight||!!node.typography.italic!==f.italic||node.typography.size!==size)return [];
  const pitch=b.bbox[3]-a!.bbox[3];if(!Number.isFinite(pitch)||pitch<size||pitch>size*1.35)return [];
  return [{blockId:node.id,sourceId:row.sourceId,page:pair.page,pitchPt:pitch,lineHeight:Math.round(pitch/size*10000)/10000}];
 });
}
export function applyPdfLinePitch(nodes:readonly ResumeNode[],proposals:readonly SourcePitch[]):ResumeNode[]{
 const byId=new Map(proposals.map(p=>[p.blockId,p.lineHeight]));
 return nodes.map(node=>({...node,...(byId.has(node.id)?{typography:{...node.typography,lineHeight:byId.get(node.id)}}:{}),...(node.children?{children:applyPdfLinePitch(node.children,proposals)}:{})}));
}
