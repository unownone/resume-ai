import type {ImportEvidence} from "../server/import-evidence.ts";
import type {PdfEvidence} from "./pdf-import-evidence.ts";
import {proposePdfRoleDates} from "./pdf-role-date-review.ts";
type Kind=ImportEvidence["rows"][number]["kind"];
type Proposal={sourceId:string;page:number;kind:Kind;reason:string;marker?:string};
const text=(row:ImportEvidence["rows"][number])=>row.runs.map(r=>r.text).join("");
const exact=(a:ImportEvidence["rows"][number],b:ImportEvidence["rows"][number])=>a.kind===b.kind&&a.page===b.page&&a.date===undefined&&JSON.stringify(a.runs)===JSON.stringify(b.runs);
/** Simple visible clues only; preserve original reading order until a user reviews proposed roles. */
export function proposePdfGroups(source:PdfEvidence,review:ImportEvidence):Proposal[]{
 if(review.format!=="pdf")return [];
 const out:Proposal[]=[];
 for(const page of source.pages){
   if(page.rotation||source.warnings.some(w=>w.page===page.page&&w.code==="rotated_text_order_unverified"))continue;
   const crowded=source.warnings.some(w=>w.page===page.page&&w.code==="multi_column_reading_order_requires_review");
   const sizes=page.rows.map(r=>r.measuredSizePt).filter((s):s is number=>s!==undefined&&s>=6&&s<=60).sort((a,b)=>a-b);
   const median=sizes[Math.floor(sizes.length/2)];
   for(const geometry of page.rows){
     const original=source.evidence.rows.find(r=>r.sourceId===geometry.sourceId);
     const current=review.rows.find(r=>r.sourceId===geometry.sourceId);
     if(!original||!current||!exact(current,original)||current.kind!=="paragraph")continue;
     const value=text(current).trim();
     // A literal standard marker may be replaced by the editable list marker, never silently removed.
     const prefix=/^\s*•\s+/u.exec(current.runs[0]?.text??"")?.[0];
     if(prefix&&current.runs[0]&&!current.runs[0].link&&current.runs[0].text.length>prefix.length){
       out.push({sourceId:current.sourceId,page:page.page,kind:"bullet",reason:"Explicit standard bullet marker in source text; use editable marker instead.",marker:prefix});continue;
     }
     if(crowded||sizes.length<3||geometry.measuredSizePt===undefined||!median||value.length>90)continue;
     if(page.page===1&&page.rows[0]===geometry&&geometry.bbox[1]<page.heightPt*.20&&geometry.measuredSizePt>=median*1.5){
       out.push({sourceId:current.sourceId,page:page.page,kind:"header",reason:"First top-area row with substantially larger measured type."});continue;
     }
     if(geometry.measuredSizePt>=median*1.15&&value.length<=60&&!/[.!?;:]$/u.test(value)&&geometry.bbox[0]<page.widthPt*.35){
       const kind=/^(?:work |professional |relevant )?experience$/iu.test(value)?"experience-heading":"heading";
       out.push({sourceId:current.sourceId,page:page.page,kind,reason:"Short left-aligned label with larger measured type."});
     }
   }
 }
 // A date pair must meet the same independent exact adjacent geometry contract.
 for(const [index,row] of review.rows.entries()){
   if(row.kind!=="paragraph"||!row.page||out.some(p=>p.sourceId===row.sourceId))continue;
   const original=source.evidence.rows.find(r=>r.sourceId===row.sourceId);
   if(!original||!exact(row,original)||text(row).length>120)continue;
   const roleReview={...review,rows:review.rows.map((r,i)=>i===index?{...r,kind:"role" as const}:r)};
   if(proposePdfRoleDates(source,roleReview).some(pair=>pair.roleSourceId===row.sourceId))out.push({sourceId:row.sourceId,page:row.page,kind:"role",reason:"Aligned independent date on the same baseline. Review employer assignment and date separately."});
 }
 return out;
}
export function applyPdfGroup(source:PdfEvidence,review:ImportEvidence,proposal:Proposal):ImportEvidence{
 const selected=proposePdfGroups(source,review).find(p=>p.sourceId===proposal.sourceId&&p.kind===proposal.kind&&p.page===proposal.page&&p.marker===proposal.marker);
 if(!selected)throw Error("Source grouping proposal changed; review the new evidence.");
 return {...review,rows:review.rows.map(row=>row.sourceId!==selected.sourceId?row:({...row,kind:selected.kind,...(selected.marker?{runs:[{...row.runs[0],text:row.runs[0].text.slice(selected.marker.length)},...row.runs.slice(1)]}:{})}))};
}
