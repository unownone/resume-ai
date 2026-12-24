import {historicalPortableFamilies} from "../packages/fonts/historical.ts";
import type {ImportEvidence} from "../server/import-evidence.ts";
import type {ResumeNode,Typography} from "../packages/domain/types.ts";
import type {PdfFontEvidence} from "./pdf-font-review.ts";
import {classifyPdfSourceRegions} from "./pdf-region-review.ts";
import {proveRepeatedPdfRightCells,type PdfRightCellPair} from "./pdf-right-cell-evidence.ts";
export type TrailingDetailPair=PdfRightCellPair;
type Row=ImportEvidence["rows"][number] & {detail?:{text:string;basis:"separate-right-aligned-cell"}};
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const text=(r:Row)=>r.runs.map(x=>x.text).join("");
const equalPair=(a:TrailingDetailPair,b:TrailingDetailPair)=>a.labelSourceId===b.labelSourceId&&a.detailSourceId===b.detailSourceId&&a.page===b.page&&a.text===b.text;

function inSameRegion(source:PdfFontEvidence,pair:TrailingDetailPair){
 const regions=classifyPdfSourceRegions(source),region=regions?.find(r=>r.page===pair.page);
 if(!region)return false;
 const group=region.mode==="single"?region.main:[region.left,region.right].find(g=>g.includes(pair.labelSourceId));
 if(!group?.includes(pair.labelSourceId)||!group.includes(pair.detailSourceId))return false;
 const page=source.pages.find(p=>p.page===pair.page)!;
 const rows=page.rows.filter(r=>group.includes(r.sourceId)),detail=rows.find(r=>r.sourceId===pair.detailSourceId);
 if(!detail||!rows.length)return false;
 // The detail is at the proven stream's right boundary, not an adjacent
 // column heading or a mid-body text fragment.
 return Math.max(...rows.map(r=>r.bbox[2]))-detail.bbox[2]<=.75;
}
export function proposePdfTrailingDetails(source:PdfFontEvidence,review:ImportEvidence):TrailingDetailPair[]{
 if(review.format!=="pdf")return [];
 const raw=source.evidence.rows;
 return proveRepeatedPdfRightCells(source).flatMap(p=>{
  if(!inSameRegion(source,p))return [];
  const i=review.rows.findIndex(r=>r.sourceId===p.labelSourceId),label=review.rows[i] as Row|undefined,detail=review.rows[i+1] as Row|undefined;
  const old=raw.find(r=>r.sourceId===p.labelSourceId),oldDetail=raw.find(r=>r.sourceId===p.detailSourceId);
  if(!label||!detail||!old||!oldDetail||label.kind!=="paragraph"||detail.kind!=="paragraph"||label.date||detail.date||label.detail||detail.detail||
   detail.sourceId!==p.detailSourceId||label.page!==p.page||detail.page!==p.page||
   !same(label.runs,old.runs)||!same(detail.runs,oldDetail.runs)||label.observedFont!==old.observedFont||detail.observedFont!==oldDetail.observedFont)return [];
  return [{labelSourceId:p.labelSourceId,detailSourceId:p.detailSourceId,page:p.page,text:p.text}];
 });
}
export function attachPdfTrailingDetail(source:PdfFontEvidence,review:ImportEvidence,pair:TrailingDetailPair):ImportEvidence{
 const verified=proposePdfTrailingDetails(source,review).find(p=>equalPair(p,pair));
 if(!verified)throw Error("Review an unchanged independently repeated right cell before attaching.");
 return {...review,rows:review.rows.filter(r=>r.sourceId!==pair.detailSourceId).map(r=>r.sourceId===pair.labelSourceId?
  {...r,detail:{text:verified.text,basis:"separate-right-aligned-cell" as const}}:r)};
}
export function detachPdfTrailingDetail(source:PdfFontEvidence,review:ImportEvidence,pair:TrailingDetailPair):ImportEvidence{
 const original=source.evidence.rows.find(r=>r.sourceId===pair.labelSourceId),cell=source.evidence.rows.find(r=>r.sourceId===pair.detailSourceId);
 const current=review.rows.find(r=>r.sourceId===pair.labelSourceId) as Row|undefined;
 if(!original||!cell||!current||current.kind!=="paragraph"||current.date||current.detail?.basis!=="separate-right-aligned-cell"||
  current.detail.text!==pair.text||text(cell)!==pair.text||current.page!==pair.page||cell.page!==pair.page||
  review.rows.some(r=>r.sourceId===pair.detailSourceId)||!same(current.runs,original.runs)||current.observedFont!==original.observedFont||
  !proveRepeatedPdfRightCells(source).some(p=>equalPair(p,pair))||!inSameRegion(source,pair))throw Error("Attached detail no longer matches exact source.");
 return {...review,rows:review.rows.flatMap(r=>r===current?[original,cell]:[r])};
}
export type TrailingDetailTypographyProposal={sourceId:string;blockId:string;page:number;typography:Pick<Typography,"font"|"size"|"weight"|"italic"|"color">;titleTypography:Pick<Typography,"font"|"size"|"weight"|"italic"|"color">};
const flat=(nodes:readonly ResumeNode[]):ResumeNode[]=>nodes.flatMap(n=>[n,...flat(n.children??[])]);
export function proposePdfTrailingDetailTypography(source:PdfFontEvidence,review:ImportEvidence,refs:readonly {sourceId:string;blockId:string;page?:number}[],nodes:readonly ResumeNode[],pairs:readonly TrailingDetailPair[],explicitHistoricalFamily?:string):TrailingDetailTypographyProposal[]{
 // Both original source cells have independently verified canonical face,
 // size and ink. A separate explicit historical choice can be transported
 // to each compatible reviewed face; this does not assert missing resource
 // version evidence, and cannot alter a different family's font or style.
 const historical=explicitHistoricalFamily&&historicalPortableFamilies[explicitHistoricalFamily];
 const reviewedFace=<T extends {font:string;weight:number;italic:boolean}>(face:T):T=>historical&&historical.fontFamily===face.font&&historical.faces.some(f=>f.weight===face.weight&&(f.style==="italic")===face.italic)?{...face,font:explicitHistoricalFamily!}:face;
 const byId=new Map(flat(nodes).map(n=>[n.id,n])),proofs=proveRepeatedPdfRightCells(source);
 return pairs.flatMap(pair=>{
  const proof=proofs.find(p=>equalPair(p,pair)),row=review.rows.find(r=>r.sourceId===pair.labelSourceId) as Row|undefined;
  const matched=refs.filter(r=>r.sourceId===pair.labelSourceId&&r.page===pair.page);
  if(!proof||!row||matched.length!==1||refs.some(r=>r.sourceId===pair.detailSourceId)||pairs.filter(p=>p.labelSourceId===pair.labelSourceId||p.detailSourceId===pair.detailSourceId).length!==1)return [];
  const node=byId.get(matched[0].blockId);
  if(!node||node.hidden||node.type!=="paragraph"||node.children?.length||node.text!==text(row)||node.trailingDetail?.text!==pair.text||node.trailingDetail.href||node.dates)return [];
  try{const isolated={...review,rows:[row]},restored=detachPdfTrailingDetail(source,isolated,pair);if(!same(attachPdfTrailingDetail(source,restored,pair).rows,isolated.rows))return [];}catch{return [];}
  return [{sourceId:pair.labelSourceId,blockId:node.id,page:pair.page,typography:{...reviewedFace(proof.detailFace),size:proof.sizePt,...(proof.detailColor?{color:proof.detailColor}:{})},
    titleTypography:{...reviewedFace(proof.labelFace),size:proof.sizePt,...(proof.labelColor?{color:proof.labelColor}:{})}}];
 });
}

export function applyPdfTrailingDetailTypography(nodes:readonly ResumeNode[],proposals:readonly TrailingDetailTypographyProposal[]):ResumeNode[]{
 const byId=new Map(proposals.map(p=>[p.blockId,p]));
 return nodes.map(n=>{const p=byId.get(n.id);return {...n,...(p&&n.trailingDetail?{
  typography:{...n.typography,...p.titleTypography},trailingDetail:{...n.trailingDetail,typography:{...n.trailingDetail.typography,...p.typography}},
 }:{}),...(n.children?{children:applyPdfTrailingDetailTypography(n.children,proposals)}:{})};});
}

/** The title remains independently eligible for font/color review after a
 * detail attachment only when the exact reversible source pair still exists. */
export function verifiedPdfDetailReplay(source:PdfFontEvidence,review:ImportEvidence,row:Row,
 refs:readonly {sourceId:string;blockId:string;page?:number}[],pairs:readonly TrailingDetailPair[]):boolean{
 if(!row.detail||row.kind!=="paragraph"||row.date)return false;
 const matches=pairs.filter(p=>p.labelSourceId===row.sourceId),pair=matches[0];
 if(matches.length!==1||pair.page!==row.page||pair.text!==row.detail.text||
   pairs.filter(p=>p.detailSourceId===pair.detailSourceId).length!==1||refs.some(p=>p.sourceId===pair.detailSourceId)||
   review.rows.some(r=>r.sourceId===pair.detailSourceId))return false;
 try{
  const isolated={...review,rows:[row]},restored=detachPdfTrailingDetail(source,isolated,pair);
  return same(attachPdfTrailingDetail(source,restored,pair).rows,[row]);
 }catch{return false;}
}
