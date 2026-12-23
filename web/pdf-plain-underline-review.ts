import type {ResumeNode} from "../packages/domain/types.ts";
import type {ImportEvidence} from "../server/import-evidence.ts";
import type {PdfEvidence} from "./pdf-import-evidence.ts";
import {richTextForNode} from "../packages/domain/rich-text.ts";
export type PlainUnderlineProposal={sourceId:string;blockId:string;start:number;end:number;text:string};
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
export function proposePdfPlainUnderlines(source:PdfEvidence,review:ImportEvidence,refs:readonly {sourceId:string;blockId:string;page?:number}[],children:readonly ResumeNode[]):PlainUnderlineProposal[]{
 if(review.format!=="pdf"||!source.visualEvidence?.plainUnderlines)return [];
 const nodes=new Map<string,ResumeNode>();function walk(ns:readonly ResumeNode[]){for(const n of ns){if(n.hidden)continue;nodes.set(n.id,n);walk(n.children??[]);}}walk(children);
 return review.rows.flatMap(r=>{
  const original=source.evidence.rows.find(o=>o.sourceId===r.sourceId),proof=source.visualEvidence!.plainUnderlines![r.sourceId],mapped=refs.filter(p=>p.sourceId===r.sourceId&&p.page===r.page);
  if(!original||!proof?.length||mapped.length!==1||original.page!==r.page||r.date||r.detail||!same(original.runs,r.runs))return [];
  const n=nodes.get(mapped[0].blockId),text=r.runs.map(v=>v.text).join("");
  if(!n||n.text!==text||n.dates||n.trailingDetail||n.children?.length)return [];
  const spans=richTextForNode(n);let start=0;
  const ranges=spans.map(run=>{const range={run,start,end:start+run.text.length};start=range.end;return range;});
  if(start!==text.length||spans.map(x=>x.text).join("")!==text)return [];
  return proof.flatMap(p=>{
   if(!Number.isInteger(p.start)||!Number.isInteger(p.end)||p.start<0||p.end<=p.start||p.end>text.length||text.slice(p.start,p.end)!==p.text||!p.text.trim()||proof.some(q=>q!==p&&q.start<p.end&&q.end>p.start))return [];
   const covering=ranges.filter(q=>q.start<p.end&&q.end>p.start);
   if(!covering.length||covering.some(q=>q.run.href)||covering.every(q=>q.run.underline))return [];
   return [{sourceId:r.sourceId,blockId:n.id,start:p.start,end:p.end,text:p.text}];
  });
 });
}
export function applyPdfPlainUnderlines(nodes:readonly ResumeNode[],proofs:readonly PlainUnderlineProposal[]):ResumeNode[]{
 return nodes.map(n=>{
  const matches=proofs.filter(p=>p.blockId===n.id&&n.text.slice(p.start,p.end)===p.text);let start=0;
  const richText=matches.length?richTextForNode(n).flatMap(run=>{
   const end=start+run.text.length,points=[start,end,...matches.flatMap(p=>[p.start,p.end]).filter(p=>p>start&&p<end)].sort((a,b)=>a-b);
   const slices=points.slice(1).map((stop,i)=>({...run,text:run.text.slice(points[i]-start,stop-start),...(matches.some(p=>p.start<=points[i]&&p.end>=stop)&&!run.href?{underline:true}:{})}));
   start=end;return slices.filter(x=>x.text);
  }):n.richText;
  return {...n,...(matches.length?{richText}:{}),...(n.children?{children:applyPdfPlainUnderlines(n.children,proofs)}:{})};
 });
}
