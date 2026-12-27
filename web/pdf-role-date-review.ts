import type { ImportEvidence } from "../server/import-evidence.ts";
import type { PdfEvidence } from "./pdf-import-evidence.ts";
type Row=ImportEvidence["rows"][number];
export type DatePair={roleSourceId:string;dateSourceId:string;page:number;text:string};
// Only complete standalone ranges, not date-looking substrings in a role title.
const month="(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\\.?";
const year="(?:19|20)\\d{2}";
const start=`(?:${month}\\s+)?${year}`;
const range=new RegExp(`^${start}\\s*(?:[-–—]|\\bto\\b)\\s*(?:${start}|Present|Current|Now)$`,"iu");
const exactText=(r:Row)=>r.runs.map(run=>run.text).join("");
const plain=(r:Row)=>r.runs.every(run=>!run.link&&!run.bold&&!run.italic&&!run.underline&&!run.strike);
export function proposePdfRoleDates(source:PdfEvidence,review:ImportEvidence):DatePair[]{
 if(review.format!=="pdf")return [];
 return review.rows.flatMap((role,index)=>{
   const date=review.rows[index+1];
   if((role.kind!=="role"&&role.kind!=="employer")||role.date||!date||date.kind!=="paragraph"||date.date||!plain(date))return [];
   const originalIndex=source.evidence.rows.findIndex(r=>r.sourceId===role.sourceId);
   const originalRole=source.evidence.rows[originalIndex],originalDate=source.evidence.rows[originalIndex+1];
   if(!originalRole||!originalDate||originalDate.sourceId!==date.sourceId||role.page!==date.page||
      originalRole.page!==role.page||originalDate.page!==date.page||exactText(role)!==exactText(originalRole)||
      exactText(date)!==exactText(originalDate)||!plain(originalDate))return [];
   const text=exactText(date);
   if(text!==text.trim()||text.length>150||!range.test(text)||exactText(role).includes(text))return [];
   const page=source.pages.find(p=>p.page===role.page);
   if(!page||page.rotation||source.warnings.some(w=>w.page===page.page&&w.code==="rotated_text_order_unverified"))return [];
   const a=page.rows.find(r=>r.sourceId===role.sourceId),b=page.rows.find(r=>r.sourceId===date.sourceId);
   if(!a||!b||a.measuredSizePt===undefined||b.measuredSizePt===undefined)return [];
   const [lx,ly,rx,baseline]=a.bbox,[dx,dy,dr,db]=b.bbox;
   if(![lx,ly,rx,baseline,dx,dy,dr,db].every(Number.isFinite)||
      Math.abs(baseline-db)>1.25||dx-rx<18||lx<0||lx>page.widthPt*.45||dx<page.widthPt*.55||
      dr>page.widthPt+.5||dr-dx>page.widthPt*.4||rx<=lx||dr<=dx||
      page.rows.some(r=>r!==a&&r!==b&&Math.abs(r.bbox[3]-baseline)<=1.25))return [];
   return [{roleSourceId:role.sourceId,dateSourceId:date.sourceId,page:page.page,text}];
 });
}
export function attachPdfRoleDate(source:PdfEvidence,review:ImportEvidence,pair:DatePair):ImportEvidence{
 const verified=proposePdfRoleDates(source,review).find(p=>p.roleSourceId===pair.roleSourceId&&p.dateSourceId===pair.dateSourceId&&p.text===pair.text&&p.page===pair.page);
 if(!verified)throw Error("Review a verified adjacent source date before attaching it.");
 return {...review,rows:review.rows.filter(r=>r.sourceId!==pair.dateSourceId).map(r=>r.sourceId===pair.roleSourceId?{...r,date:{text:verified.text,basis:"separate-right-aligned-cell"}}:r)};
}
export function detachPdfRoleDate(source:PdfEvidence,review:ImportEvidence,pair:DatePair):ImportEvidence{
 const sourceDate=source.evidence.rows.find(r=>r.sourceId===pair.dateSourceId),role=review.rows.find(r=>r.sourceId===pair.roleSourceId);
 if(!sourceDate||!role||role.date?.basis!=="separate-right-aligned-cell"||role.date.text!==pair.text||
    sourceDate.page!==pair.page||exactText(sourceDate)!==pair.text||review.rows.some(r=>r.sourceId===pair.dateSourceId))throw Error("The attached date no longer matches the reviewed source.");
 return {...review,rows:review.rows.flatMap(r=>{if(r!==role)return [r];const {date,...rest}=r;return [rest,sourceDate]})};
}
