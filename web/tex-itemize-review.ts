import {matchesReviewedTexSourceFace} from "./historical-font-review.ts";
import {stageImport,type ImportEvidence} from "../server/import-evidence.ts";
import type {ResumeNode} from "../packages/domain/types.ts";
import type {TexItemizeGeometry} from "../packages/latex/static-typography.ts";
import type {TexTypographySource} from "./tex-typography-review.ts";
type Ref={sourceId:string;blockId:string;page?:number};
type Source=Omit<TexTypographySource,"evidence">&{evidence:ImportEvidence|null};
export type TexItemizeProposal=TexItemizeGeometry & {listId:string;blockIds:string[];sourceIds:string[]};
export type TexItemizeMarkerMeasure={listId:string;font:string;sizePt:number;weight:number;italic:boolean;glyph:string;widthPt:number};
export type TexItemizeMeasuredProposal=TexItemizeProposal & {markerInset:number;indent:number};
const equal=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const shape=(nodes:readonly ResumeNode[]):unknown=>nodes.map(n=>({id:n.id,type:n.type,kind:n.kind,text:n.text,richText:n.richText,dates:n.dates,detail:n.trailingDetail,hidden:!!n.hidden,children:shape(n.children??[])}));

/** Exact unchanged source, full list membership, and independently accepted
 * regular source face/size. Geometry remains provisional until the actual
 * selected marker glyph has been measured; no partial list applies. */
export function proposeTexItemizeGeometry(source:Source,review:ImportEvidence,refs:readonly Ref[],children:readonly ResumeNode[],approvedHistoricalAlias?:string):TexItemizeProposal[]{
 if(!source.evidence||review.format!=="latex"||!equal(source.evidence,review))return [];
 const staged=stageImport(review);
 const clean=(r:readonly Ref[])=>r.map(({sourceId,blockId,page})=>({sourceId,blockId,page}));
 if(!equal(shape(staged.children),shape(children))||!equal(clean(staged.provenance),clean(refs)))return [];
 const byBlock=new Map(refs.map(r=>[r.blockId,r.sourceId])),result:TexItemizeProposal[]=[];
 function walk(nodes:readonly ResumeNode[]){
  for(const node of nodes){
   if(node.type==="list"&&!node.hidden&&!node.listStyle&&node.children?.length&&node.children.every(x=>x.type==="bullet"&&!x.hidden&&!x.listStyle&&!x.children?.length)){
    const rows=node.children.map(n=>{const sourceId=byBlock.get(n.id),proof=sourceId&&source.sourceTypography[sourceId]?.itemize;
     const t=n.typography;if(!sourceId||!proof||!t?.font||!matchesReviewedTexSourceFace(proof.font,t.font,proof.weight,proof.italic,approvedHistoricalAlias)||t.size!==proof.sizePt||t.weight!==400||t.italic!==false||
      (t.letterSpacing??0)!==0||t.underline||t.strike||(proof.color!==undefined&&(!/^#[0-9a-f]{6}$/iu.test(proof.color)||t.color!==proof.color))||!Number.isFinite(proof.bodyIndentPt)||!Number.isFinite(proof.labelGapPt)||proof.bodyIndentPt<=proof.labelGapPt)return;
     return {sourceId,blockId:n.id,proof:{...proof,font:t.font}};
    });
    const first=rows[0];
    if(first&&rows.every(x=>x&&equal(x.proof,first.proof)))result.push({...first.proof,listId:node.id,blockIds:rows.map(x=>x!.blockId),sourceIds:rows.map(x=>x!.sourceId)});
   }
   if(node.children)walk(node.children);
  }
 }
 walk(children);return result;
}

/** Physical body indentation minus independently measured actual glyph
 * advance and authored default label separation. Reject overlap, unsupported
 * face/size, negative offsets or changed model rather than clamp/scale. */
export function measureTexItemizeGeometry(proposals:readonly TexItemizeProposal[],measurements:readonly TexItemizeMarkerMeasure[]):TexItemizeMeasuredProposal[]{
 return proposals.flatMap(p=>{
  const measured=measurements.filter(m=>m.listId===p.listId);
  if(measured.length!==1)return [];
  const m=measured[0];
  if(m.font!==p.font||m.sizePt!==p.sizePt||m.weight!==p.weight||m.italic!==p.italic||m.glyph!=="•"||
     !Number.isFinite(m.widthPt)||m.widthPt<=0||m.widthPt>p.sizePt*1.5)return [];
  const markerInset=p.bodyIndentPt-p.labelGapPt-m.widthPt,indent=p.bodyIndentPt/p.sizePt;
  if(markerInset<0||markerInset>30||indent<.3||indent>8)return [];
  const round=(n:number)=>Math.round(n*10000)/10000;
  return [{...p,markerInset:round(markerInset),indent:round(indent)}];
 });
}
