import {resolvePdfReviewedFace} from "./historical-font-review.ts";
import {continuationSourceIds} from "./pdf-continuation-review.ts";
import type { ResumeNode } from "../packages/domain/types.ts";
import type { ImportEvidence } from "../server/import-evidence.ts";
import type { PdfFontEvidence } from "./pdf-font-review.ts";
import { exactBundledPdfFace } from "./pdf-font-review.ts";
import { attachPdfContinuation, detachPdfContinuation, proposePdfContinuations, groupedPdfBullet, type ContinuationPair } from "./pdf-continuation-review.ts";
import { classifyPdfSourceRegions } from "./pdf-region-review.ts";
type Row=ImportEvidence["rows"][number];
const text=(r:Row)=>r.runs.map(x=>x.text).join("");
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const median=(a:readonly number[])=>[...a].sort((x,y)=>x-y)[Math.floor(a.length/2)];
export type GapProof={medianEm:number;minEm:number;maxEm:number;count:number;valuesEm:readonly number[]};

/** Every interior body whitespace must have an independently matched
 * glyph/TJ width. The literal bullet marker and its following separator
 * are excluded, as are row-leading/trailing blank characters. */
export function exactPdfWordAdvances(source:PdfFontEvidence,id:string):GapProof|undefined{
 const row=source.evidence.rows.find(r=>r.sourceId===id),items=source.visualEvidence?.rows[id];
 if(!row||!items?.length)return;
 const raw=text(row),prefix=groupedPdfBullet(row),skip=prefix?raw.length-text(prefix).length:0;
 const wanted:number[]=[];for(let i=skip+1;i<raw.length-1;i++)if(raw[i]===" "&&!/\s/u.test(raw[i-1])&&!/\s/u.test(raw[i+1]))wanted.push(i);
 if(wanted.length<3)return;
 let cursor=0;const actual=new Map<number,number>();
 for(const s of items){
  if(!Number.isInteger(s.start)||!Number.isInteger(s.end)||s.start<cursor||s.end<=s.start||s.end>raw.length||
    raw.slice(s.start,s.end)!==s.text||raw.slice(cursor,s.start).trim())return;
  cursor=s.end;
  for(const a of s.wordAdvances??[]){
   if(!Number.isInteger(a.offset)||a.offset<=s.start||a.offset>=s.end-1||raw[a.offset]!==" "||
      /\s/u.test(raw[a.offset-1])||/\s/u.test(raw[a.offset+1])||!Number.isFinite(a.em)||a.em<.15||a.em>.65||actual.has(a.offset))return;
   if(a.offset>=skip)actual.set(a.offset,a.em);
  }
 }
 if(raw.slice(cursor).trim()||actual.size!==wanted.length||wanted.some(i=>!actual.has(i)))return;
 const values=wanted.map(i=>actual.get(i)!);
 return {medianEm:median(values),minEm:Math.min(...values),maxEm:Math.max(...values),count:values.length,valuesEm:values};
}
export type PdfJustificationProposal={sourceId:string;blockId:string;page:number;firstSpaceEm:number;lastSpaceEm:number;rightEdgePt:number};
const flat=(nodes:readonly ResumeNode[]):ResumeNode[]=>nodes.flatMap(n=>[n,...flat(n.children??[])]);

/** A repeated source adjustment, not a wide sentence space or a dispersed
 * pattern. Every value is already an exact lexical glyph/TJ witness within
 * [.15,.65]em. The same majority must be shifted in the median's direction
 * and the observed values must separately cluster near that median. */
function concentratedAdjustedGaps(line:GapProof,normal:GapProof):boolean{
 const delta=line.medianEm-normal.medianEm;
 if(Math.abs(delta)<.04)return false;
 const direction=Math.sign(delta),shift=Math.max(.012,normal.medianEm*.05),required=Math.ceil(line.count*.7);
 if(line.valuesEm.length!==line.count)return false;
 const shifted=line.valuesEm.filter(v=>direction*(v-normal.medianEm)>=shift).length;
 const clustered=line.valuesEm.filter(v=>Math.abs(v-line.medianEm)<=.015).length;
 return shifted>=required&&clustered>=required;
}

/** Opt-in only for an exact joined paragraph with normal final-line
 * advances, a shorter final line, and repeated independent same-region
 * nonfinal edges with substantially adjusted word advances. No inferred
 * source style from proximity to one right margin, or a single wide blank. */
export function proposePdfJustification(source:PdfFontEvidence,review:ImportEvidence,refs:readonly {sourceId:string;blockId:string;page?:number}[],nodes:readonly ResumeNode[],pairs:readonly ContinuationPair[]):PdfJustificationProposal[]{
 if(review.format!=="pdf"||!source.visualEvidence||!source.observedFaceNames)return [];
 const regions=classifyPdfSourceRegions(source);if(!regions)return [];
 const original=source.evidence;
 function proof(pair:ContinuationPair){
  const page=source.pages.find(p=>p.page===pair.page&&!p.rotation),region=regions!.find(r=>r.page===pair.page);
  if(!page||!region)return;
  const group=region.mode==="single"?region.main:[region.left,region.right].find(ids=>ids.includes(pair.firstSourceId));
  const ids=continuationSourceIds(pair);
  if(!group||ids.some(id=>!group.includes(id)))return;
  const rows=page.rows.filter(r=>group.includes(r.sourceId)),geometry=ids.map(id=>rows.find(r=>r.sourceId===id)),a=geometry[0],last=geometry.at(-1),size=a?.measuredSizePt,face=source.observedFaceNames![ids[0]];
  if(!a||!last||!size||!face||!exactBundledPdfFace(face)||geometry.some(r=>!r||r.measuredSizePt!==size)||ids.some(id=>source.observedFaceNames![id]!==face))return;
  const gaps=ids.map(id=>exactPdfWordAdvances(source,id));if(gaps.some(g=>!g))return;
  const p=gaps[0]!,q=gaps.at(-1)!;
  if(q.maxEm-q.minEm>.01||gaps.slice(0,-1).some(g=>!concentratedAdjustedGaps(g!,q)))return;
  const right=Math.max(...rows.map(r=>r.bbox[2])),left=Math.min(...rows.map(r=>r.bbox[0]));
  if(right-last.bbox[2]<size*1.5||geometry.slice(0,-1).some(r=>Math.abs(r!.bbox[2]-right)>.75||r!.bbox[2]-r!.bbox[0]<(right-left)*.62))return;
  return {pair,face,size,group,right,p,q};
 }
 // Corroboration uses independent, exactly recoverable source joins, not
 // the edited tree. Marker replacement preserves source punctuation.
 const grouped={...original,rows:original.rows.map(r=>groupedPdfBullet(r)??r)};
 const sourcePairs=proposePdfContinuations(source,grouped).flatMap(p=>{const evidence=proof(p);return evidence?[evidence]:[]});
 const byId=new Map(flat(nodes).map(n=>[n.id,n]));
 return pairs.flatMap(pair=>{
  const p=proof(pair);if(!p||!sourcePairs.some(other=>other.pair.page===pair.page&&
   !continuationSourceIds(other.pair).some(id=>continuationSourceIds(pair).includes(id))&&
   other.group===p.group&&other.face===p.face&&other.size===p.size&&Math.abs(other.q.medianEm-p.q.medianEm)<=.01))return [];
  const current=review.rows.find(r=>r.sourceId===pair.firstSourceId&&r.page===pair.page),matches=refs.filter(r=>r.sourceId===pair.firstSourceId&&r.page===pair.page);
  if(!current||current.date||matches.length!==1||!["paragraph","bullet"].includes(current.kind)||
    pairs.filter(x=>continuationSourceIds(x).some(id=>continuationSourceIds(pair).includes(id))).length!==1)return [];
  const node=byId.get(matches[0].blockId),face=resolvePdfReviewedFace(source,continuationSourceIds(pair),p.face,node?.typography?.font);
  if(!node||!face||node.hidden||node.children?.length||node.type!==current.kind||node.text!==text(current)||node.trailingDetail||
    node.typography?.font!==face.font||node.typography.weight!==face.weight||!!node.typography.italic!==face.italic||node.typography.size!==p.size)return [];
  try{const isolated={...review,rows:[current]};if(!same(attachPdfContinuation(source,detachPdfContinuation(source,isolated,pair),pair).rows,[current]))return [];}catch{return [];}
  return [{sourceId:pair.firstSourceId,blockId:node.id,page:pair.page,firstSpaceEm:p.p.medianEm,lastSpaceEm:p.q.medianEm,rightEdgePt:p.right}];
 });
}
export function applyPdfJustification(nodes:readonly ResumeNode[],proposals:readonly PdfJustificationProposal[]):ResumeNode[]{
 const ids=new Set(proposals.map(p=>p.blockId));
 return nodes.map(n=>({...n,...(ids.has(n.id)?{typography:{...n.typography,align:"justify" as const}}:{}),...(n.children?{children:applyPdfJustification(n.children,proposals)}:{})}));
}
