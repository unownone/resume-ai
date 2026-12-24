import {resolvePdfReviewedFace} from "./historical-font-review.ts";
import {continuationSourceIds} from "./pdf-continuation-review.ts";
import type {ResumeNode} from "../packages/domain/types.ts";
import type {ImportEvidence} from "../server/import-evidence.ts";
import type {PdfFontEvidence} from "./pdf-font-review.ts";
import {exactBundledPdfFace} from "./pdf-font-review.ts";
import {classifyPdfSourceRegions} from "./pdf-region-review.ts";
import {groupedPdfBullet,attachPdfContinuation,detachPdfContinuation,type ContinuationPair} from "./pdf-continuation-review.ts";
type MarkerProposal={sourceId:string;blockId:string;page:number;markerInset:number;indent:number;color?:string};
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const rounded=(v:number)=>Math.round(v*1000)/1000;
const text=(r:ImportEvidence["rows"][number])=>r.runs.map(x=>x.text).join("");
/** A real source marker and first body glyph have separate, exact observed
 * boxes, not a guessed bullet width or arithmetic indentation. Source region
 * anchor is repeated and never taken from the other column. No source font
 * metrics or geometric guesses are applied to an unmatched selected face. */
export function proposePdfMarkerGeometry(source:PdfFontEvidence,review:ImportEvidence,provenance:readonly {sourceId:string;blockId:string;page?:number}[],nodes:readonly ResumeNode[],joins:readonly ContinuationPair[]=[]):MarkerProposal[]{
 if(review.format!=="pdf"||!source.visualEvidence)return [];
 const regions=classifyPdfSourceRegions(source);if(!regions)return [];
 const byId=new Map<string,ResumeNode>();function visit(items:readonly ResumeNode[]){for(const node of items){if(node.hidden)continue;byId.set(node.id,node);visit(node.children??[]);}}visit(nodes);
 return review.rows.flatMap(row=>{
  if(row.kind!=="bullet"||!row.page||row.date||review.rows.filter(r=>r.sourceId===row.sourceId).length!==1)return [];
  const original=source.evidence.rows.find(r=>r.sourceId===row.sourceId),grouped=original&&groupedPdfBullet(original);
  if(!original||!grouped||original.page!==row.page)return [];
  const claims=joins.filter(p=>continuationSourceIds(p).includes(row.sourceId));
  if(claims.length){const pair=claims[0];if(claims.length!==1||pair.firstSourceId!==row.sourceId||pair.page!==row.page||continuationSourceIds(pair).slice(1).some(id=>joins.filter(p=>continuationSourceIds(p).includes(id)).length!==1)||continuationSourceIds(pair).slice(1).some(id=>review.rows.some(r=>r.sourceId===id)||provenance.some(p=>p.sourceId===id)))return [];
    try{const isolated={...review,rows:[row]};if(!same(attachPdfContinuation(source,detachPdfContinuation(source,isolated,pair),pair).rows,[row]))return [];}catch{return [];}
  }else if(!same(row.runs,grouped.runs))return [];
  const region=regions.find(r=>r.page===row.page),page=source.pages.find(p=>p.page===row.page);
  const members=region?.mode==='single'?region.main:region?.mode==='columns'?[region.lead,region.left,region.right].find(ids=>ids.includes(row.sourceId)):undefined;
  if(!page||!members||!members.includes(row.sourceId))return [];
  const geometry=page.rows.find(r=>r.sourceId===row.sourceId),regionRows=page.rows.filter(r=>members.includes(r.sourceId));
  const anchor=Math.min(...regionRows.map(r=>r.bbox[0]));
  if(regionRows.filter(r=>Math.abs(r.bbox[0]-anchor)<=.35&&r.sourceId!==row.sourceId).length<3)return [];
  const spans=source.visualEvidence!.rows[row.sourceId],prefix=text(original).length-text(grouped).length;
  if(!geometry?.measuredSizePt||!spans?.length||prefix<2)return [];
  const marker=spans.filter(s=>s.start===0&&s.end===1&&s.text==='•');
  const body=spans.filter(s=>s.start===prefix&&s.text.trim()===s.text&&s.end>s.start&&text(original).slice(s.start,s.end)===s.text);
  if(marker.length!==1||body.length!==1)return [];
  const m=marker[0],b=body[0],size=geometry.measuredSizePt;
  const mapping=provenance.filter(p=>p.sourceId===row.sourceId&&p.page===row.page),node=mapping.length===1?byId.get(mapping[0].blockId):undefined;
  const face=resolvePdfReviewedFace(source,claims.length?continuationSourceIds(claims[0]):[row.sourceId],m.faceName,node?.typography?.font);
  if(!face||!m.color||!b.color||!/^#[0-9a-f]{6}$/iu.test(m.color)||!/^#[0-9a-f]{6}$/iu.test(b.color)||m.faceName!==b.faceName||m.sizePt!==size||b.sizePt!==size||!m.bbox.every(Number.isFinite)||!b.bbox.every(Number.isFinite)||
    Math.abs(m.bbox[0]-geometry.bbox[0])>.05||Math.abs(m.bbox[3]-geometry.bbox[3])>.05||Math.abs(b.bbox[3]-geometry.bbox[3])>.05||b.bbox[0]-m.bbox[2]<.25)return [];
  if(!node||node.type!=="bullet"||node.text!==text(row)||node.typography?.font!==face.font||node.typography.weight!==face.weight||!!node.typography.italic!==face.italic||node.typography.size!==size||provenance.filter(p=>p.blockId===node.id).length!==1)return [];
  const markerInset=m.bbox[0]-anchor,indent=(b.bbox[0]-anchor)/size;
  if(markerInset<0||markerInset>30||indent<.3||indent>8)return [];
  // A joined continuation must start at the same independently observed body edge.
  if(claims.length&&continuationSourceIds(claims[0]).slice(1).some(id=>{const r=page.rows.find(r=>r.sourceId===id);return !r||Math.abs(r.bbox[0]-b.bbox[0])>.75;}))return [];
  const color=m.color&&/^#[0-9a-f]{6}$/iu.test(m.color)?m.color.toLowerCase():undefined;
  return [{sourceId:row.sourceId,blockId:node.id,page:row.page,markerInset:rounded(markerInset),indent:rounded(indent),...(color?{color}:{})}];
 });
}
export function applyPdfMarkerGeometry(nodes:readonly ResumeNode[],proposals:readonly MarkerProposal[]):ResumeNode[]{
 const map=new Map(proposals.map(p=>[p.blockId,p]));return nodes.map(node=>{const p=map.get(node.id);return {...node,...(p?{listStyle:{...node.listStyle,marker:"bullet" as const,markerInset:p.markerInset,indent:p.indent,...(p.color?{color:p.color}:{})}}:{}),...(node.children?{children:applyPdfMarkerGeometry(node.children,proposals)}:{})};});
}
