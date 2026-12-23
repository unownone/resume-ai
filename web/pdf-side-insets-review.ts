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
  const l=Math.min(...rows.map(r=>r.bbox[0])),r=Math.max(...rows.map(r=>r.bbox[2]));
  // Date-only right cells may set the raw multi-column warning. All remaining
  // rows must share one independently coherent left flow (small hanging inset).
  if(rows.some(row=>!witnesses.has(row.sourceId)&&row.bbox[0]-l>Math.min(30,page.widthPt*.05)))return;
  if(rows.filter(row=>Math.abs(row.bbox[0]-l)<=.35&&!witnesses.has(row.sourceId)).length<3)return;
  const right=rows.filter(row=>witnesses.has(row.sourceId)&&Math.abs(row.bbox[2]-r)<=.35);
  if(!right.length)return;
  return {left:l,right:page.widthPt-r,witnesses:right.length};
 });
 const first=pages[0];if(!first||pages.some(p=>!p||Math.abs(p.left-first.left)>.35||Math.abs(p.right-first.right)>.35)||pages.reduce((n,p)=>n+(p?.witnesses??0),0)<2)return;
 const toMm=(pt:number)=>Math.round(pt*25.4/72*1000)/1000,leftMm=toMm(first.left),rightMm=toMm(first.right);
 if([leftMm,rightMm].some(v=>v<edgeMarginMm.min||v>edgeMarginMm.max))return;
 return {leftMm,rightMm};
}
