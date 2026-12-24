import {resolvePdfReviewedFace} from "./historical-font-review.ts";
import type {PdfFontEvidence} from "./pdf-font-review.ts";
import {exactBundledPdfFace} from "./pdf-font-review.ts";
import {exactPdfWordAdvances} from "./pdf-word-spacing-review.ts";
import type {Typography} from "../packages/domain/types.ts";
import type {ImportEvidence} from "../server/import-evidence.ts";
type Face=Required<Pick<Typography,"font"|"weight"|"italic">>;
export type NaturalWordMeasurement={sourceId:string;text:string;face:Face;sizePt:number;naturalWidthPt:number;naturalSpacePt:number};
export type OrdinarySpaceProof={sourceId:string;page:number;wordSpacingPt:number;count:number;expectedWidthPt:number;sourceWidthPt:number};
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const finite=(x:number,min:number,max:number)=>Number.isFinite(x)&&x>=min&&x<=max;

/** Independent measured natural same-face width + exact source word spaces.
 * This is intentionally only a proposed ordinary-word adjustment for an
 * unchanged line. Mixed sentence/justified gaps are never averaged. A later
 * paragraph proposal must independently cover every original constituent
 * line with the same correction and preserve the exact accepted row replay. */
export function provePdfOrdinarySpaces(source:PdfFontEvidence,review:ImportEvidence,measurements:readonly NaturalWordMeasurement[]):OrdinarySpaceProof[]{
 if(review.format!=="pdf"||!source.visualEvidence||!source.observedFaceNames)return [];
 const candidates=measurements.flatMap(m=>{
  const raw=source.evidence.rows.filter(r=>r.sourceId===m.sourceId),reviewed=review.rows.filter(r=>r.sourceId===m.sourceId);
  if(raw.length!==1||reviewed.length!==1||!same(raw[0],reviewed[0])||m.text!==raw[0].runs.map(r=>r.text).join("")||
    m.text!==m.text.trim()||m.text.length>2000||raw[0].runs.some(r=>r.link)||measurements.filter(x=>x.sourceId===m.sourceId).length!==1)return [];
  const page=source.pages.find(p=>p.page===raw[0].page&&!p.rotation),geometry=page?.rows.find(r=>r.sourceId===m.sourceId);
  const observed=source.visualEvidence!.rows[m.sourceId],face=resolvePdfReviewedFace(source,[m.sourceId],source.observedFaceNames![m.sourceId],m.face.font);
  if(!page||!geometry||!face||!same(face,m.face)||geometry.measuredSizePt!==m.sizePt||!finite(m.sizePt,6,24)||
    !finite(m.naturalWidthPt,1,10000)||!finite(m.naturalSpacePt,m.sizePt*.15,m.sizePt*.65)||!observed?.length||
    observed.some(s=>s.faceName!==source.observedFaceNames![m.sourceId]||s.sizePt!==m.sizePt))return [];
  const gaps=exactPdfWordAdvances(source,m.sourceId);
  if(!gaps||gaps.count<5||gaps.maxEm-gaps.minEm>.008)return [];
  const correction=gaps.medianEm*m.sizePt-m.naturalSpacePt,sourceWidth=geometry.bbox[2]-geometry.bbox[0];
  if(Math.abs(correction)<.05||Math.abs(correction)>Math.min(.6,m.sizePt*.06)||!finite(sourceWidth,1,10000))return [];
  const predicted=m.naturalWidthPt+correction*gaps.count;
  if(Math.abs(predicted-sourceWidth)>.25)return [];
  return [{sourceId:m.sourceId,page:page.page,wordSpacingPt:Math.round(correction*10000)/10000,count:gaps.count,
    expectedWidthPt:predicted,sourceWidthPt:sourceWidth,face:m.face,size:m.sizePt}];
 });
 return candidates.flatMap(({face,size,...p})=>candidates.some(other=>other.sourceId!==p.sourceId&&other.page===p.page&&same(other.face,face)&&
  other.size===size&&Math.abs(other.wordSpacingPt-p.wordSpacingPt)<=.04)?[p]:[]);
}
