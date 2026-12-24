import {resolvePdfReviewedFace} from "./historical-font-review.ts";
import {continuationSourceIds} from "./pdf-continuation-review.ts";
import {proposePdfRunEmphasis} from "./pdf-run-emphasis.ts";
import {proposePdfSideInsets} from "./pdf-side-insets-review.ts";
import type {ResumeDesign,ResumeNode} from "../packages/domain/types.ts";
import {edgeMarginMm} from "../packages/domain/page-design.ts";
import type {ImportEvidence} from "../server/import-evidence.ts";
import type {PdfFontEvidence} from "./pdf-font-review.ts";
import {exactBundledPdfFace} from "./pdf-font-review.ts";
import type {ParagraphMetric} from "./Preview.tsx";
import {attachPdfContinuation,detachPdfContinuation,type ContinuationPair} from "./pdf-continuation-review.ts";
import {attachPdfRoleDate,detachPdfRoleDate,type DatePair} from "./pdf-role-date-review.ts";
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const flat=(nodes:readonly ResumeNode[]):ResumeNode[]=>nodes.flatMap(n=>[n,...flat(n.children??[])]);
const round=(x:number)=>Math.round(x*100)/100;
function singlePage(source:PdfFontEvidence,review:ImportEvidence,dates:readonly DatePair[],paper:ResumeDesign["paper"]|undefined){
 if(source.pages.length!==1||source.pages[0].rotation||source.warnings.some(w=>w.page===source.pages[0].page&&["rotated_text_order_unverified","page_has_no_extractable_text"].includes(w.code)))return false;
 return !source.warnings.some(w=>w.page===source.pages[0].page&&w.code==="multi_column_reading_order_requires_review")||!!proposePdfSideInsets(source,review,dates,paper);
}
export type GapProposal={blockId:string;sourcePitch:number;candidatePitch:number;spaceBefore:number};
export type TopProposal={marginTopMm:number;sourceBaseline:number;candidateBaseline:number};
/** Only exact unchanged/explicitly attached source rows and selected verified
 * face/size may participate. A candidate gap is measured, not guessed from an
 * absolute PDF coordinate. Never allow negative margins or font shrink. */
export function proposePdfSpacing(source:PdfFontEvidence,review:ImportEvidence,provenance:readonly {sourceId:string;blockId:string;page?:number}[],nodes:readonly ResumeNode[],joins:readonly ContinuationPair[],dates:readonly DatePair[],metrics:readonly ParagraphMetric[],design:Partial<ResumeDesign>):{gaps:GapProposal[];top?:TopProposal}{
 if(!singlePage(source,review,dates,design.paper)||design.layout||!design.paper)return {gaps:[]};
 const expected=design.paper==="Letter"?[612,792]:[210*72/25.4,297*72/25.4];
 if(Math.abs(source.pages[0].widthPt-expected[0])>.25||Math.abs(source.pages[0].heightPt-expected[1])>.25)return {gaps:[]};
 const page=source.pages[0],all=flat(nodes),mixedFaces=new Map(proposePdfRunEmphasis(source,review,provenance,nodes).map(p=>[p.blockId,p])),observed=review.rows.flatMap(row=>{
  if(row.page!==page.page)return [];
  const original=source.evidence.rows.find(r=>r.sourceId===row.sourceId),index=source.evidence.rows.findIndex(r=>r.sourceId===row.sourceId),geom=page.rows.find(r=>r.sourceId===row.sourceId);
  const name=source.observedFaceNames?.[row.sourceId],p=provenance.filter(x=>x.sourceId===row.sourceId&&x.page===row.page),node=p.length===1&&all.find(n=>n.id===p[0].blockId),claim=joins.find(j=>j.firstSourceId===row.sourceId),face=resolvePdfReviewedFace(source,claim?continuationSourceIds(claim):[row.sourceId],name,node?node.typography?.font:undefined);
  if(!original||!geom?.measuredSizePt||!node||node.hidden||node.text!==row.runs.map(r=>r.text).join("")||node.typography?.size!==geom.measuredSizePt)return [];
  const exactFace=!!face&&node.typography.font===face.font&&node.typography.weight===face.weight&&!!node.typography.italic===face.italic;
  const mixed=mixedFaces.get(node.id),marks=new Map(mixed?.marks.map(m=>[m.index,m]));
  const exactMixed=!!mixed&&node.typography.font===mixed.font&&node.typography.weight===400&&!node.typography.italic&&node.richText?.length===row.runs.length&&node.richText.every((r,i)=>r.text===row.runs[i].text&&r.href===row.runs[i].link?.href&&!!r.bold===!!marks.get(i)?.bold&&!!r.italic===!!marks.get(i)?.italic);
  if(!exactFace&&!exactMixed)return [];
  const candidate=metrics.filter(m=>m.id===node.id);if(candidate.length!==1||![candidate[0].top,candidate[0].height,candidate[0].baseline,candidate[0].marginBefore].every(Number.isFinite))return [];
  let end=index;
  const joined=joins.filter(j=>j.firstSourceId===row.sourceId);const attached=dates.filter(d=>d.roleSourceId===row.sourceId);
  if(joined.length){if(joined.length!==1||attached.length)return [];try{const isolated={...review,rows:[row]};if(!same(attachPdfContinuation(source,detachPdfContinuation(source,isolated,joined[0]),joined[0]).rows,[row]))return [];}catch{return [];}end=index+continuationSourceIds(joined[0]).length-1;}
  else if(attached.length){if(attached.length!==1||!same(original.runs,row.runs)||node.dates!==attached[0].text)return [];try{const isolated={...review,rows:[row]};if(!same(attachPdfRoleDate(source,detachPdfRoleDate(source,isolated,attached[0]),attached[0]).rows,[row]))return [];}catch{return [];}end=index+1;}
  else if(!same(original.runs,row.runs)){
   const first=original.runs[0],marker=first&&!first.link&&/^\s*•\s+/u.exec(first.text)?.[0];
   if(row.kind!=="bullet"||!marker||!same([{...first,text:first.text.slice(marker.length)},...original.runs.slice(1)],row.runs))return [];
  }
  if(!Number.isFinite(geom.bbox[3]))return [];
  return [{blockId:node.id,index,end,sourceBaseline:geom.bbox[3],metric:candidate[0]}];
 });
 const gaps:GapProposal[]=[];
 for(let i=1;i<observed.length;i++){
  const a=observed[i-1],b=observed[i],m=a.metric,n=b.metric;
  const ai=metrics.indexOf(m),bi=metrics.indexOf(n);if(a.end+1!==b.index||bi!==ai+1||Math.abs((n.top-m.top)-m.height-n.marginBefore)>.25)continue;
  const sourcePitch=b.sourceBaseline-a.sourceBaseline,candidatePitch=n.baseline-m.baseline;
  const proposed=n.marginBefore+sourcePitch-candidatePitch;
  if(sourcePitch<=0||candidatePitch<=0||proposed<-.05||proposed>80||Math.abs(proposed-n.marginBefore)<.1)continue;
  gaps.push({blockId:b.blockId,sourcePitch,candidatePitch,spaceBefore:round(Math.max(0,proposed))});
 }
 const first=observed[0];let top:TopProposal|undefined;
 if(first?.index===0&&metrics[0]===first.metric){
  const currentTop=design.marginTop??design.margin??16,newTop=currentTop+(first.sourceBaseline-first.metric.baseline)*25.4/72;
  if(Number.isFinite(newTop)&&newTop>=edgeMarginMm.min&&newTop<=edgeMarginMm.max&&Math.abs(newTop-currentTop)>.05)top={marginTopMm:round(newTop),sourceBaseline:first.sourceBaseline,candidateBaseline:first.metric.baseline};
 }
 return {gaps,top};
}
export function applyPdfSpacing(nodes:readonly ResumeNode[],gaps:readonly GapProposal[]):ResumeNode[]{
 const map=new Map(gaps.map(p=>[p.blockId,p.spaceBefore]));return nodes.map(node=>({...node,...(map.has(node.id)?{typography:{...node.typography,spaceBefore:map.get(node.id)}}:{}),...(node.children?{children:applyPdfSpacing(node.children,gaps)}:{})}));
}
