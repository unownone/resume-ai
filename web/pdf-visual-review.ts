import type {ResumeNode} from "../packages/domain/types.ts";
import type {ImportEvidence} from "../server/import-evidence.ts";
import type {PdfEvidence} from "./pdf-import-evidence.ts";
import {exactBundledPdfFace} from "./pdf-font-review.ts";
type ColorProposal={sourceId:string;blockId:string;page:number;color:string};
const rowText=(row:ImportEvidence["rows"][number])=>row.runs.map(run=>run.text).join("");
/** Apply a uniform color only to a uniquely mapped, unchanged source row, never to an inheriting container. */
export function proposePdfColors(source:PdfEvidence,review:ImportEvidence,provenance:readonly {sourceId:string;blockId:string;page?:number}[],nodes:readonly ResumeNode[]):ColorProposal[]{
 const visual=source.visualEvidence;
 if(!visual||review.format!=="pdf")return [];
 const byId=new Map<string,ResumeNode>();
 function visit(items:readonly ResumeNode[]){for(const item of items){byId.set(item.id,item);visit(item.children??[]);}}
 visit(nodes);
 return review.rows.flatMap(row=>{
   const original=source.evidence.rows.find(r=>r.sourceId===row.sourceId);
   const text=rowText(row);const items=visual.rows[row.sourceId];
   if(!original||!row.page||!items?.length||rowText(original)!==text||row.page!==original.page||row.date)return [];
   const mapping=provenance.filter(p=>p.sourceId===row.sourceId&&p.page===row.page);
   if(mapping.length!==1||provenance.filter(p=>p.blockId===mapping[0].blockId).length!==1)return [];
   const node=byId.get(mapping[0].blockId);
   if(!node||node.dates||node.trailingDetail||((node.type==="section"||node.type==="header")&&node.children?.length))return [];
   let cursor=0;const colors=new Set<string>();
   for(const item of items){
     if(!Number.isInteger(item.start)||!Number.isInteger(item.end)||item.start<cursor||item.end<=item.start||item.end>text.length||
        text.slice(item.start,item.end)!==item.text||text.slice(cursor,item.start).trim())return [];
     if(item.text.trim()){
       if(!item.color||!/^#[0-9a-f]{6}$/i.test(item.color))return [];
       colors.add(item.color.toLowerCase());
     }
     cursor=item.end;
   }
   if(text.slice(cursor).trim()||colors.size!==1)return [];
   return [{sourceId:row.sourceId,blockId:node.id,page:row.page,color:[...colors][0]}];
 });
}
export function applyPdfColors(nodes:readonly ResumeNode[],proposals:readonly ColorProposal[]):ResumeNode[]{
 const map=new Map(proposals.map(p=>[p.blockId,p.color]));
 return nodes.map(node=>({...node,...(map.has(node.id)?{typography:{...node.typography,color:map.get(node.id)!}}:{}),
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
