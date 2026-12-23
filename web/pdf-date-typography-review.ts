import type { DateTypography, ResumeNode } from "../packages/domain/types.ts";
import {dateSizePt} from "../packages/domain/date-typography.ts";
import type { ImportEvidence } from "../server/import-evidence.ts";
import {exactBundledPdfFace,type PdfFontEvidence} from "./pdf-font-review.ts";
import {attachPdfRoleDate,detachPdfRoleDate,type DatePair} from "./pdf-role-date-review.ts";

const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const flatten=(nodes:readonly ResumeNode[]):ResumeNode[]=>nodes.flatMap(node=>[node,...flatten(node.children??[])]);
/** A global semantic date token is safe only when every staged date is an
 * independently reviewed, exact source attachment of the same regular face. */
export function proposePdfDateTypography(source:PdfFontEvidence,review:ImportEvidence,pairs:readonly DatePair[],provenance:readonly {sourceId:string;blockId:string;page?:number}[],nodes:readonly ResumeNode[]):DateTypography|undefined{
 const dates=review.rows.filter(row=>row.date), dated=flatten(nodes).filter(node=>node.dates);
 if(!dates.length||dates.length!==pairs.length||dated.length!==dates.length||new Set(pairs.map(p=>p.dateSourceId)).size!==pairs.length)return;
 const candidates=dates.map(row=>{
  const p=pairs.filter(q=>q.roleSourceId===row.sourceId&&q.text===row.date?.text&&q.page===row.page);
  const original=source.evidence.rows.find(x=>x.sourceId===row.sourceId);
  const mapped=provenance.filter(x=>x.sourceId===row.sourceId&&x.page===row.page);
  const node=mapped.length===1&&dated.find(n=>n.id===mapped[0].blockId);
  if(p.length!==1||!original||!same(original.runs,row.runs)||!node||node.hidden||node.type!=="role"||node.dates!==p[0].text)return;
  try{const isolated={...review,rows:[row]};if(!same(attachPdfRoleDate(source,detachPdfRoleDate(source,isolated,p[0]),p[0]).rows,[row]))return;}catch{return;}
  const g=source.pages.find(page=>page.page===p[0].page&&!page.rotation)?.rows.find(x=>x.sourceId===p[0].dateSourceId);
  const name=source.observedFaceNames?.[p[0].dateSourceId], face=name&&exactBundledPdfFace(name),size=g?.measuredSizePt;
  if(size===undefined||!Number.isFinite(size)||size<dateSizePt.min||size>dateSizePt.max||!face||face.weight!==400)return;
  return {font:face.font,size,italic:face.italic};
 });
 const first=candidates[0];return first&&candidates.every(c=>same(c,first))?first:undefined;
}
