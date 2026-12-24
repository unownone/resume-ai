import type {ResumeNode} from "../packages/domain/types.ts";
import type {ImportEvidence} from "../server/import-evidence.ts";
import type {PdfEvidence} from "./pdf-import-evidence.ts";
import {historicalPortableFamilies} from "../packages/fonts/historical.ts";
import {exactBundledPdfFace} from "./pdf-font-review.ts";
import {proposePdfRunEmphasis,type PdfRunProposal} from "./pdf-run-emphasis.ts";
import {proposePdfRunSizes,type RunSizeProposal} from "./pdf-run-size-review.ts";
type Ref={sourceId:string;blockId:string;page?:number};
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
/** Transport only an explicit, independently reviewed historical family choice
 * onto verified mixed mark or size rows. This is not version evidence for any
 * mixed resource and does not authorize exact source geometry. */
export function applyExplicitHistoricalMixedRows(source:PdfEvidence,review:ImportEvidence,refs:readonly Ref[],proof:readonly ResumeNode[],styled:readonly ResumeNode[],emphasis:readonly PdfRunProposal[],sizes:readonly RunSizeProposal[],alias:string|undefined):ResumeNode[]{
 const family=alias&&historicalPortableFamilies[alias];if(!family)return [...styled];
 const validEmphasis=proposePdfRunEmphasis(source,review,refs,proof).filter(p=>emphasis.some(e=>same(e,p)));
 const validSizes=proposePdfRunSizes(source,review,refs,proof).filter(p=>sizes.some(e=>same(e,p)));
 const approved=new Map([...validEmphasis,...validSizes].map(p=>[p.blockId,p.sourceId]));
 const selected=(n:ResumeNode)=>{
  const id=approved.get(n.id),row=review.rows.find(r=>r.sourceId===id),spans=id&&source.visualEvidence?.rows[id],runs=n.richText;
  if(!row||!spans||!runs||n.hidden||n.children?.length||n.dates||n.trailingDetail||
     !n.typography?.font||![family.fontFamily,alias].includes(n.typography.font)||
     ![400,700].includes(n.typography.weight??0)||typeof n.typography.italic!=="boolean"||n.text!==row.runs.map(r=>r.text).join("")||
     !same(runs.map(r=>[r.text,r.href]),row.runs.map(r=>[r.text,r.link?.href])))return false;
  const sizeProof=validSizes.find(p=>p.blockId===n.id);
  if(sizeProof&&(n.typography?.size!==sizeProof.baseSizePt||sizeProof.sizes.some(({index,sizePt})=>runs[index]?.sizePt!==sizePt)))return false;
  let index=0;const actual=new Array<string|undefined>(n.text.length);
  for(const run of runs){
   const weight=run.bold?700:n.typography?.weight??400,italic=!!(run.italic||n.typography?.italic);
   if(run.text.trim()&&!family.faces.some(f=>f.weight===weight&&(f.style==="italic")===italic))return false;
   for(let j=0;j<run.text.length;j++)if(/\S/u.test(run.text[j]))actual[index+j]=weight+"|"+italic;
   index+=run.text.length;
  }
  if(index!==n.text.length)return false;
  const covered=new Set<number>();
  for(const span of spans){
   if(!span.text.trim())continue;
   const face=span.faceName&&exactBundledPdfFace(span.faceName);
   if(!face||face.font!==family.fontFamily||!family.faces.some(f=>f.weight===face.weight&&(f.style==="italic")===face.italic)||
      !Number.isInteger(span.start)||!Number.isInteger(span.end)||n.text.slice(span.start,span.end)!==span.text)return false;
   for(let j=span.start;j<span.end;j++)if(/\S/u.test(n.text[j])){
    if(covered.has(j)||actual[j]!==face.weight+"|"+face.italic)return false;covered.add(j);
   }
  }
  return actual.every((v,i)=>!v||covered.has(i));
 };
 const walk=(nodes:readonly ResumeNode[]):ResumeNode[]=>nodes.map(n=>({...n,...(selected(n)?{typography:{...n.typography,font:alias}}:{}),...(n.children?{children:walk(n.children)}:{})}));
 return walk(styled);
}
