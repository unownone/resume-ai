import {continuationSourceIds} from "./pdf-continuation-review.ts";
import {verifiedPdfDetailReplay,type TrailingDetailPair} from "./pdf-trailing-detail-review.ts";
import type {ResumeNode} from "../packages/domain/types.ts";
import type {ImportEvidence} from "../server/import-evidence.ts";
import type {PdfEvidence} from "./pdf-import-evidence.ts";
import {proposePdfRunColors} from "./pdf-run-color-review.ts";
import {exactSourceTextColors,exactSpanColor} from "./pdf-source-link-color.ts";
import {attachPdfContinuation,detachPdfContinuation,groupedPdfBullet,type ContinuationPair} from "./pdf-continuation-review.ts";
import {attachPdfRoleDate,detachPdfRoleDate,type DatePair} from "./pdf-role-date-review.ts";
import {exactBundledPdfFace} from "./pdf-font-review.ts";
type ColorProposal={sourceId:string;blockId:string;page:number;color:string;markerColor?:string};
const rowText=(row:ImportEvidence["rows"][number])=>row.runs.map(run=>run.text).join("");
/** Apply a uniform color only to a uniquely mapped, unchanged source row, with independent exact evidence for every inheriting descendant. */
export function proposePdfColors(source:PdfEvidence,review:ImportEvidence,provenance:readonly {sourceId:string;blockId:string;page?:number}[],nodes:readonly ResumeNode[],continuations:readonly ContinuationPair[]=[],datePairs:readonly DatePair[]=[],mixedRunColorsAccepted=false,detailPairs:readonly TrailingDetailPair[]=[]):ColorProposal[]{
 if(!source.visualEvidence||review.format!=="pdf")return [];
 const byId=new Map<string,ResumeNode>();
 function visit(items:readonly ResumeNode[]){for(const item of items){byId.set(item.id,item);visit(item.children??[]);}}
 visit(nodes);
 const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
 function colorFor(id:string,skip=0){
   const original=source.evidence.rows.find(r=>r.sourceId===id),colors=exactSourceTextColors(source,id);
   return original&&colors?exactSpanColor(rowText(original),colors,skip):undefined;
 }
 const proposals=review.rows.flatMap(row=>{
   const original=source.evidence.rows.find(r=>r.sourceId===row.sourceId);
   if(!original||!row.page||row.page!==original.page||review.rows.filter(r=>r.sourceId===row.sourceId).length!==1)return [];
   const grouped=row.kind==="bullet"?groupedPdfBullet(original):undefined;
   if(row.kind==="bullet"&&!grouped)return [];
   const prefix=grouped?rowText(original).length-rowText(grouped).length:0;
   const color=colorFor(row.sourceId,prefix);if(!color)return [];
   const originalGlyphs=prefix?exactSourceTextColors(source,row.sourceId):undefined;
   const markerColor=originalGlyphs?exactSpanColor(rowText(original),originalGlyphs,0,prefix):undefined;
   const mapping=provenance.filter(p=>p.sourceId===row.sourceId&&p.page===row.page);
   if(mapping.length!==1||provenance.filter(p=>p.blockId===mapping[0].blockId).length!==1)return [];
   const node=byId.get(mapping[0].blockId);
   if(!node||node.hidden||node.text!==rowText(row)||node.dates!==row.date?.text||node.trailingDetail?.text!==row.detail?.text||node.trailingDetail?.href||(row.detail&&node.type!=="paragraph"))return [];
   if(row.detail&&!verifiedPdfDetailReplay(source,review,row,provenance,detailPairs))return [];
   if(row.date){
     const pairs=datePairs.filter(p=>p.roleSourceId===row.sourceId),pair=pairs[0];
     if(pairs.length!==1||colorFor(pair.dateSourceId)!==color||row.kind!=="role"||node.type!=="role"||pair.page!==row.page||review.rows.some(r=>r.sourceId===pair.dateSourceId)||provenance.some(p=>p.sourceId===pair.dateSourceId)||datePairs.filter(p=>p.dateSourceId===pair.dateSourceId).length!==1)return [];
     try{const isolated={...review,rows:[row]};if(!same(attachPdfRoleDate(source,detachPdfRoleDate(source,isolated,pair),pair).rows,[row]))return [];}catch{return [];}
   }
   if(row.kind==="bullet"&&node.type!=="bullet")return [];
   if(!same(row.runs,original.runs)&&!(grouped&&same(row.runs,grouped.runs))){
     const pairs=continuations.filter(p=>continuationSourceIds(p).includes(row.sourceId)),pair=pairs[0];
     if(pairs.length!==1||pair.firstSourceId!==row.sourceId||pair.page!==row.page||row.date||
       continuationSourceIds(pair).slice(1).some(id=>continuations.filter(p=>continuationSourceIds(p).includes(id)).length!==1)||
       continuationSourceIds(pair).slice(1).some(id=>review.rows.some(r=>r.sourceId===id)||provenance.some(p=>p.sourceId===id))||continuationSourceIds(pair).slice(1).some(id=>colorFor(id)!==color))return [];
     try{const isolated={...review,rows:[row]};if(!same(attachPdfContinuation(source,detachPdfContinuation(source,isolated,pair),pair).rows,[row]))return [];}catch{return [];}
   }
   return [{sourceId:row.sourceId,blockId:node.id,page:row.page,color,...(markerColor&&markerColor!==color?{markerColor}:{})}];
 });
 const verified=new Set(proposals.map(p=>p.blockId));
 if(mixedRunColorsAccepted)for(const p of proposePdfRunColors(source,review,provenance,nodes,continuations,datePairs)){
   const node=byId.get(p.blockId);
   // A mixed run proposal covers every visible text glyph, but a bullet's
   // marker and separated date are independent inherited ink. Only count a
   // bullet when its literal marker also has an exact accepted color.
   if(node&&!node.dates&&!node.trailingDetail&&(node.type!=="bullet"||p.markerColor))verified.add(p.blockId);
 }
 const allExact=(items:readonly ResumeNode[]):boolean=>items.every(node=>node.hidden||(!node.text.trim()||verified.has(node.id))&&allExact(node.children??[]));
 return proposals.filter(p=>{const node=byId.get(p.blockId)!;return node.type!=="section"&&node.type!=="header"||allExact(node.children??[]);});
}
export function applyPdfColors(nodes:readonly ResumeNode[],proposals:readonly ColorProposal[]):ResumeNode[]{
 const map=new Map(proposals.map(p=>[p.blockId,p]));
 return nodes.map(node=>({...node,...(map.has(node.id)?{typography:{...node.typography,color:map.get(node.id)!.color},...(map.get(node.id)!.markerColor?{listStyle:{...node.listStyle,color:map.get(node.id)!.markerColor}}:{})}:{}),
   ...(node.children?{children:applyPdfColors(node.children,proposals)}:{})}));
}
export function pdfFontSuggestion(name:string):{family:string;basis:string}|undefined {
 const face=exactBundledPdfFace(name);
 if(face)return {family:face.font,basis:"Exact local PostScript face name; font version unverified."};
 const clean=name.replace(/^[A-Z]{6}\+/,"").replace(/[\s_-]/g,"").toLowerCase();
 if(/^(?:arial|helvetica|calibri|aptos|lato|roboto|inter|notoSans)/i.test(clean))return {family:"Inter",basis:"Sans-serif substitute by family name only; metrics unverified."};
 if(/^(?:times|cambria|georgia|garamond|sourceSerif)/i.test(clean))return {family:"Source Serif 4",basis:"Serif substitute by family name only; metrics unverified."};
 return undefined;
}
