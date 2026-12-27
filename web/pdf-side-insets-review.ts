import type {ResumeDesign} from "../packages/domain/types.ts";
import {edgeMarginMm} from "../packages/domain/page-design.ts";
import type {ImportEvidence} from "../server/import-evidence.ts";
import type {PdfEvidence} from "./pdf-import-evidence.ts";
import {attachPdfRoleDate,detachPdfRoleDate,type DatePair} from "./pdf-role-date-review.ts";
/** Opposite source edges are not inferred from a longest paragraph. Require
 * repeated left edges and two independently attached, aligned date cells. */
export function proposePdfSideInsets(source:PdfEvidence,review:ImportEvidence,pairs:readonly DatePair[],paper:ResumeDesign["paper"]|undefined){
 if(!paper||!source.pages.length||pairs.length<2)return;
 const expected=paper==="Letter"?[612,792]:[210*72/25.4,297*72/25.4];
 const witnesses=new Set<string>();
 for(const p of pairs){if(witnesses.has(p.dateSourceId))return;const row=review.rows.find(r=>r.sourceId===p.roleSourceId&&r.page===p.page);if(!row)return;try{const isolated={...review,rows:[row]};if(JSON.stringify(attachPdfRoleDate(source,detachPdfRoleDate(source,isolated,p),p).rows)!==JSON.stringify([row]))return;}catch{return;}witnesses.add(p.dateSourceId);}
 const pages=source.pages.map(page=>{
  if(page.rotation||Math.abs(page.widthPt-expected[0])>.25||Math.abs(page.heightPt-expected[1])>.25||source.warnings.some(w=>w.page===page.page&&["rotated_text_order_unverified","page_has_no_extractable_text"].includes(w.code)))return;
  const rows=page.rows;if(rows.length<3||rows.some(r=>!r.bbox.every(Number.isFinite)||r.bbox[0]<0||r.bbox[2]>page.widthPt+.1||r.bbox[2]<=r.bbox[0]))return;
  const isCentered=(row:typeof rows[number])=>Math.abs((row.bbox[0]+row.bbox[2])/2-page.widthPt/2)<=4&&row.bbox[2]-row.bbox[0]<page.widthPt*.88&&!rows.some(other=>other!==row&&Math.abs(other.bbox[3]-row.bbox[3])<=1.25);
  const nonCentered=rows.filter(row=>!witnesses.has(row.sourceId)&&!isCentered(row));
  const alignedCandidates=nonCentered.filter(row=>row.bbox[0]<page.widthPt*.35);
  if(alignedCandidates.length<3)return;
  const l=Math.min(...alignedCandidates.map(r=>r.bbox[0])),r=Math.max(...rows.map(r=>r.bbox[2]));
  // Date-only right cells may set the raw multi-column warning. All remaining
  // non-centered rows must share one coherent left flow (allowing bullet hang or KV values).
  const bodyLeft=alignedCandidates.filter(row=>Math.abs(row.bbox[0]-l)<=.35);
  if(bodyLeft.length<3)return;
  if(alignedCandidates.some(row=>row.bbox[0]-l>Math.min(30,page.widthPt*.05)))return;
  const right=rows.filter(row=>witnesses.has(row.sourceId)&&Math.abs(row.bbox[2]-r)<=.35);
  if(!right.length)return;
  return {left:l,right:page.widthPt-r,witnesses:right.length};
 });
 const first=pages[0];if(!first||pages.some(p=>!p||Math.abs(p.left-first.left)>.35||Math.abs(p.right-first.right)>.35)||pages.reduce((n,p)=>n+(p?.witnesses??0),0)<2)return;
 const toMm=(pt:number)=>Math.round(pt*25.4/72*1000)/1000,leftMm=toMm(first.left),rightMm=toMm(first.right);
 if([leftMm,rightMm].some(v=>v<edgeMarginMm.min||v>edgeMarginMm.max))return;
 return {leftMm,rightMm};
}

/** Measure single-column physical margins from repeated left edges, horizontal
 * rules, and right-aligned cells or full-width wrapped lines. Used by auto-import
 * when date witnesses aren't both attached on every page. */
export function measureSingleColumnMargins(source:PdfEvidence,paper:ResumeDesign["paper"]|undefined):{leftPt:number;rightPt:number;topPt?:number;leftMm:number;rightMm:number;topMm?:number}|undefined{
 if(!paper||!source.pages.length)return;
 const expected=paper==="Letter"?[612,792]:[210*72/25.4,297*72/25.4];
 const pageStats=source.pages.map(page=>{
  if(page.rotation||Math.abs(page.widthPt-expected[0])>.5||Math.abs(page.heightPt-expected[1])>.5)return;
  const rows=page.rows.filter(r=>r.bbox.every(Number.isFinite)&&r.bbox[0]>=0&&r.bbox[2]<=page.widthPt+.5&&r.bbox[2]>r.bbox[0]);
  if(rows.length<3)return;
  const rules=(source.visualEvidence?.pages.find(p=>p.page===page.page)?.elements??[]).filter(e=>e.kind==="rule"&&Math.abs(e.bbox[1]-e.bbox[3])<=.2&&e.bbox[2]-e.bbox[0]>=page.widthPt*.6);
  const leftStarts=rows.filter(r=>r.bbox[0]<page.widthPt*.3&&!((Math.abs((r.bbox[0]+r.bbox[2])/2-page.widthPt/2)<=4)&&r.bbox[2]-r.bbox[0]<page.widthPt*.85&&!rows.some(o=>o!==r&&Math.abs(o.bbox[3]-r.bbox[3])<=1.25))).map(r=>r.bbox[0]);
  if(leftStarts.length<3)return;
  // Find the smallest cluster with >= 3 rows within 0.75pt (handles hanging bullets).
  const sorted=[...leftStarts].sort((a,b)=>a-b);
  let leftPt=rules.length?rules[0].bbox[0]:undefined;
  if(leftPt===undefined){
   for(const x of sorted){
    const count=sorted.filter(y=>Math.abs(y-x)<=.75).length;
    if(count>=3){leftPt=x;break;}
   }
  }
  if(leftPt===undefined)return;
  const rightCandidates=rows.map(r=>r.bbox[2]).sort((a,b)=>b-a);
  const rightEdge=rules.length?rules[0].bbox[2]:rightCandidates.find(x=>rightCandidates.filter(y=>Math.abs(y-x)<=1).length>=2);
  if(rightEdge===undefined||rightEdge<=leftPt+page.widthPt*.5)return;
  const topPt=Math.min(...rows.map(r=>r.bbox[1]));
  return {leftPt,rightPt:page.widthPt-rightEdge,topPt};
 });
 if(pageStats.some(s=>!s))return;
 const valid=pageStats as NonNullable<typeof pageStats[number]>[];
 const leftPt=valid[0].leftPt,rightPt=valid[0].rightPt;
 if(valid.some(s=>Math.abs(s.leftPt-leftPt)>2||Math.abs(s.rightPt-rightPt)>2))return;
 const toMm=(pt:number)=>Math.round(pt*25.4/72*100)/100;
 const leftMm=toMm(leftPt),rightMm=toMm(rightPt),topMm=toMm(valid[0].topPt);
 if([leftMm,rightMm].some(v=>v<edgeMarginMm.min||v>edgeMarginMm.max))return;
 return {leftPt,rightPt,leftMm,rightMm,...(topMm>=edgeMarginMm.min&&topMm<=edgeMarginMm.max?{topPt:valid[0].topPt,topMm}:{})};
}
