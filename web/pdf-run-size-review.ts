import type {ResumeNode} from "../packages/domain/types.ts";
import type {ImportEvidence} from "../server/import-evidence.ts";
import {safeInlineSize} from "../packages/domain/rich-text.ts";
import type {PdfEvidence} from "./pdf-import-evidence.ts";
import {exactBundledPdfFace,exactPdfFaceCoversText} from "./pdf-font-review.ts";
export type RunSizeProposal={sourceId:string;blockId:string;page:number;baseSizePt:number;sizes:{index:number;sizePt:number}[]};
/** Preserve exact independently painted same-baseline source sizes only on
 * unchanged ordinary rows and run boundaries. All visible glyphs must be
 * covered; no inferred font size, resegmented links, or relocated heading. */
export function proposePdfRunSizes(source:PdfEvidence,review:ImportEvidence,provenance:readonly {sourceId:string;blockId:string;page?:number}[],nodes:readonly ResumeNode[]):RunSizeProposal[]{
 if(review.format!=="pdf"||!source.visualEvidence)return [];
 const byId=new Map<string,ResumeNode>();function walk(rows:readonly ResumeNode[]){for(const n of rows){if(n.hidden)continue;byId.set(n.id,n);walk(n.children??[]);}}walk(nodes);
 return review.rows.flatMap(row=>{
   const original=source.evidence.rows.find(r=>r.sourceId===row.sourceId),spans=source.visualEvidence!.rows[row.sourceId];
   if(!original||!spans?.length||!row.page||row.page!==original.page||row.date||JSON.stringify(row.runs)!==JSON.stringify(original.runs)||review.rows.filter(r=>r.sourceId===row.sourceId).length!==1)return [];
   const page=source.pages.find(p=>p.page===row.page),g=page?.rows.find(r=>r.sourceId===row.sourceId);
   if(!page||page.rotation||!g||!g.bbox.every(Number.isFinite))return [];
   const maps=provenance.filter(p=>p.sourceId===row.sourceId&&p.page===row.page),node=maps.length===1?byId.get(maps[0].blockId):undefined;
   const text=row.runs.map(r=>r.text).join(""),runs=node?.richText;
   if(!node||!["paragraph","subtitle","header","section"].includes(node.type)||node.dates||node.trailingDetail||node.children?.length||!runs||runs.length!==row.runs.length||node.text!==text||provenance.filter(p=>p.blockId===node.id).length!==1)return [];
   const sizes=new Array<number|undefined>(text.length);let cursor=0,previousRight=g.bbox[0];
   for(const span of spans){
     const {start,end,bbox}=span,face=span.faceName&&exactBundledPdfFace(span.faceName),sizePt=safeInlineSize(span.sizePt);
     if(!Number.isInteger(start)||!Number.isInteger(end)||start<cursor||end<=start||end>text.length||text.slice(start,end)!==span.text||text.slice(cursor,start).trim())return [];
     if(span.text.trim()){
       if(!face||!exactPdfFaceCoversText(face,span.text)||sizePt===undefined||!Number.isInteger(span.paintIndex)||span.paintIndex!<0||!bbox.every(Number.isFinite)||Math.abs(bbox[3]-g.bbox[3])>.05||bbox[0]<previousRight-.05||bbox[2]>g.bbox[2]+.05||bbox[2]<=bbox[0])return [];
       for(let i=start;i<end;i++)if(/\S/u.test(text[i]))sizes[i]=sizePt;previousRight=bbox[2];
     }
     cursor=end;
   }
   if(text.slice(cursor).trim())return [];
   const result:RunSizeProposal["sizes"]=[];let start=0;
   for(const [index,run] of runs.entries()){
     const expected=row.runs[index],end=start+run.text.length;
     if(run.text!==expected.text||run.href!==expected.link?.href)return [];
     if(run.text.trim()){
       const values=new Set<number>();for(let i=start;i<end;i++)if(/\S/u.test(text[i])){if(sizes[i]===undefined)return [];values.add(sizes[i]!);}
       if(values.size!==1)return [];result.push({index,sizePt:[...values][0]});
     }
     start=end;
   }
   if(new Set(result.map(r=>r.sizePt)).size<2)return [];
   return [{sourceId:row.sourceId,blockId:node.id,page:row.page,baseSizePt:result[0].sizePt,sizes:result}];
 });
}
export function applyPdfRunSizes(nodes:readonly ResumeNode[],proposals:readonly RunSizeProposal[]):ResumeNode[]{
 const map=new Map(proposals.map(p=>[p.blockId,p]));return nodes.map(node=>{const p=map.get(node.id),sizes=new Map(p?.sizes.map(r=>[r.index,r.sizePt]));return {...node,...(p&&node.richText?{typography:{...node.typography,size:p.baseSizePt},richText:node.richText.map((run,i)=>sizes.has(i)?{...run,sizePt:sizes.get(i)}:run)}:{}),...(node.children?{children:applyPdfRunSizes(node.children,proposals)}:{})};});
}
