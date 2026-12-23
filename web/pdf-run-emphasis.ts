import type {ResumeNode} from "../packages/domain/types.ts";
import type {ImportEvidence} from "../server/import-evidence.ts";
import type {PdfEvidence} from "./pdf-import-evidence.ts";
import {exactBundledPdfFace,exactPdfFaceCoversText} from "./pdf-font-review.ts";
type Marks={index:number;bold?:true;italic?:true};
export type PdfRunProposal={sourceId:string;blockId:string;page:number;font:string;marks:Marks[]};
/** Only unchanged source rows with exact item spans and fully covered visible
 * runs can use editable bold/italic. No resegmentation, URL/style changes,
 * or unsupported per-run families/weights are inferred. */
export function proposePdfRunEmphasis(source:PdfEvidence,review:ImportEvidence,provenance:readonly {sourceId:string;blockId:string;page?:number}[],nodes:readonly ResumeNode[]):PdfRunProposal[]{
 if(!source.visualEvidence||review.format!=="pdf")return [];
 const byId=new Map<string,ResumeNode>();const visit=(items:readonly ResumeNode[])=>{for(const node of items){byId.set(node.id,node);visit(node.children??[]);}};visit(nodes);
 return review.rows.flatMap(row=>{
   const original=source.evidence.rows.find(r=>r.sourceId===row.sourceId);
   const spans=source.visualEvidence!.rows[row.sourceId],text=row.runs.map(r=>r.text).join("");
   if(!original||!row.page||!spans?.length||row.date||row.page!==original.page||JSON.stringify(row.runs)!==JSON.stringify(original.runs))return [];
   const p=provenance.filter(p=>p.sourceId===row.sourceId&&p.page===row.page);
   if(p.length!==1||provenance.filter(other=>other.blockId===p[0].blockId).length!==1)return [];
   const node=byId.get(p[0].blockId);
   const runs=node?.richText;
   if(!node||node.hidden||node.dates||node.trailingDetail||((node.type==="section"||node.type==="header")&&node.children?.length)||!runs||runs.length!==row.runs.length||runs.map(r=>r.text).join("")!==text)return [];
   const faces=new Array<string|undefined>(text.length);let cursor=0;
   for(const span of spans){
     if(!Number.isInteger(span.start)||!Number.isInteger(span.end)||span.start<cursor||span.end<=span.start||span.end>text.length||
        text.slice(span.start,span.end)!==span.text||text.slice(cursor,span.start).trim())return [];
     if(span.text.trim()){
       const face=span.faceName&&exactBundledPdfFace(span.faceName);
       if(!face||!exactPdfFaceCoversText(face,span.text)||![400,700].includes(face.weight))return [];
       const key=[face.font,face.weight,face.italic].join("|");
       for(let i=span.start;i<span.end;i++)if(/\S/u.test(text[i]))faces[i]=key;
     }
     cursor=span.end;
   }
   if(text.slice(cursor).trim())return [];
   const marks:Marks[]=[];const styles=new Set<string>();const families=new Set<string>();let start=0;
   for(const [index,run] of runs.entries()){
     if(run.text!==row.runs[index].text)return [];
     if(run.text.trim()){
       const covered=new Set<string>();
       for(let i=start;i<start+run.text.length;i++)if(/\S/u.test(text[i])){if(!faces[i])return [];covered.add(faces[i]!);}
       if(covered.size!==1)return [];
       const [family,weight,italic]=[...covered][0].split("|");
       families.add(family);styles.add(weight+"|"+italic);
       if(weight==="700"||italic==="true")marks.push({index,...(weight==="700"?{bold:true as const}:{}),...(italic==="true"?{italic:true as const}:{})});
     }
     start+=run.text.length;
   }
   // For a mixed-family row, boolean emphasis does not establish the correct
   // width, so keep the source observations but don't guess a mapping.
   if(styles.size<2||families.size!==1||!marks.length)return [];
   return [{sourceId:row.sourceId,blockId:node.id,page:row.page,font:[...families][0],marks}];
 });
}
export function applyPdfRunEmphasis(nodes:readonly ResumeNode[],proposals:readonly PdfRunProposal[]):ResumeNode[]{
 const map=new Map(proposals.map(p=>[p.blockId,p]));
 return nodes.map(node=>{const proposal=map.get(node.id),marks=new Map(proposal?.marks.map(({index,...m})=>[index,m]));return {...node,...(proposal&&node.richText?{typography:{...node.typography,font:proposal.font,weight:400,italic:false},richText:node.richText.map((run,i)=>({...run,...marks.get(i)}))}:{}),
 ...(node.children?{children:applyPdfRunEmphasis(node.children,proposals)}:{})};});
}
