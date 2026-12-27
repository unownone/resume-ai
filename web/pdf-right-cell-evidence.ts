import type { PdfFontEvidence } from "./pdf-font-review.ts";
import { exactBundledPdfFace,exactPdfFaceCoversText } from "./pdf-font-review.ts";
import { exactSourceTextColors,exactSpanColor } from "./pdf-source-link-color.ts";
import type { Typography } from "../packages/domain/types.ts";
import type { ImportEvidence } from "../server/import-evidence.ts";

export type PdfRightCellPair={labelSourceId:string;detailSourceId:string;page:number;text:string};
type Face=Required<Pick<Typography,"font"|"weight"|"italic">>;
export type RightCellProof=PdfRightCellPair & {left:number;right:number;baseline:number;labelFace:Face;detailFace:Face;sizePt:number;detailColor?:string;labelColor?:string};
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const close=(a:number,b:number,tolerance:number)=>Math.abs(a-b)<=tolerance;
type Row=ImportEvidence["rows"][number];
const text=(r:Row)=>r.runs.map(run=>run.text).join("");
const plain=(r:Row)=>r.runs.every(run=>!run.link&&!run.bold&&!run.italic&&!run.underline&&!run.strike&&!run.color&&run.sizePt===undefined);
const literal=(r:Row)=>text(r)===text(r).trim()&&text(r).length>0&&text(r).length<=160&&!/[\t\r\n]/u.test(text(r));

function sourceFace(source:PdfFontEvidence,row:Row,size:number):Face|undefined{
 const name=source.observedFaceNames?.[row.sourceId]??row.observedFont;
 const face=name&&exactBundledPdfFace(name),observed=source.visualEvidence?.rows[row.sourceId];
 if(!face||!exactPdfFaceCoversText(face,text(row))||!observed?.length)return;
 const literal=text(row);let cursor=0;
 for(const span of observed){
  if(!Number.isInteger(span.start)||!Number.isInteger(span.end)||span.start<cursor||span.end<=span.start||span.end>literal.length||
   literal.slice(span.start,span.end)!==span.text||literal.slice(cursor,span.start).trim()||!span.faceName||
   !same(exactBundledPdfFace(span.faceName),face)||typeof span.sizePt!=="number"||!close(span.sizePt,size,.02))return;
  cursor=span.end;
 }
 if(literal.slice(cursor).trim())return;
 return face;
}

/** Find independent repeated adjacent right cells in actual source order.
 * No test for a year/date or label meaning: these are literal aligned
 * details. Before proposing editable attachment the caller must also
 * verify that both rows belong to the same proven source region. */
export function proveRepeatedPdfRightCells(source:PdfFontEvidence):RightCellProof[]{
 if(!source.visualEvidence)return [];
 const candidates:RightCellProof[]=[];
 for(const [i,label] of source.evidence.rows.entries()){
  const detail=source.evidence.rows[i+1];
  if(!detail||label.page!==detail.page||!text(label).trim()||text(label).length>160||/[\t\r\n]/u.test(text(label))||!literal(detail)||!plain(detail)||label.runs.some(r=>r.link)||
     text(label).includes(text(detail)))continue;
  const page=source.pages.find(p=>p.page===label.page);
  if(!page||page.rotation||source.warnings.some(w=>w.page===page.page&&w.code==="rotated_text_order_unverified"))continue;
  const a=page.rows.find(r=>r.sourceId===label.sourceId),b=page.rows.find(r=>r.sourceId===detail.sourceId);
  const size=a?.measuredSizePt;
  if(!a||!b||typeof size!=="number"||!Number.isFinite(size)||size<6||size>30||b.measuredSizePt!==size||
   a.bbox.length!==4||b.bbox.length!==4||![...a.bbox,...b.bbox].every(Number.isFinite))continue;
  const [lx,ly,lr,lb]=a.bbox,[dx,dy,dr,db]=b.bbox;
  if(lx<0||ly<0||lr<=lx||lb<=ly||dx<0||dy<0||dr<=dx||db<=dy||dr>page.widthPt+.025||db>page.heightPt+.025||
   !close(lb,db,.5)||!close(ly,dy,.5)||dx-lr<Math.max(18,size*2)||lx>page.widthPt*.45||dx<page.widthPt*.55||
   dr-dx>Math.min(page.widthPt*.25,size*16)||
   page.rows.some(r=>r!==a&&r!==b&&Math.abs(r.bbox[3]-lb)<=.75))continue;
  const labelFace=sourceFace(source,label,size),detailFace=sourceFace(source,detail,size);
  if(!labelFace||!detailFace)continue;
  const colors=exactSourceTextColors(source,detail.sourceId),detailColor=colors&&exactSpanColor(text(detail),colors);
  const labelColors=exactSourceTextColors(source,label.sourceId),labelColor=labelColors&&exactSpanColor(text(label),labelColors);
  candidates.push({labelSourceId:label.sourceId,detailSourceId:detail.sourceId,page:page.page,text:text(detail),
   left:lx,right:dr,baseline:lb,labelFace,detailFace,sizePt:size,...(detailColor?{detailColor}:{}),...(labelColor?{labelColor}:{})});
 }
 // The pattern must repeat independently within a nearby source block, not
 // two unrelated cells on different pages or one coincidental date-like row.
 return candidates.filter(p=>candidates.some(q=>q!==p&&q.page===p.page&&
  new Set([p.labelSourceId,p.detailSourceId,q.labelSourceId,q.detailSourceId]).size===4&&
  close(p.left,q.left,.75)&&close(p.right,q.right,.5)&&close(p.sizePt,q.sizePt,.02)&&
  same(p.labelFace,q.labelFace)&&same(p.detailFace,q.detailFace)&&
  Math.abs(p.baseline-q.baseline)>=p.sizePt*.9&&Math.abs(p.baseline-q.baseline)<=p.sizePt*4));
}

export type SingleRightDetailProof = {
 labelSourceId: string;
 detailSourceId: string;
 page: number;
 text: string;
 href?: string;
 detailColor?: string;
 detailFace?: Face;
 sizePt?: number;
};
const dateRangeExcludeRe = /^(?:(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+)?(?:19|20)\d{2}(?:\s*(?:[-–—]|\bto\b)\s*(?:(?:(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+)?(?:19|20)\d{2}|Present|Current|Now))?$/iu;
const rightDetailHintRe = /^(?:\([^()]{1,60}\)|(?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s]*)?)$/iu;

/**
 * Detect flush-right non-date details on a single-column page (including single
 * occurrences such as `(GPA: 8.74/10)` or a linked project URL like `example.org`).
 */
export function proveSinglePdfRightDetails(
 source: PdfFontEvidence,
 review: ImportEvidence,
 rightEdgePt?: number,
): SingleRightDetailProof[] {
 if (review.format !== "pdf") return [];
 const out: SingleRightDetailProof[] = [];
 for (let i = 0; i < review.rows.length - 1; i++) {
  const label = review.rows[i], detail = review.rows[i + 1];
  if (label.kind !== "paragraph" || detail.kind !== "paragraph" || label.date || detail.date || label.detail || detail.detail) continue;
  if (label.page === undefined || label.page !== detail.page) continue;
  const page = source.pages.find(p => p.page === label.page);
  if (!page || page.rotation || source.warnings.some(w => w.page === page.page && w.code === "rotated_text_order_unverified")) continue;
  const a = page.rows.find(r => r.sourceId === label.sourceId), b = page.rows.find(r => r.sourceId === detail.sourceId);
  if (!a || !b) continue;
  const [lx, , lr, lb] = a.bbox, [dx, , dr, db] = b.bbox;
  if (![lx, lr, lb, dx, dr, db].every(Number.isFinite)) continue;
  const value = text(detail).trim();
  if (!value || value.length > 160 || dateRangeExcludeRe.test(value)) continue;
  const detailHrefs = new Set(detail.runs.map(r => r.link?.href).filter((h): h is string => !!h && detail.runs.every(x => !x.text.trim() || x.link?.href === h)));
  const href = detailHrefs.size === 1 ? [...detailHrefs][0] : undefined;
  if (!href && !rightDetailHintRe.test(value)) continue;
  const expectedRight = rightEdgePt ?? Math.max(...page.rows.map(r => r.bbox[2]));
  if (Math.abs(lb - db) > 1.25 || dx - lr < 18 || lx > page.widthPt * 0.45 || dx < page.widthPt * 0.5 ||
      dr - dx > page.widthPt * 0.4 || Math.abs(dr - expectedRight) > 2.5 ||
      page.rows.some(r => r !== a && r !== b && Math.abs(r.bbox[3] - lb) <= 1.25)) continue;
  const dName = source.observedFaceNames?.[detail.sourceId] ?? detail.observedFont;
  const detailFace = dName ? exactBundledPdfFace(dName) : undefined;
  const detailColors = exactSourceTextColors(source, detail.sourceId);
  const detailColor = detailColors ? exactSpanColor(text(detail), detailColors) : undefined;
  out.push({
   labelSourceId: label.sourceId,
   detailSourceId: detail.sourceId,
   page: page.page,
   text: value,
   ...(href ? { href } : {}),
   ...(detailColor ? { detailColor } : {}),
   ...(detailFace ? { detailFace } : {}),
   ...(b.measuredSizePt !== undefined ? { sizePt: b.measuredSizePt } : {}),
  });
 }
 return out;
}
