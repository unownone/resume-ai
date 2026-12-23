import {continuationSourceIds,continuationSeparator} from "./pdf-continuation-review.ts";
import type { ResumeNode,RichTextRun } from "../packages/domain/types.ts";
import type {ImportEvidence} from "../server/import-evidence.ts";
import type {PdfEvidence} from "./pdf-import-evidence.ts";
import {attachPdfContinuation,detachPdfContinuation,groupedPdfBullet,type ContinuationPair} from "./pdf-continuation-review.ts";
import {attachPdfRoleDate,detachPdfRoleDate,type DatePair} from "./pdf-role-date-review.ts";
import {exactSourceTextColors,exactSpanColor} from "./pdf-source-link-color.ts";
type ColoredRun=RichTextRun&{color?:string};
type Proposal={sourceId:string;blockId:string;page:number;colors:{index:number;color:string}[];markerColor?:string};
/** Preserve only exact same run boundaries and source link targets. Unknown
 * glyph/color, changed text, mixed colors within a run or uncertain mapping
 * invalidate the proposal; never split links or invent editable formatting. */
export function proposePdfRunColors(source:PdfEvidence,review:ImportEvidence,provenance:readonly {sourceId:string;blockId:string;page?:number}[],nodes:readonly ResumeNode[],continuations:readonly ContinuationPair[]=[],datePairs:readonly DatePair[]=[]):Proposal[]{
 if(review.format!=="pdf")return [];
 const byId=new Map<string,ResumeNode>();function visit(rows:readonly ResumeNode[]){for(const node of rows){byId.set(node.id,node);visit(node.children??[]);}}visit(nodes);
 return review.rows.flatMap(row=>{
   const original=source.evidence.rows.find(r=>r.sourceId===row.sourceId);
   let glyphs=exactSourceTextColors(source,row.sourceId);
   if(!original||!glyphs||!row.page||row.page!==original.page||review.rows.filter(r=>r.sourceId===row.sourceId).length!==1)return [];
   const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
   const textOf=(r:ImportEvidence["rows"][number])=>r.runs.map(run=>run.text).join("");
   const grouped=row.kind==="bullet"?groupedPdfBullet(original):undefined;
   if(row.kind==="bullet"&&!grouped)return [];
   const base=grouped??original;
   const markerPrefix=grouped?textOf(original).length-textOf(grouped).length:0;
   const markerColor=markerPrefix?exactSpanColor(textOf(original),glyphs,0,markerPrefix):undefined;
   if(grouped)glyphs=glyphs.slice(markerPrefix);
   if(row.date){
     const claims=datePairs.filter(p=>p.roleSourceId===row.sourceId),pair=claims[0];
     if(claims.length!==1||row.kind!=="role"||pair.page!==row.page||review.rows.some(r=>r.sourceId===pair.dateSourceId)||provenance.some(p=>p.sourceId===pair.dateSourceId)||datePairs.filter(p=>p.dateSourceId===pair.dateSourceId).length!==1)return [];
     try{const isolated={...review,rows:[row]};if(!same(attachPdfRoleDate(source,detachPdfRoleDate(source,isolated,pair),pair).rows,[row]))return [];}catch{return [];}
   }
   if(!same(row.runs,base.runs)){
     const claims=continuations.filter(p=>continuationSourceIds(p).includes(row.sourceId)),pair=claims[0];
     if(claims.length!==1||pair.firstSourceId!==row.sourceId||pair.page!==row.page||row.date||
       continuationSourceIds(pair).slice(1).some(id=>continuations.filter(p=>continuationSourceIds(p).includes(id)).length!==1)||continuationSourceIds(pair).slice(1).some(id=>review.rows.some(r=>r.sourceId===id)||provenance.some(p=>p.sourceId===id)))return [];
          try{const isolated={...review,rows:[row]};if(!same(attachPdfContinuation(source,detachPdfContinuation(source,isolated,pair),pair).rows,[row]))return [];}catch{return [];}
     let previous:ImportEvidence["rows"][number]=base;
     for(const id of continuationSourceIds(pair).slice(1)){
       const next=source.evidence.rows.find(r=>r.sourceId===id),nextGlyphs=exactSourceTextColors(source,id);
       if(!next||!nextGlyphs)return [];
       glyphs=[...glyphs,...(continuationSeparator(previous,next)?[undefined]:[]),...nextGlyphs];previous=next;
     }
   }
   const maps=provenance.filter(p=>p.sourceId===row.sourceId&&p.page===row.page);
   const node=maps.length===1?byId.get(maps[0].blockId):undefined;
   const runs=node?.richText,text=row.runs.map(r=>r.text).join("");
   if(!node||node.hidden||node.dates!==row.date?.text||node.trailingDetail||!runs||runs.length!==row.runs.length||node.text!==text||glyphs.length!==text.length||
      provenance.filter(p=>p.blockId===node.id).length!==1||((node.type==="header"||node.type==="section")&&node.children?.length))return [];
   const colors:Proposal["colors"]=[];let start=0;
   for(const [index,run] of runs.entries()){
     const expected=row.runs[index],end=start+run.text.length;
     if(run.text!==expected.text||run.href!==expected.link?.href)return [];
     if(run.text.trim()){
       const color=exactSpanColor(text,glyphs,start,end);
       if(!color)return [];
       colors.push({index,color});
     }
     start=end;
   }
   // Uniform rows already have a separate reviewed typography proposal.
   if(new Set(colors.map(c=>c.color)).size<2)return [];
   return [{sourceId:row.sourceId,blockId:node.id,page:row.page,colors,...(markerColor?{markerColor}:{})}];
 });
}
export function applyPdfRunColors(nodes:readonly ResumeNode[],proposals:readonly Proposal[]):ResumeNode[]{
 const map=new Map(proposals.map(p=>[p.blockId,{colors:new Map(p.colors.map(({index,color})=>[index,color])),markerColor:p.markerColor}]));
 return nodes.map(node=>({...node,...(map.has(node.id)&&node.richText?{richText:node.richText.map((run,i):ColoredRun=>map.get(node.id)!.colors.has(i)?{...run,color:map.get(node.id)!.colors.get(i)}:run),...(map.get(node.id)!.markerColor?{listStyle:{...node.listStyle,color:map.get(node.id)!.markerColor}}:{})}:{}),...(node.children?{children:applyPdfRunColors(node.children,proposals)}:{})}));
}
