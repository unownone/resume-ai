import {continuationSourceIds} from "./pdf-continuation-review.ts";
import { stageImport, type ImportEvidence } from "../server/import-evidence.ts";
import { validateEditableFlowPlan, type EditableFlowPlan } from "../packages/domain/flow-layout.ts";
import type { ResumeNode } from "../packages/domain/types.ts";
import type { PdfEvidence } from "./pdf-import-evidence.ts";
import {proveRepeatedPdfRightCells} from "./pdf-right-cell-evidence.ts";
import {attachPdfTrailingDetail,detachPdfTrailingDetail,type TrailingDetailPair} from "./pdf-trailing-detail-review.ts";
import { proposePdfGroups } from "./pdf-group-review.ts";
import { attachPdfRoleDate, detachPdfRoleDate, type DatePair } from "./pdf-role-date-review.ts";
import { attachPdfContinuation, detachPdfContinuation, type ContinuationPair } from "./pdf-continuation-review.ts";

type Page=PdfEvidence["pages"][number];
type Geometry=Page["rows"][number];
type Row=ImportEvidence["rows"][number];
type Bounds=[number,number,number,number];
type Single={mode:"single";page:number;main:string[]};
type Columns={mode:"columns";page:number;lead:string[];left:string[];right:string[];leftFraction:number;gutterPt:number;readingOrder:"left-first"|"right-first"};
export type PdfSourceRegion=Single|Columns;
const text=(r:Row)=>r.runs.map(v=>v.text).join("");
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const ids=(rows:readonly Geometry[])=>rows.map(r=>r.sourceId);
const bounds=(rows:readonly Geometry[]):Bounds=>[
 Math.min(...rows.map(r=>r.bbox[0])),Math.min(...rows.map(r=>r.bbox[1])),
 Math.max(...rows.map(r=>r.bbox[2])),Math.max(...rows.map(r=>r.bbox[3]))];
const valid=(p:Page,r:Geometry)=>r.bbox.length===4&&r.bbox.every(Number.isFinite)&&
 r.bbox[0]>=0&&r.bbox[1]>=0&&r.bbox[2]<=p.widthPt+.1&&r.bbox[3]<=p.heightPt+.1&&r.bbox[2]>r.bbox[0]&&r.bbox[3]>r.bbox[1];

// These separated cells are not removed or attached. Only classify the
// physical row as part of its adjacent single-column line, when the literal
// year/range and baseline geometry prove its identity.
function alignedDate(source:PdfEvidence,page:Page,rows:Geometry[],idx:number){
 const current=rows[idx],previous=rows[idx-1];if(!previous)return false;
 const original=source.evidence.rows.find(r=>r.sourceId===current.sourceId);
 if(!original||original.runs.some(r=>r.link))return false;
 const value=text(original).trim();
 const month="(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\\.?";
 const year="(?:19|20)\\d{2}",start=`(?:${month}\\s+)?${year}`;
 if(!new RegExp(`^${start}(?:\\s*(?:[-–—]|\\bto\\b)\\s*(?:${start}|Present|Current|Now))?$`,"iu").test(value))return false;
 const a=previous.bbox,b=current.bbox;
 return a[0]<page.widthPt*.45&&b[0]>page.widthPt*.55&&b[0]-a[2]>=18&&Math.abs(b[3]-a[3])<=.75&&
  b[2]-b[0]<=page.widthPt*.4&&rows.filter(r=>Math.abs(r.bbox[3]-a[3])<=.75).length===2;
}

const detailCellPattern = /^(?:\([^()]{1,40}\)|(?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s]*)?)$/iu;

function alignedRightDetail(source: PdfEvidence, page: Page, rows: Geometry[], idx: number) {
  const current = rows[idx], previous = rows[idx - 1];
  if (!previous) return false;
  const original = source.evidence.rows.find(r => r.sourceId === current.sourceId);
  if (!original) return false;
  const value = text(original).trim();
  if (!value || !detailCellPattern.test(value)) return false;
  const a = previous.bbox, b = current.bbox;
  return a[0] < page.widthPt * 0.45 && b[0] > page.widthPt * 0.5 && b[0] - a[2] >= 18 &&
    Math.abs(b[3] - a[3]) <= 1.25 && b[2] - b[0] <= page.widthPt * 0.42 &&
    rows.filter(r => Math.abs(r.bbox[3] - a[3]) <= 1.25).length === 2;
}

function centeredSoloRow(page: Page, rows: Geometry[], row: Geometry) {
  const [lx, , rx, base] = row.bbox;
  const center = (lx + rx) / 2;
  if (Math.abs(center - page.widthPt / 2) > 4 || rx - lx >= page.widthPt * 0.88) return false;
  return !rows.some(other => other !== row && Math.abs(other.bbox[3] - base) <= 1.25);
}

function keyValueRightIds(source: PdfEvidence, page: Page, rows: Geometry[]): Set<string> {
  const pairs: { left: Geometry; right: Geometry; tabX: number }[] = [];
  for (let i = 0; i < rows.length - 1; i++) {
    const a = rows[i], b = rows[i + 1];
    const [ax, , ar, ab] = a.bbox, [bx, , br, bb] = b.bbox;
    if (Math.abs(ab - bb) > 1.25 || ax >= page.widthPt * 0.25 || ar - ax > page.widthPt * 0.35 ||
      bx - ar < 8 || bx > page.widthPt * 0.45 || br <= bx) continue;
    if (rows.filter(r => Math.abs(r.bbox[3] - ab) <= 1.25).length !== 2) continue;
    const orig = source.evidence.rows.find(r => r.sourceId === a.sourceId);
    const lt = orig ? text(orig).trim() : "";
    if (!lt || lt.length > 40 || /[.!?]$/u.test(lt)) continue;
    pairs.push({ left: a, right: b, tabX: bx });
  }
  const ids = new Set<string>();
  for (let i = 0; i < pairs.length; i++) {
    let end = i + 1;
    while (end < pairs.length && Math.abs(pairs[end].tabX - pairs[i].tabX) <= 1.5 &&
      pairs[end].right.bbox[3] - pairs[end - 1].right.bbox[3] <= 28) end++;
    if (end - i >= 2) {
      for (let k = i; k < end; k++) ids.add(pairs[k].right.sourceId);
    }
    i = end - 1;
  }
  return ids;
}

/** Classify only a unique complete nonoverlapping two-region flow. Raw source
 * reading order must be lead then a contiguous left/right or right/left stream.
 * A date-cell false column is ignored only for proving a single column. */
export function classifyPdfSourceRegions(source:PdfEvidence):PdfSourceRegion[]|undefined{
 if(!source.pages.length||source.pages.length>12||source.evidence.rows.length>180)return;
 const all:string[]=[];const out:PdfSourceRegion[]=[];
 const independentCells=new Set(proveRepeatedPdfRightCells(source).map(p=>p.detailSourceId));
 for(const [index,page] of source.pages.entries()){
  if(page.page!==index+1||page.rotation||!Number.isFinite(page.widthPt)||!Number.isFinite(page.heightPt)||
    source.warnings.some(w=>w.page===page.page&&w.code==="rotated_text_order_unverified"))return;
  const rows=page.rows;
  if(!rows.length||rows.some(r=>!valid(page,r)))return;
  const original=source.evidence.rows.filter(r=>r.page===page.page);
  if(!same(ids(rows),original.map(r=>r.sourceId)))return;
  all.push(...ids(rows));
  const starts=[...new Set(rows.map(r=>r.bbox[0]))].sort((a,b)=>a-b);
  const boundaries=starts.filter((x,i)=>i>0&&x-starts[i-1]>=Math.max(30,page.widthPt*.08));
  const candidates:Columns[]=[];
  for(const boundary of boundaries){
   const crossing=rows.filter(r=>r.bbox[0]<boundary-.75&&r.bbox[2]>boundary-4);
   // Crossing cells are allowed only in an initial full-width lead. A body
   // crossing the supposed gutter instead invalidates that boundary.
   const last=crossing.length?rows.indexOf(crossing.at(-1)!):-1;
   const lead=rows.slice(0,last+1),body=rows.slice(last+1);
   if(lead.some(r=>r.bbox[0]>=boundary-.75))continue;
   const left=body.filter(r=>r.bbox[0]<boundary-.75),right=body.filter(r=>r.bbox[0]>=boundary-.75);
   if(left.length<3||right.length<3)continue;
   const l=bounds(left),r=bounds(right);
   if(lead.length&&bounds(lead)[3]>Math.min(l[1],r[1])+.75)continue;
   if(Math.min(l[3],r[3])-Math.max(l[1],r[1])<30)continue;
   const gutter=r[0]-l[2],width=Math.max(l[2],r[2])-Math.min(l[0],r[0])-gutter,fraction=(l[2]-l[0])/width;
   if(gutter<4||gutter>48||fraction<.2||fraction>.8)continue;
   const order=same(ids(body),[...ids(left),...ids(right)])?"left-first":same(ids(body),[...ids(right),...ids(left)])?"right-first":undefined;
   if(!order)continue;
   candidates.push({mode:"columns",page:page.page,lead:ids(lead),left:ids(left),right:ids(right),leftFraction:Math.round(fraction*10000)/10000,gutterPt:Math.round(gutter*1000)/1000,readingOrder:order});
  }
  if(candidates.length===1){out.push(candidates[0]);continue;}
  if(candidates.length>1)return;
  const kvRight=keyValueRightIds(source,page,rows);
  const body=rows.filter((r,i)=>!independentCells.has(r.sourceId)&&!kvRight.has(r.sourceId)&&!alignedDate(source,page,rows,i)&&!alignedRightDetail(source,page,rows,i)&&!centeredSoloRow(page,rows,r));
  const x=body.map(r=>r.bbox[0]);
  if(!body.length||Math.max(...x)-Math.min(...x)>page.widthPt*.1)return;
  out.push({mode:"single",page:page.page,main:ids(rows)});
 }
 if(new Set(all).size!==all.length||!same(all,source.evidence.rows.map(r=>r.sourceId)))return;
 return out;
}
type Provenance={sourceId:string;blockId:string;page?:number};
type ReviewTransforms={dates?:readonly DatePair[];continuations?:readonly ContinuationPair[];details?:readonly TrailingDetailPair[];allowSinglePage?:boolean};
const shape=(nodes:readonly ResumeNode[]):unknown=>nodes.map(n=>({id:n.id,type:n.type,text:n.text,richText:n.richText,dates:n.dates,trailingDetail:n.trailingDetail,kind:n.kind,hidden:!!n.hidden,children:shape(n.children??[])}));

/** Propose root-group assignments only against the exact staged review. No
 * source IDs are discarded except independently replayed joins/date cells. */
export function proposePdfEditableFlow(source:PdfEvidence,review:ImportEvidence,provenance:readonly Provenance[],children:readonly ResumeNode[],transforms:ReviewTransforms={}):EditableFlowPlan|undefined{
 if(review.format!=="pdf")return;
 const regions=classifyPdfSourceRegions(source);if(!regions||!regions.some(r=>r.mode==="columns")&&!(transforms.allowSinglePage===true&&regions.length===1&&regions[0].mode==="single"))return;
 const staged=stageImport(review);
 if(!same(shape(children),shape(staged.children))||!same(provenance.map(({sourceId,blockId,page})=>({sourceId,blockId,page})),staged.provenance.map(({sourceId,blockId,page})=>({sourceId,blockId,page}))))return;
 const location=new Map<string,string>();
 for(const r of regions){
  if(r.mode==="single")for(const id of r.main)location.set(id,r.page+":main");
  else for(const key of ["lead","left","right"] as const)for(const id of r[key])location.set(id,r.page+":"+key);
 }
 const byId=new Map<string,Row>(source.evidence.rows.map(r=>[r.sourceId,r]));
 const expanded:string[]=[];
 const groupByBlock=new Map<string,string>();
 const supplied=new Set<string>();
 // The original literal marker proof is invariant throughout replay.
 // Once validated, apply the exact same first-run slice as applyPdfGroup.
 // Do not recalculate every hypothetical role for every reviewed bullet.
 let originalBulletMarkers:Map<string,string>|undefined;
 for(const row of review.rows){
  const original=byId.get(row.sourceId),where=location.get(row.sourceId);if(!original||!where||original.page!==row.page)return;
  const date=transforms.dates?.filter(p=>p.roleSourceId===row.sourceId)??[],join=transforms.continuations?.filter(p=>p.firstSourceId===row.sourceId)??[],detail=transforms.details?.filter(p=>p.labelSourceId===row.sourceId)??[];
  if(date.length+join.length+detail.length>1)return;
  let restored=row;
  const keys=[row.sourceId];
  try{
   if(date.length){
    const pair=date[0],isolated={...review,rows:[row]},detached=detachPdfRoleDate(source,isolated,pair);
    if(!same(attachPdfRoleDate(source,detached,pair).rows,isolated.rows))return;
    restored=detached.rows[0];keys.push(pair.dateSourceId);supplied.add("d:"+pair.roleSourceId);
   }
   if(detail.length){
    const pair=detail[0],isolated={...review,rows:[row]},detached=detachPdfTrailingDetail(source,isolated,pair);
    if(!same(attachPdfTrailingDetail(source,detached,pair).rows,isolated.rows))return;
    restored=detached.rows[0];keys.push(pair.detailSourceId);supplied.add("t:"+pair.labelSourceId);
   }
   if(join.length){
    const pair=join[0],isolated={...review,rows:[row]},detached=detachPdfContinuation(source,isolated,pair);
    if(!same(attachPdfContinuation(source,detached,pair).rows,isolated.rows))return;
    restored=detached.rows[0];keys.push(...continuationSourceIds(pair).slice(1));supplied.add("j:"+pair.firstSourceId);
   }
  }catch{return;}
  if(keys.some(k=>location.get(k)!==where))return;
  // Semantic grouping is user-reviewed, but cannot silently remove/change text.
  // A literal bullet marker is the sole reversible marker substitution.
  if(!same(restored.runs,original.runs)){
    originalBulletMarkers??=new Map(proposePdfGroups(source,source.evidence).flatMap(p=>p.kind==="bullet"&&p.marker?[[p.sourceId,p.marker] as const]:[]));
    const marker=originalBulletMarkers.get(row.sourceId);
    if(!marker||restored.kind!=="bullet"||!original.runs[0]||!same(restored.runs,[{...original.runs[0],text:original.runs[0].text.slice(marker.length)},...original.runs.slice(1)]))return;
  }
  if(restored.date||"detail" in restored&&restored.detail||restored.observedFont!==original.observedFont)return;
  expanded.push(...keys);
  const ref=provenance.find(p=>p.sourceId===row.sourceId);
  if(!ref||groupByBlock.has(ref.blockId))return;
  groupByBlock.set(ref.blockId,where);
 }
 if(supplied.size!==(transforms.dates?.length??0)+(transforms.continuations?.length??0)+(transforms.details?.length??0)||!same(expanded,source.evidence.rows.map(r=>r.sourceId)))return;
 const byRegion=new Map<string,string[]>();
 for(const root of children){
  const refs:string[]=[];function visit(node:ResumeNode){const key=groupByBlock.get(node.id);if(key)refs.push(key);for(const c of node.children??[])visit(c);}visit(root);
  if(!refs.length||new Set(refs).size!==1)return;
  const list=byRegion.get(refs[0])??[];list.push(root.id);byRegion.set(refs[0],list);
 }
 const get=(page:number,key:string)=>byRegion.get(page+":"+key)??[];
 const plan:EditableFlowPlan=regions.map((r,i)=>r.mode==="single"?{mode:"single",blocks:get(r.page,"main"),newPage:i>0}:{
  mode:"columns",lead:get(r.page,"lead"),left:get(r.page,"left"),right:get(r.page,"right"),leftFraction:r.leftFraction,gutterPt:r.gutterPt,readingOrder:r.readingOrder,newPage:i>0
 });
 return validateEditableFlowPlan(children,plan)?plan:undefined;
}

export type PdfRegionGroup={sourceId:string;page:number;kind:"header"|"heading"|"experience-heading";reason:string};
/** A source region with proven geometry is a stronger scope for measured
 * heading cues than the parser's deliberately broad crowded-page warning.
 * Never infer a heading from an ambiguous cross-column row, mixed font-size
 * span, or an independently positioned date cell. No automatic grouping. */
export function proposePdfRegionGroups(source:PdfEvidence,review:ImportEvidence):PdfRegionGroup[]{
 if(review.format!=="pdf")return [];
 const plan=classifyPdfSourceRegions(source);if(!plan?.some(r=>r.mode==="columns"))return [];
 const out:PdfRegionGroup[]=[];
 for(const segment of plan){
  const page=source.pages.find(p=>p.page===segment.page)!;
  const groups=segment.mode==="single"?[segment.main]:[segment.lead,segment.left,segment.right];
  for(const members of groups){
   const geom=page.rows.filter(r=>members.includes(r.sourceId));
   // Median of the entire proven page makes the identity lead comparable
   // to body type, not just the two display-size lead rows.
   const sizes=page.rows.map(r=>r.measuredSizePt).filter((s):s is number=>s!==undefined&&Number.isFinite(s)&&s>=6&&s<=60).sort((a,b)=>a-b);
   if(sizes.length<3)continue;
   const median=sizes[Math.floor(sizes.length/2)],left=Math.min(...geom.map(r=>r.bbox[0]));
   for(const [idx,g] of geom.entries()){
    const original=source.evidence.rows.find(r=>r.sourceId===g.sourceId),current=review.rows.find(r=>r.sourceId===g.sourceId);
    if(!original||!current||current.kind!=="paragraph"||current.date||original.page!==current.page||
        current.observedFont!==original.observedFont||!same(current.runs,original.runs)||!g.measuredSizePt)continue;
    const label=text(current).trim();
    if(page.page===1&&page.rows[0]===g&&g.bbox[1]<page.heightPt*.2&&g.measuredSizePt>=median*1.5&&label.length<=90){
      out.push({sourceId:g.sourceId,page:page.page,kind:"header",reason:"First top-area row has independently larger measured type."});continue;
    }
    if(segment.mode==="columns"&&members===segment.lead)continue; // identity subtitle/contact is not a section
    if(!label||label.length>60||/[.!?;:]$/u.test(label)||/^\s*[•◦▪‣⁃–*]\s+/u.test(label)||
       g.measuredSizePt<median*1.15||Math.abs(g.bbox[0]-left)>.75||g.bbox[2]-g.bbox[0]>page.widthPt*.45)continue;
    // Need an actual independently measured next smaller body row.
    const next=geom[idx+1];if(!next?.measuredSizePt||next.measuredSizePt>=g.measuredSizePt||next.bbox[1]<g.bbox[3]-.75)continue;
    const kind=/^(?:work |professional |relevant )?experience(?: continued)?$/iu.test(label)?"experience-heading":"heading";
    out.push({sourceId:g.sourceId,page:page.page,kind,reason:"Short aligned label in a proven source region, larger than its following body row."});
   }
  }
 }
 return out;
}
export function applyPdfRegionGroup(source:PdfEvidence,review:ImportEvidence,proposal:PdfRegionGroup):ImportEvidence{
 if(!proposePdfRegionGroups(source,review).some(p=>p.sourceId===proposal.sourceId&&p.kind===proposal.kind&&p.page===proposal.page))
  throw Error("Reviewed PDF region grouping changed.");
 return {...review,rows:review.rows.map(row=>row.sourceId===proposal.sourceId?{...row,kind:proposal.kind}:row)};
}
