import {resolvePdfReviewedFace} from "./historical-font-review.ts";
import type {ResumeNode,ResumeDesign} from "../packages/domain/types.ts";
import type {ImportEvidence} from "../server/import-evidence.ts";
import {exactBundledPdfFace,type PdfFontEvidence} from "./pdf-font-review.ts";
export type DividerProof={blockId:string;sourceId:string;page:number;color:string;widthPt:number;baselineDistancePt:number};
const pt=(mm:number)=>mm*72/25.4;
const round=(n:number)=>Math.round(n*1000)/1000;
/** A bounded proof only, not a renderer instruction: exact visible horizontal
 * full-content-width stroke, independent selected inset and a unique short
 * unchanged bold source row directly preceding the stroke. The relative
 * baseline distance can later be converted to normal-flow paragraph border
 * spacing; no absolute coordinates are persisted. */
export function proposePdfDividers(source:PdfFontEvidence,review:ImportEvidence,provenance:readonly {sourceId:string;blockId:string;page?:number}[],nodes:readonly ResumeNode[],design:Partial<ResumeDesign>):DividerProof[]{
 if(review.format!=="pdf"||!source.visualEvidence||design.layout||!design.paper||design.marginLeft===undefined||design.marginRight===undefined)return [];
 const left=pt(design.marginLeft),rightMargin=pt(design.marginRight);
 if(!Number.isFinite(left)||!Number.isFinite(rightMargin)||left<0||rightMargin<0)return [];
 const expected=design.paper==="Letter"?[612,792]:[210*72/25.4,297*72/25.4];
 const byId=new Map<string,ResumeNode>();function visit(rows:readonly ResumeNode[]){for(const node of rows){if(node.hidden)continue;byId.set(node.id,node);visit(node.children??[]);}}visit(nodes);
 const result:DividerProof[]=[];
 for(const page of source.pages){
   const visual=source.visualEvidence.pages.filter(p=>p.page===page.page);
   if(visual.length!==1||!visual[0].complete||page.rotation||Math.abs(page.widthPt-expected[0])>.25||Math.abs(page.heightPt-expected[1])>.25||source.warnings.some(w=>w.page===page.page&&w.code==="rotated_text_order_unverified"))continue;
   const right=page.widthPt-rightMargin,content=right-left;
   if(content<page.widthPt*.6)continue;
   for(const e of visual[0].elements){
     const [x,y,z,b]=e.bbox,w=e.strokeWidthPt;
     if(e.kind!=="rule"||!w||w<.25||w>3||!e.color||!/^#[0-9a-f]{6}$/iu.test(e.color)||Math.abs(y-b)>.05||Math.abs(x-left)>.5||Math.abs(z-right)>.5)continue;
     const candidate=page.rows.filter(g=>{
       const size=g.measuredSizePt,base=g.bbox[3],distance=y-base;
       return !!size&&size>=6&&size<=24&&g.bbox.every(Number.isFinite)&&Math.abs(g.bbox[0]-left)<=.5&&g.bbox[2]-g.bbox[0]<=content*.55&&distance>=size*.2&&distance<=size*1.25;
     });
     if(candidate.length!==1)continue;
     const geometry=candidate[0],prior=source.evidence.rows.find(r=>r.sourceId===geometry.sourceId&&r.page===page.page);
     const next=page.rows.filter(g=>g.bbox[1]>y&&g.bbox[0]>=left-.5&&g.bbox[0]<=left+30).sort((a,b)=>a.bbox[1]-b.bbox[1])[0];
     if(!prior||!next||next.bbox[1]-y>40||page.rows.some(g=>g!==geometry&&g.bbox[1]<y&&g.bbox[3]>geometry.bbox[3]+.5))continue;
     const name=source.observedFaceNames?.[prior.sourceId]??prior.observedFont;
     const selected=review.rows.filter(r=>r.sourceId===prior.sourceId&&r.page===page.page),mapped=provenance.filter(p=>p.sourceId===prior.sourceId&&p.page===page.page);
     const node=mapped.length===1?byId.get(mapped[0].blockId):undefined;
     const face=resolvePdfReviewedFace(source,[prior.sourceId],name,node?.typography?.font);
     if(!face||face.weight<600||face.italic)continue;
     const text=prior.runs.map(r=>r.text).join("");
     if(selected.length!==1||selected[0].date||JSON.stringify(selected[0].runs)!==JSON.stringify(prior.runs)||prior.runs.some(r=>r.link)||
       !node||!['paragraph','section','header','subtitle'].includes(node.type)||node.text!==text||node.dates||node.trailingDetail||node.typography?.font!==face.font||node.typography.weight!==face.weight||node.typography.size!==geometry.measuredSizePt||provenance.filter(p=>p.blockId===node.id).length!==1)continue;
     // Any additional graphic in the same thin band makes the stroke ambiguous.
     if(visual[0].elements.some(other=>other!==e&&other.bbox[0]<z&&other.bbox[2]>x&&other.bbox[1]<=y+2&&other.bbox[3]>=y-2))continue;
     result.push({blockId:node.id,sourceId:prior.sourceId,page:page.page,color:e.color.toLowerCase(),widthPt:round(w),baselineDistancePt:round(y-geometry.bbox[3])});
   }
 }
 return result.filter(x=>result.filter(y=>y.blockId===x.blockId).length===1);
}

import type {ParagraphDivider} from "../packages/domain/types.ts";
import type {ParagraphMetric} from "./Preview.tsx";
export type MeasuredDivider=DividerProof&{divider:ParagraphDivider};
/** Convert the proven relative source baseline distance to the actual candidate
 * paragraph linebox. The requested physical gap cannot be negative or exceed
 * the bounded style token. Never compress text or guess a candidate baseline. */
export function measurePdfDividers(proofs:readonly DividerProof[],metrics:readonly ParagraphMetric[]):MeasuredDivider[]{
 return proofs.flatMap(proof=>{
   const rows=metrics.filter(m=>m.id===proof.blockId);if(rows.length!==1)return [];
   const m=rows[0],bottom=m.top+m.height,below=bottom-m.baseline;
   if(![m.top,m.height,m.baseline,below].every(Number.isFinite)||m.height<=0||m.baseline<=m.top||below<0||below>24)return [];
   const gap=proof.baselineDistancePt-below-proof.widthPt/2;
   if(gap<0||gap>24)return [];
   return [{...proof,divider:{color:proof.color,widthPt:proof.widthPt,gapPt:round(gap)}}];
 });
}
export function applyPdfDividers(nodes:readonly ResumeNode[],measured:readonly MeasuredDivider[]):ResumeNode[]{
 const map=new Map(measured.map(p=>[p.blockId,p.divider]));return nodes.map(node=>({...node,...(map.has(node.id)?{dividerAfter:map.get(node.id)!}:{}),...(node.children?{children:applyPdfDividers(node.children,measured)}:{})}));
}
