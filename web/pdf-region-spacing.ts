import {verifyAdoptedPdfRightCellSpan} from "./pdf-adopted-right-cell.ts";
import {proposePdfDateTypography} from "./pdf-date-typography-review.ts";
import {nativeCumulativePitchLeading} from "../packages/word/native-leading.ts";
import {proveNativeFullContinuation} from "./pdf-native-full-continuation.ts";
import {proveMeasuredThirdLeadBaseline} from "./third-lead-baseline.ts";
import {resolvePdfReviewedFace,resolvePdfReviewedSpanFace} from "./historical-font-review.ts";
import {historicalPortableFamilies} from "../packages/fonts/historical.ts";
import {proposePdfRunSizes} from "./pdf-run-size-review.ts";
import {proposePdfRunEmphasis} from "./pdf-run-emphasis.ts";
import {continuationSourceIds,groupedPdfBullet} from "./pdf-continuation-review.ts";
import {provePdfSourceSpaces} from "./pdf-explicit-space-review.ts";
import {verifiedPdfDetailReplay,type TrailingDetailPair} from "./pdf-trailing-detail-review.ts";
import type {ResumeDesign,ResumeNode} from "../packages/domain/types.ts";
import type {ImportEvidence} from "../server/import-evidence.ts";
import {exactBundledPdfFace,type PdfFontEvidence} from "./pdf-font-review.ts";
import {resolveEditableFlowPlan,eligibleFirstDisplayPair,eligibleThirdLeadPair,firstDisplayNodeSha256,firstDisplayGeometrySha256,validateFirstDisplayBox,validateNativeDisplayBaselines,nativeDisplayDocumentSha256,applicableNativeMixedBaselines,applicableNativePitchWitness,applicableNativeAdvanceWitnesses,nativePitchLexicalSha256,applicableNativePdfAdjacent,applicableNativeStyledBlanks,nativeStyledBulletRuns,type NativeStyledBlankWitness,type NativeStyledBlankRow,type NativePdfAdjacentWitness,type NativePdfAdjacentRow,type NativePitchWitness,type NativePitchGroup,type NativePitchRow,type NativeMixedBaselines,type NativeMixedBaselineRow,type NativeDisplayBaselines,type FirstDisplayBox,type ThirdLeadBaseline,type EditableFlowPlan} from "../packages/domain/flow-layout.ts";
import {proposePdfEditableFlow,classifyPdfSourceRegions} from "./pdf-region-review.ts";
import type {ContinuationPair} from "./pdf-continuation-review.ts";
import type {DatePair} from "./pdf-role-date-review.ts";
import {richTextForNode} from "../packages/domain/rich-text.ts";
import type {RegionParagraphMetric} from "./Preview.tsx";
type Input={source:PdfFontEvidence;review:ImportEvidence;provenance:readonly {sourceId:string;blockId:string;page?:number}[];proofChildren:readonly ResumeNode[];children:readonly ResumeNode[];plan:EditableFlowPlan;dates:readonly DatePair[];joins:readonly ContinuationPair[];details?:readonly TrailingDetailPair[]};
export type RegionPitch={blockId:string;lineHeight:number;sourcePitch:number};
export type RegionGap={blockId:string;spaceBefore:number;sourcePitch:number;candidatePitch:number};
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const close=(a:number,b:number,t=.25)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=t;
const round=(n:number,p=100)=>Math.round(n*p)/p;
const flat=(ns:readonly ResumeNode[]):ResumeNode[]=>ns.flatMap(n=>n.hidden?[]:[n,...flat(n.children??[])]);
function links(n:ResumeNode){const out:{text:string;href:string|null}[]=[];for(const r of richTextForNode(n)){const href=r.href??null,last=out.at(-1);if(last&&last.href===href)last.text+=r.text;else out.push({text:r.text,href});}return out;}
const shape=(ns:readonly ResumeNode[]):unknown=>ns.map(n=>({id:n.id,type:n.type,text:n.text,dates:n.dates,hidden:!!n.hidden,trailingDetail:n.trailingDetail?{text:n.trailingDetail.text,href:n.trailingDetail.href}:undefined,links:links(n),children:shape(n.children??[])}));
function observations(i:Input,metrics:readonly RegionParagraphMetric[],allowTerminalWrap=false){
 const {source,review,provenance,proofChildren,children,plan,dates,joins,details}=i;
 if(!same(proposePdfEditableFlow(source,review,provenance,proofChildren,{dates,continuations:joins,details,allowSinglePage:plan.length===1&&plan[0].mode==="single"}),plan)||!same(shape(proofChildren),shape(children)))return [];
 const resolved=resolveEditableFlowPlan(children,plan),regions=classifyPdfSourceRegions(source);if(!resolved||!regions||resolved.length!==regions.length)return [];
 const locations=new Map<string,{segment:number;region:RegionParagraphMetric["region"]}>();
 const assign=(ns:readonly ResumeNode[],segment:number,region:RegionParagraphMetric["region"])=>flat(ns).forEach(n=>locations.set(n.id,{segment,region}));
 resolved.forEach((s,k)=>{if(s.mode==="single")assign(s.main,k,"main");else{assign(s.lead,k,"lead");assign(s.left,k,"left");assign(s.right,k,"right");}});
 const nodes=new Map(flat(children).map(n=>[n.id,n]));
 const mixedSizes=new Map(proposePdfRunSizes(source,review,provenance,proofChildren).map(p=>[p.blockId,p]));
 const mixedEmphasis=new Map(proposePdfRunEmphasis(source,review,provenance,proofChildren).map(p=>[p.blockId,p]));
 return review.rows.flatMap(row=>{
  const refs=provenance.filter(p=>p.sourceId===row.sourceId&&p.page===row.page);
  if(refs.length!==1||row.page===undefined)return [];
  const id=refs[0].blockId,node=nodes.get(id),loc=locations.get(id),page=source.pages.find(p=>p.page===row.page),g=page?.rows.find(g=>g.sourceId===row.sourceId),name=source.observedFaceNames?.[row.sourceId],joinClaim=joins.find(j=>j.firstSourceId===row.sourceId),face=resolvePdfReviewedFace(source,joinClaim?continuationSourceIds(joinClaim):[row.sourceId],name,node?.typography?.font);
  if(!node||!loc||!page||loc.segment!==page.page-1||!g||node.text!==row.runs.map(r=>r.text).join("")||node.dates!==row.date?.text||node.trailingDetail?.text!==row.detail?.text)return [];
  let size=g.measuredSizePt,mixed=false;
  const uniform=!!size&&!!face&&node.typography?.font===face.font&&node.typography.weight===face.weight&&!!node.typography.italic===face.italic&&node.typography.size===size&&!node.richText?.some(r=>r.bold||r.italic);
  if(!uniform){
   if(node.type!=="paragraph"||node.children?.length||row.date||row.detail||joins.some(j=>continuationSourceIds(j).includes(row.sourceId))||!mixedEmphasis.has(id)&&!mixedSizes.has(id)||!node.typography?.font)return [];
   const text=node.text,spans=source.visualEvidence?.rows[row.sourceId];if(!spans?.length)return [];
   const actual=new Array<{weight:number;italic:boolean;size:number|undefined}|undefined>(text.length);let cursor=0;
   for(const run of richTextForNode(node)){for(let k=0;k<run.text.length;k++)if(/\S/u.test(run.text[k]))actual[cursor+k]={weight:run.bold?700:node.typography.weight??400,italic:!!(run.italic||node.typography.italic),size:run.sizePt??node.typography.size};cursor+=run.text.length;}
   if(cursor!==text.length)return [];
   const covered=new Set<number>();let first:{font:string;weight:number;italic:boolean;size:number}|undefined;
   for(const span of spans){if(!span.text.trim())continue;const f=resolvePdfReviewedSpanFace(source,row.sourceId,span,node.typography!.font!),s=span.sizePt;
    if(!f||!s||!Number.isInteger(span.paintIndex)||!Number.isInteger(span.start)||!Number.isInteger(span.end)||text.slice(span.start,span.end)!==span.text||Math.abs(span.bbox[3]-g.bbox[3])>.05||f.font!==node.typography.font)return [];
    first??={...f,size:s};for(let k=span.start;k<span.end;k++)if(/\S/u.test(text[k])){const a=actual[k];if(covered.has(k)||!a||a.weight!==f.weight||a.italic!==f.italic||a.size!==s)return [];covered.add(k);}
   }
   if(!first||first.weight!==node.typography.weight||first.italic!==!!node.typography.italic||first.size!==node.typography.size||actual.some((a,k)=>a&&!covered.has(k)))return [];
   size=first.size;mixed=true;
  }
  if(!size)return [];
  const matching=metrics.filter(m=>m.id===id&&m.segment===loc.segment&&m.region===loc.region);
  if(matching.length!==1)return [];
  const m=matching[0],index=source.evidence.rows.findIndex(r=>r.sourceId===row.sourceId),join=joins.find(j=>j.firstSourceId===row.sourceId),date=dates.find(d=>d.roleSourceId===row.sourceId),detail=details?.find(d=>d.labelSourceId===row.sourceId),expectedLines=join?continuationSourceIds(join).length:1;
  // A source's final independently measured one-line paragraph may still
  // wrap naturally in the editable candidate. Never force-wrap it or use it
  // as a preceding baseline for any other source row.
  const terminal=expectedLines===1&&!join&&!date&&!detail&&node.type==="paragraph"&&page.rows.at(-1)?.sourceId===row.sourceId;
  const terminalWrap=allowTerminalWrap&&terminal&&m.lines===2;
  if(mixed&&node.typography?.font&&Object.hasOwn(historicalPortableFamilies,node.typography.font)){
   const witnessed=m.mixedSourceInk;if(!witnessed||witnessed.map(w=>w.text).join("")!==node.text)return [];
   const expected=richTextForNode(node).flatMap(r=>Array.from(r.text,character=>({character,weight:r.bold?700:node.typography!.weight??400,italic:!!(r.italic||node.typography!.italic),size:r.sizePt??node.typography!.size})));
   const observed=witnessed.flatMap(r=>Array.from(r.text,character=>({character,face:r.face,size:r.sizePt,baseline:r.baselinePt})));
   if(expected.length!==observed.length||expected.some((e,k)=>/\S/u.test(e.character)&&(!observed[k].face||observed[k].face!.font!==node.typography!.font||observed[k].face!.weight!==e.weight||observed[k].face!.italic!==e.italic||e.size===undefined||observed[k].size===undefined||!close(e.size,observed[k].size!,.005)||observed[k].baseline===undefined||!close(observed[k].baseline!,m.baseline,.05))))return [];
  }
  if(index<0||m.lines!==expectedLines&&!terminalWrap||!close(m.size,size,.1)||![m.top,m.height,m.baseline,m.marginBefore,m.left,m.lineHeight].every(Number.isFinite)||m.marginBefore<0)return [];
  let internalPitch:number|undefined;
  if(join){let prior=g;for(const id of continuationSourceIds(join).slice(1)){const next=page.rows.find(r=>r.sourceId===id);if(!next||next.measuredSizePt!==g.measuredSizePt||source.observedFaceNames?.[id]!==name)return [];const d=next.bbox[3]-prior.bbox[3];if(d<size||d>1.5*size||internalPitch!==undefined&&Math.abs(d-internalPitch)>.25)return [];internalPitch??=d;prior=next;}}
  return [{id,index,face,end:index+(join?expectedLines-1:date||detail?1:0),size,name,mixed,sourceLeft:g.bbox[0],sourceBaseline:g.bbox[3],lines:expectedLines,internalPitch,date:!!(date||detail),terminal,terminalWrap,m,...loc}];
 });
}
const neighbors=(a:ReturnType<typeof observations>[number],b:ReturnType<typeof observations>[number])=>a.segment===b.segment&&a.region===b.region&&a.end+1===b.index;
/** A terminal line may use the independently corroborated ordinary source
 * baseline pitch even when natural wrapping has not yet been recovered.
 * This offer is never based on the extra line or on a fit objective. */
function terminalPairs(i:Input,metrics:readonly RegionParagraphMetric[]){
 const rows=observations(i,metrics,true),out:{a:typeof rows[number];b:typeof rows[number];p:number}[]=[];
 for(let k=1;k<rows.length;k++){const a=rows[k-1],b=rows[k],p=b.sourceBaseline-a.sourceBaseline;
  if(a.mixed||b.mixed||!b.terminal||(!b.terminalWrap&&b.m.lines!==1)||a.terminalWrap||a.m.lines!==1||a.date||!neighbors(a,b)||a.name!==b.name||a.size!==b.size||!close(a.sourceLeft,b.sourceLeft,.75)||p<a.size||p>1.35*a.size)continue;
  if(!rows.some(r=>r.id!==a.id&&r.id!==b.id&&r.segment===a.segment&&r.region===a.region&&r.name===a.name&&r.size===a.size&&r.internalPitch!==undefined&&close(r.internalPitch,p,.15)))continue;
  out.push({a,b,p});
 }return out;
}
export function proposeRegionPitches(i:Input,metrics:readonly RegionParagraphMetric[]):RegionPitch[]{
 const rows=observations(i,metrics),out:RegionPitch[]=[];
 const push=(a:typeof rows[number],p:number)=>out.push({blockId:a.id,lineHeight:round(p/a.size,10000),sourcePitch:round(p)});
 for(const a of rows)if(a.internalPitch)push(a,a.internalPitch);
 const pairs:{a:typeof rows[number];b:typeof rows[number];p:number}[]=[];
 for(let k=0;k+1<rows.length;k++){const a=rows[k],b=rows[k+1],p=b.sourceBaseline-a.sourceBaseline;if(a.mixed||b.mixed||!neighbors(a,b)||a.lines!==1||b.lines!==1||a.date||b.date||a.name!==b.name||a.size!==b.size||!close(a.sourceLeft,b.sourceLeft,.75)||p<a.size||p>1.5*a.size)continue;pairs.push({a,b,p});}
 for(const q of pairs){if(!pairs.some(r=>r!==q&&r.a.segment===q.a.segment&&r.a.region===q.a.region&&r.a.name===q.a.name&&r.a.size===q.a.size&&close(r.a.sourceLeft,q.a.sourceLeft,.75)&&close(r.p,q.p,.15)))continue;push(q.a,q.p);push(q.b,q.p);}
 for(const {a,b,p} of terminalPairs(i,metrics)){for(const r of [a,b])if(r.m.lineHeight>p+.05)push(r,p);}
 return out.filter((p,k)=>out.findIndex(q=>q.blockId===p.blockId)===k&&out.every(q=>q.blockId!==p.blockId||close(q.lineHeight,p.lineHeight,.015)));
}
/** A verified larger lead label followed by an independently verified smaller
 * label can use compact leading and a zero ordinary gap. Never reduce font
 * size; the caller must remeasure unchanged wrapping and nonoverlapping ink. */
export function proposeRegionLead(i:Input,metrics:readonly RegionParagraphMetric[]):{pitch:RegionPitch[];gaps:RegionGap[]}{
 const rows=observations(i,metrics),pitch:RegionPitch[]=[],gaps:RegionGap[]=[];
 for(let segment=0;segment<i.plan.length;segment++){
  const leads=metrics.filter(m=>m.segment===segment&&m.region==="lead"),[a,b]=rows.filter(r=>r.segment===segment&&r.region==="lead");
  if(!a||!b||a.mixed||b.mixed||leads[0]!==a.m||leads[1]!==b.m||!neighbors(a,b)||a.lines!==1||b.lines!==1||a.date||b.date||a.size<b.size*1.2||!close(a.sourceLeft,b.sourceLeft,.75)||
     a.m.inkDescentPt===undefined||b.m.inkAscentPt===undefined||!close(a.m.height,a.m.lineHeight)||!close(b.m.height,b.m.lineHeight)||!close(b.m.top-a.m.top,a.m.height+b.m.marginBefore))continue;
  const sourcePitch=b.sourceBaseline-a.sourceBaseline,candidatePitch=b.m.baseline-a.m.baseline;
  if(sourcePitch<b.size*.95||sourcePitch>=a.size||candidatePitch<=sourcePitch+.3)continue;
  const intrinsic=candidatePitch-b.m.marginBefore,need=2*(intrinsic-sourcePitch),ea=Math.max(0,a.m.lineHeight-a.size),eb=Math.max(0,b.m.lineHeight-b.size),available=ea+eb;
  if(available<=0||need<=0)continue;
  const ratio=Math.min(1,need/available);
  pitch.push({blockId:a.id,lineHeight:round(Math.max(1,(a.m.lineHeight-ea*ratio)/a.size),10000),sourcePitch:round(sourcePitch)},{blockId:b.id,lineHeight:round(Math.max(1,(b.m.lineHeight-eb*ratio)/b.size),10000),sourcePitch:round(sourcePitch)});
  gaps.push({blockId:b.id,spaceBefore:0,sourcePitch:round(sourcePitch),candidatePitch:round(candidatePitch)});
 }
 for(let k=1;k<rows.length;k++){
  const a=rows[k-1],b=rows[k],m=a.m,n=b.m;
  if(a.mixed||!b.mixed||a.date||b.date||a.lines<2||!a.internalPitch||b.lines!==1||!neighbors(a,b)||!close(a.sourceLeft,b.sourceLeft,.75)||!close(m.left,n.left,.75)||pitch.some(p=>p.blockId===b.id)||m.lastBaseline===undefined||!Number.isFinite(m.lastBaseline)||!close(m.lastBaseline-m.baseline,(m.lines-1)*m.lineHeight,.35)||!close(n.top-m.top,m.height+n.marginBefore))continue;
  const ordered=metrics.filter(v=>v.segment===a.segment&&v.region===a.region);
  if(ordered.indexOf(n)!==ordered.indexOf(m)+1)continue;
  const sourcePitch=b.sourceBaseline-(a.sourceBaseline+(a.lines-1)*a.internalPitch),candidatePitch=n.baseline-m.lastBaseline;
  if(!close(sourcePitch,a.internalPitch,.25)||sourcePitch<b.size*.95||candidatePitch<=sourcePitch+.3||n.marginBefore<0)continue;
  const intrinsic=candidatePitch-n.marginBefore,need=2*(intrinsic-sourcePitch),available=n.lineHeight-b.size;
  if(!Number.isFinite(need)||need<=.05||available<=.05)continue;
  const ratio=Math.min(1,need/available),lineHeight=round(Math.max(1,(n.lineHeight-available*ratio)/b.size),10000);
  if(lineHeight>=n.lineHeight/b.size-.001)continue;
  pitch.push({blockId:b.id,lineHeight,sourcePitch:round(sourcePitch)});
  gaps.push({blockId:b.id,spaceBefore:0,sourcePitch:round(sourcePitch),candidatePitch:round(candidatePitch)});
 }
 return {pitch,gaps};
}
export function proposeRegionGaps(i:Input,metrics:readonly RegionParagraphMetric[]):RegionGap[]{
 const rows=observations(i,metrics),out:RegionGap[]=[];
 for(let k=1;k<rows.length;k++){const a=rows[k-1],b=rows[k];if(!neighbors(a,b)||!close(a.sourceLeft,b.sourceLeft,Math.max(a.size,b.size)*1.5))continue;
  const m=a.m,n=b.m,ordered=metrics.filter(v=>v.segment===a.segment&&v.region===a.region);
  if(ordered.indexOf(n)!==ordered.indexOf(m)+1||!close(n.top-m.top,m.height+n.marginBefore)||!close(m.left,n.left,Math.max(a.size,b.size)*1.5))continue;
  const sourcePitch=b.sourceBaseline-a.sourceBaseline,candidatePitch=n.baseline-m.baseline,space=n.marginBefore+sourcePitch-candidatePitch;
  if(sourcePitch<Math.min(a.size,b.size)*.95||sourcePitch>Math.max(a.size,b.size)*(a.lines+2)||candidatePitch<=0||space<-.05||space>80||close(space,n.marginBefore,.1))continue;
  out.push({blockId:b.id,sourcePitch,candidatePitch,spaceBefore:round(Math.max(0,space))});
 }
 // Only the first baseline of a naturally wrapped terminal paragraph
 // may participate in a gap; never infer its second source line location.
 for(const {a,b,p} of terminalPairs(i,metrics)){
  const m=a.m,n=b.m,ordered=metrics.filter(v=>v.segment===a.segment&&v.region===a.region);
  if(!close(m.lineHeight,p,.15)||!close(n.lineHeight,p,.15)||ordered.indexOf(n)!==ordered.indexOf(m)+1||!close(n.top-m.top,m.height+n.marginBefore))continue;
  const actual=n.baseline-m.baseline,gap=n.marginBefore+p-actual;
  if(actual<=0||gap<-.05||gap>80||close(gap,n.marginBefore,.1)||out.some(x=>x.blockId===b.id))continue;
  out.push({blockId:b.id,sourcePitch:p,candidatePitch:actual,spaceBefore:round(Math.max(0,gap))});
 }
 // Anchor each first column row independently relative to the last verified
 // lead row. Source and candidate must both have that exact membership;
 // this does not create a cross-column adjacency or a negative gap.
 for(let segment=0;segment<i.plan.length;segment++){
  const lead=metrics.filter(v=>v.segment===segment&&v.region==="lead").at(-1),a=rows.find(r=>r.m===lead);
  if(!a)continue;
  for(const region of ["left","right"] as const){
   const first=metrics.find(v=>v.segment===segment&&v.region===region),b=rows.find(r=>r.m===first);
   if(!b||!first||out.some(g=>g.blockId===b.id))continue;
   const m=a.m,n=b.m;
   if(!close(n.top-m.top,m.height+n.marginBefore))continue;
   const sourcePitch=b.sourceBaseline-a.sourceBaseline,candidatePitch=n.baseline-m.baseline,space=n.marginBefore+sourcePitch-candidatePitch;
   if(sourcePitch<=0||candidatePitch<=0||space<-.05||space>80||close(space,n.marginBefore,.1))continue;
   out.push({blockId:b.id,sourcePitch,candidatePitch,spaceBefore:round(Math.max(0,space))});
  }
 }return out;
}
export function applyRegionSpacing(nodes:readonly ResumeNode[],pitch:readonly RegionPitch[],gaps:readonly RegionGap[]):ResumeNode[]{
 const p=new Map(pitch.map(r=>[r.blockId,r.lineHeight])),g=new Map(gaps.map(r=>[r.blockId,r.spaceBefore]));
 return nodes.map(n=>({...n,...(p.has(n.id)||g.has(n.id)?{typography:{...n.typography,...(p.has(n.id)?{lineHeight:p.get(n.id)!}:{}),...(g.has(n.id)?{spaceBefore:g.get(n.id)!}:{})}}:{}),...(n.children?{children:applyRegionSpacing(n.children,pitch,gaps)}:{})}));
}

export type RegionTop={segment:number;topInsetMm:number;sourceBaseline:number;candidateBaseline:number};
/** Independently recover the first actual baseline on each reviewed source
 * page. No offset is offered for ambiguous initial columns or wrong paper. */
export function proposeRegionTopInsets(i:Input,metrics:readonly RegionParagraphMetric[],design:{paper?:"A4"|"Letter";marginTop?:number;margin?:number;flowPlan?:EditableFlowPlan}):RegionTop[]{
 if(!design.paper||!design.flowPlan||design.flowPlan.length!==i.plan.length)return [];
 const [w,h]=design.paper==="Letter"?[612,792]:[210*72/25.4,297*72/25.4];
 if(i.source.pages.some(p=>p.rotation||Math.abs(p.widthPt-w)>.25||Math.abs(p.heightPt-h)>.25))return [];
 const rows=observations(i,metrics),out:RegionTop[]=[];
 for(let segment=0;segment<i.plan.length;segment++){
  const first=metrics.find(m=>m.segment===segment),r=rows.find(r=>r.m===first),page=i.source.pages[segment],actual=design.flowPlan[segment];
  if(!r||!page||!actual||!first||r.m.region!=="lead"&&r.m.region!=="main"||page.rows[0]?.sourceId!==i.source.evidence.rows[r.index]?.sourceId)continue;
  const current=actual.topInsetMm??design.marginTop??design.margin??16,topInsetMm=round(current+(r.sourceBaseline-first.baseline)*25.4/72);
  if(Number.isFinite(topInsetMm)&&topInsetMm>=0&&topInsetMm<=60&&Math.abs(topInsetMm-current)>.05)out.push({segment,topInsetMm,sourceBaseline:r.sourceBaseline,candidateBaseline:first.baseline});
 }return out;
}
export function applyRegionTopInsets(plan:EditableFlowPlan,top:readonly RegionTop[]):EditableFlowPlan{
 const bySegment=new Map(top.map(p=>[p.segment,p.topInsetMm]));return plan.map((p,i)=>bySegment.has(i)?{...p,topInsetMm:bySegment.get(i)!}:p);
}

/** Source-proven first-display geometry: only reduce a physical line box,
 * not its font, after ordinary regional spacing has matched the first baseline. */
export function proposeRegionFirstDisplayBoxes(i:Input,metrics:readonly RegionParagraphMetric[],design:Partial<ResumeDesign>):{segment:number;box:FirstDisplayBox}[]{
 const rows=observations(i,metrics),out:{segment:number;box:FirstDisplayBox}[]=[];
 const current=design.flowPlan;if(!current||current.length!==i.plan.length)return [];
 for(let segment=0;segment<current.length;segment++){
  const s=current[segment];if(s.mode!=="columns"||s.firstDisplayBox)continue;
  const lead=metrics.filter(m=>m.segment===segment&&m.region==="lead"),[a,b]=rows.filter(r=>r.segment===segment&&r.region==="lead");
  if(!a||!b||a.m!==lead[0]||b.m!==lead[1]||a.id!==s.lead[0]||b.id!==s.lead[1]||a.mixed||b.mixed||!neighbors(a,b)||a.lines!==1||b.lines!==1||a.date||b.date||
     a.m.lineCount!==1||b.m.lineCount!==1||!close(a.sourceLeft,b.sourceLeft,.75)||!close(a.m.left,b.m.left,.75))continue;
  const first=i.children.find(n=>n.id===a.id),next=i.children.find(n=>n.id===b.id);
  if(!eligibleFirstDisplayPair(first,next)||!first||!next)continue;
  const af=a.face,bf=b.face;
  if(!af||!bf||!same(a.m.inkFace,af)||!same(b.m.inkFace,bf))continue;
  const m=a.m,n=b.m;
  if(m.inkAscentPt===undefined||m.inkDescentPt===undefined||n.inkAscentPt===undefined||
     !close(m.height,m.lineHeight,.05)||!close(n.height,n.lineHeight,.05)||!close(m.lineHeight,a.size,.05)||
     !close(n.lineHeight,b.size,.05)||!close(n.marginBefore,0,.05)||!close(n.top-m.top,m.height,.05)||
     !close(m.baseline,a.sourceBaseline,.25))continue;
  const delta=(n.baseline-m.baseline)-(b.sourceBaseline-a.sourceBaseline),normalHeightPt=m.height,heightPt=normalHeightPt-2*delta;
  if(delta<.15||delta>4||heightPt<a.size*.8||heightPt<m.inkAscentPt+m.inkDescentPt+.25||
    n.baseline-m.baseline-m.inkDescentPt-n.inkAscentPt-delta<.25)continue;
  const baseTopInsetMm=s.topInsetMm??design.marginTop??design.margin??16;
  const box:FirstDisplayBox={firstId:first.id,nextId:next.id,firstSha256:firstDisplayNodeSha256(first),nextSha256:firstDisplayNodeSha256(next),geometrySha256:firstDisplayGeometrySha256(design,s),normalHeightPt:round(normalHeightPt,10000),heightPt:round(heightPt,10000),baseTopInsetMm,compensatedTopInsetMm:round(baseTopInsetMm+delta*25.4/72,10000),sourceFirstBaselinePt:a.sourceBaseline,sourceNextBaselinePt:b.sourceBaseline};
  if(validateFirstDisplayBox(box))out.push({segment,box});
 }
 return out;
}
export function applyRegionFirstDisplayBoxes(plan:EditableFlowPlan,boxes:readonly {segment:number;box:FirstDisplayBox}[]):EditableFlowPlan{
 return plan.map((p,i)=>{const found=boxes.filter(x=>x.segment===i);return p.mode==="columns"&&found.length===1?{...p,firstDisplayBox:found[0].box}:p});
}

/** The later source lead pitch is independent of the first-display linebox.
 * Its linked contact row is verified via the actual aggregate one-face glyph
 * witness, never a single-text-node shortcut or an inferred font metric. */
export function proposeRegionThirdLeadBaselines(i:Input,metrics:readonly RegionParagraphMetric[],design:Partial<ResumeDesign>):{segment:number;token:ThirdLeadBaseline}[]{
 const plan=design.flowPlan;if(!plan||plan.length!==i.plan.length)return [];
 const rows=observations(i,metrics),out:{segment:number;token:ThirdLeadBaseline}[]=[];
 for(const [segment,p] of plan.entries()){
  if(p.mode!=="columns"||p.lead.length<3)continue;
  const a=rows.find(r=>r.id===p.lead[1]),b=rows.find(r=>r.id===p.lead[2]);
  if(!a||!b||a.mixed||b.mixed||a.date||b.date||a.lines!==1||b.lines!==1||!neighbors(a,b)||!close(a.sourceLeft,b.sourceLeft,.75))continue;
  const previous=i.children.find(n=>n.id===a.id),next=i.children.find(n=>n.id===b.id);
  const af=a.face,bf=b.face;
  if(!previous||!next||!af||!bf||!same(a.m.texRegionLeadInk?.face,af)||!same(b.m.texRegionLeadInk?.face,bf))continue;
  const token=proveMeasuredThirdLeadBaseline(design,p,segment,previous,next,a.sourceBaseline,b.sourceBaseline,metrics);
  if(token)out.push({segment,token});
 }
 return out;
}

/** Source review when browser's unmodified lineboxes already match the first
 * two source baselines. This witness is only for native Word leading; no
 * browser compaction or page segmentation is persisted. */
export function proposeNativeSourceDisplayBaselines(i:Input,metrics:readonly RegionParagraphMetric[],design:Partial<ResumeDesign>):NativeDisplayBaselines|undefined{
 if(i.plan.length!==1||i.plan[0].mode!=="single"||i.source.pages.length!==1||design.flowPlan||design.layout||design.nativeDisplayBaselines)return;
 const page=i.source.pages[0],paper=design.paper??"A4",width=paper==="A4"?210*72/25.4:612,height=paper==="A4"?297*72/25.4:792;
 if(!close(page.widthPt,width,.75)||!close(page.heightPt,height,.75)||page.rotation)return;
 const rows=observations(i,metrics),[a,b]=rows,first=i.children[0],next=i.children[1];
 if(!a||!b||a.id!==first?.id||b.id!==next?.id||metrics[0]!==a.m||metrics[1]!==b.m||
 !eligibleFirstDisplayPair(first,next)||a.mixed||b.mixed||a.lines!==1||b.lines!==1||a.date||b.date||!neighbors(a,b)||a.region!=="main"||b.region!=="main")return;
 const af=a.name&&exactBundledPdfFace(a.name),bf=b.name&&exactBundledPdfFace(b.name);
 const m=a.m,n=b.m;if(!af||!bf||!same(m.inkFace,af)||!same(n.inkFace,bf)||!close(m.baseline,a.sourceBaseline,.25)||!close(n.baseline,b.sourceBaseline,.25)||
 !close(a.sourceLeft,b.sourceLeft,.75)||!close(a.m.left,b.m.left,.75)||m.lineCount!==1||n.lineCount!==1||m.inkAscentPt===undefined||m.inkDescentPt===undefined||n.inkAscentPt===undefined||n.inkDescentPt===undefined||
 m.baseline-m.inkAscentPt<0||n.baseline-n.inkAscentPt<m.baseline+m.inkDescentPt+.25)return;
 const token:NativeDisplayBaselines={firstId:first.id,nextId:next.id,firstSha256:firstDisplayNodeSha256(first),nextSha256:firstDisplayNodeSha256(next),documentSha256:nativeDisplayDocumentSha256(design,i.children),paper,baseTopInsetMm:design.marginTop??design.margin??16,sourceFirstBaselinePt:a.sourceBaseline,sourceNextBaselinePt:b.sourceBaseline};
 // Optional third contact/next heading source evidence remains independent
 // of the title pair. Browser does not change; require the measured aggregate
 // single-face shapes and independently observed source rows and ink gaps.
 const c=rows[2],d=rows[3],third=i.children[2],following=i.children[3];
 const verified=(r:typeof a,node:ResumeNode)=>{
  const ink=r.m.texRegionLeadInk,f=r.name&&exactBundledPdfFace(r.name);
  return !!ink&&!!f&&same(ink.face,f)&&node.typography?.font===f.font&&node.typography.weight===f.weight&&
    !!node.typography.italic===f.italic&&ink.text===node.text&&close(ink.sizePt,node.typography.size??NaN,.02)&&
    Number.isFinite(ink.ascentPt)&&Number.isFinite(ink.descentPt)&&r.m.lineCount===1&&r.m.lines===1&&r.m.lastBaseline!==undefined&&close(r.m.lastBaseline,r.m.baseline,.05);
 };
 if(c&&d&&third&&following&&c.id===third.id&&d.id===following.id&&metrics[2]===c.m&&metrics[3]===d.m&&
    !c.mixed&&!d.mixed&&!c.date&&!d.date&&c.lines===1&&d.lines===1&&neighbors(b,c)&&neighbors(c,d)&&
    eligibleThirdLeadPair(next,third)&&["paragraph","section"].includes(following.type)&&!following.inlineAfter&&
    verified(b,next)&&verified(c,third)&&verified(d,following)&&
    close(b.sourceLeft,c.sourceLeft,.75)&&close(c.sourceLeft,d.sourceLeft,.75)&&close(b.m.left,c.m.left,.75)&&close(c.m.left,d.m.left,.75)&&
    close(c.m.baseline,c.sourceBaseline,.75)&&close(d.m.baseline,d.sourceBaseline,.75)&&
    close(c.m.marginBefore,third.typography!.spaceBefore!,.05)&&
    c.sourceBaseline-b.sourceBaseline>b.m.texRegionLeadInk!.descentPt+c.m.texRegionLeadInk!.ascentPt!+.25&&
    d.sourceBaseline-c.sourceBaseline>c.m.texRegionLeadInk!.descentPt+d.m.texRegionLeadInk!.ascentPt!+.25){
   token.third={blockId:third.id,followingId:following.id,blockSha256:firstDisplayNodeSha256(third),followingSha256:firstDisplayNodeSha256(following),sourceBaselinePt:c.sourceBaseline,sourceFollowingBaselinePt:d.sourceBaseline};
 }

 return validateNativeDisplayBaselines(token)?token:undefined;
}

/** Actual loaded adopted date and title ink must remain distinct on the
 * same physical baseline. This proves only the selected editable face,
 * not the unresolved original date resource's version. */
export function proveAdoptedRoleDateInk(metric:RegionParagraphMetric,role:ResumeNode,selected:NonNullable<NonNullable<ResumeDesign["typography"]>["date"]>,explicitFamily:string):boolean{
 const loaded=metric.nativeAuthoredInk?.filter(v=>v.part==="date"),title=metric.nativeAuthoredInk?.filter(v=>v.part==="body");
 return role.type==="role"&&!!role.dates&&metric.lines===1&&selected.font===explicitFamily&&selected.font===role.typography?.font&&selected.italic===true&&
  loaded?.length===1&&loaded[0].text===role.dates&&loaded[0].face.font===selected.font&&loaded[0].face.weight===400&&loaded[0].face.italic&&close(loaded[0].sizePt,selected.size!, .005)&&
  !!title?.length&&title.map(v=>v.text).join("").trim()===role.text.trim()&&title.every(v=>v.face.font===role.typography!.font&&v.face.weight===700&&!v.face.italic&&close(v.sizePt,role.typography!.size!, .005))&&
  metric.dateBaselinePt!==undefined&&close(metric.dateBaselinePt,metric.baseline,.05);
}

/** Native-only adjacent pitch proof from the exact accepted source mixed
 * historical paint row and independent multiline source predecessor. */
export function proposeNativeMixedBaselines(i:Input,metrics:readonly RegionParagraphMetric[],design:Partial<ResumeDesign>,explicitAdoptedDateFamily?:string):NativeMixedBaselines|undefined{
 if(!design.flowPlan||design.nativeMixedBaselines||design.layout)return;
 const rows=observations(i,metrics),out:NativeMixedBaselineRow[]=[];
 const lexical=new Set(design.nativeAdvanceWitnesses?.rows.map(row=>row.blockId)??[]);
 for(let k=1;k+1<rows.length&&out.length<8;k++){
  const a=rows[k-1],b=rows[k],c=rows[k+1],m=a.m,n=b.m,q=c.m;
  if([a.id,b.id,c.id].some(id=>lexical.has(id))||a.mixed||!b.mixed||a.date||b.date||a.lines<2||!a.internalPitch||b.lines!==1||c.lines!==1||!neighbors(a,b)||!neighbors(b,c)||m.lastBaseline===undefined||
    !close(a.sourceLeft,b.sourceLeft,.75)||!close(m.left,n.left,.75)||!n.mixedSourceInk||
    !close(m.lastBaseline-m.baseline,(m.lines-1)*m.lineHeight,.35))continue;
  const previous=flat(i.children).find(x=>x.id===a.id),current=flat(i.children).find(x=>x.id===b.id),following=flat(i.children).find(x=>x.id===c.id);
  if(!previous||!current||!following||previous.type!=="paragraph"||current.type!=="paragraph"||previous.children?.length||current.children?.length||
    !current.typography?.font||!Object.hasOwn(historicalPortableFamilies,current.typography.font)||previous.typography?.font!==current.typography.font||
    current.typography.lineHeight!==1||current.typography.spaceBefore!==0)continue;
  const sourcePreviousPitchPt=b.sourceBaseline-(a.sourceBaseline+(a.lines-1)*a.internalPitch),sourceNextPitchPt=c.sourceBaseline-b.sourceBaseline;
  // Existing exact source row geometry and actual mixed per-paint face
  // proof are authoritative; do not fit the target page or infer a line.
  if(!close(sourcePreviousPitchPt,a.internalPitch,.25)||!close(n.baseline-m.lastBaseline,sourcePreviousPitchPt,.75)||
    !close(q.baseline-n.baseline,sourceNextPitchPt,.75))continue;
  const join=i.joins.find(j=>j.firstSourceId===i.source.evidence.rows[a.index]?.sourceId),terminal=i.source.evidence.rows[b.index];
  const previousJustified=!!join&&!!terminal&&!!a.name&&proveNativeFullContinuation(i.source,continuationSourceIds(join),terminal.sourceId,terminal.page!,a.name,a.size);
  const row:NativeMixedBaselineRow={previousId:a.id,blockId:b.id,nextId:c.id,previousSha256:firstDisplayNodeSha256(previous),blockSha256:firstDisplayNodeSha256(current),nextSha256:firstDisplayNodeSha256(following),previousLines:a.lines,sourcePreviousPitchPt,sourceNextPitchPt};
  // Exact source heading to first predecessor baseline; no inferred
  // border, intervening source row, hidden child, or approximate font.
  const h=rows[k-2],heading=h&&flat(i.children).find(x=>x.id===h.id);
  if(h&&heading&&heading.type==="section"&&heading.children?.[0]?.id===previous.id&&
     !heading.dividerAfter&&!heading.pageBreakBefore&&!h.mixed&&!h.date&&h.lines===1&&neighbors(h,a)&&
     heading.typography?.font===previous.typography?.font&&heading.typography?.weight===700&&
     !lexical.has(h.id)&&close(h.sourceLeft,a.sourceLeft,.75)&&close(h.m.left,m.left,.75)&&
     close(m.baseline-h.m.baseline,a.sourceBaseline-h.sourceBaseline,.75)&&
     close(m.marginBefore,previous.typography?.spaceBefore??-1,.05)){
   const entry={headingId:h.id,headingSha256:firstDisplayNodeSha256(heading),sourcePitchPt:a.sourceBaseline-h.sourceBaseline};
   const token={documentSha256:nativeDisplayDocumentSha256(design,i.children),rows:[{...row,entry}]};
   if(applicableNativeMixedBaselines({children:i.children,design:{...design,nativeMixedBaselines:token}}))row.entry=entry;
  }
  // The following role/date has separate verified source paint resources,
  // the same actual observed source baseline and no intervening source row.
  const roleSource=i.source.evidence.rows[c.index],datePair=i.dates.find(d=>d.roleSourceId===roleSource?.sourceId),dateRow=datePair&&i.source.pages.find(p=>p.page===datePair.page)?.rows.find(r=>r.sourceId===datePair.dateSourceId);
  const dateFace=datePair&&resolvePdfReviewedFace(i.source,[datePair.dateSourceId],i.source.observedFaceNames?.[datePair.dateSourceId],design.typography?.date?.font);
  const exactDate=!!dateFace&&dateFace.italic&&dateFace.weight===400&&dateFace.font===following.typography?.font;
  // Date source version may remain unresolved. The title has independently
  // corroborated source paint; the date contributes only the actual selected
  // native ink envelope, never an assertion about the source font version.
  const selectedDate=design.typography?.date,adopted=explicitAdoptedDateFamily&&historicalPortableFamilies[explicitAdoptedDateFamily];
  const baseDate=adopted&&proposePdfDateTypography(i.source,i.review,i.dates,i.provenance,i.proofChildren);
  const adoptedDate=!!adopted&&!!baseDate&&baseDate.font===adopted.fontFamily&&baseDate.italic===true&&selectedDate?.font===explicitAdoptedDateFamily&&
    selectedDate.size===baseDate.size&&adopted.faces.some(f=>f.weight===400&&f.style==="italic")&&
    proveAdoptedRoleDateInk(q,following,selectedDate,explicitAdoptedDateFamily!);
  if(following.type==="role"&&following.dates&&c.date&&!c.mixed&&datePair?.text===following.dates&&dateRow&&(exactDate||adoptedDate)&&
     dateRow.measuredSizePt===following.typography?.size&&close(dateRow.bbox[3],c.sourceBaseline,.05)&&
     close(c.sourceLeft,b.sourceLeft,.75)&&close(q.left,n.left,.75)&&close(q.marginBefore,following.typography?.spaceBefore??-1,.05)){
   const exit={exit:true as const,...(!exactDate&&adoptedDate?{exitDateBasis:"explicit-adopted-date" as const}:{})};
   const token={documentSha256:nativeDisplayDocumentSha256(design,i.children),rows:[{...row,...exit}]};
   if(applicableNativeMixedBaselines({children:i.children,design:{...design,nativeMixedBaselines:token}}))Object.assign(row,exit);
  }
  // Keep the ordinary native baseline witness even when an optional
  // continuation cannot meet its stronger source/semantic guards.
  const optional={...row,previousJustified:true as const};
  if(previousJustified){
    const token={documentSha256:nativeDisplayDocumentSha256(design,i.children),rows:[optional]};
    if(applicableNativeMixedBaselines({children:i.children,design:{...design,nativeMixedBaselines:token}})){out.push(optional);continue;}
  }
  out.push(row);
 }
 if(!out.length)return;
 const token={documentSha256:nativeDisplayDocumentSha256(design,i.children),rows:out};
 return applicableNativeMixedBaselines({children:i.children,design:{...design,nativeMixedBaselines:token}})?token:undefined;
}

/** Explicit native Word quantization review, only after independently
 * measured PDF lines and the selected exact editor line count agree. No
 * terminal-wrap fallback, guessed source lines, or target-page fitting. */
export function proposeNativePitchWitness(i:Input,metrics:readonly RegionParagraphMetric[],design:Partial<ResumeDesign>):NativePitchWitness|undefined{
 if(i.review.format!=="pdf"||!design.flowPlan||design.layout||design.nativePitchWitness)return;
 const nodes=new Map(flat(i.children).map(n=>[n.id,n]));
 const excluded=new Set<string>();
 const lexical=applicableNativeAdvanceWitnesses({children:i.children,design}),exactLexical=lexical&&lexical.basis===undefined&&!lexical.texGlue?new Map(lexical.rows.map(r=>[r.blockId,r])):new Map();
 for(const r of design.nativeAdvanceWitnesses?.rows??[])if(!exactLexical.has(r.blockId))excluded.add(r.blockId);
 for(const r of design.nativeAdvanceWitnesses?.texGlue?.rows??[])excluded.add(r.blockId);
 for(const r of design.nativeMixedBaselines?.rows??[])for(const id of [r.previousId,r.blockId,r.nextId])excluded.add(id);
 for(const n of nodes.values())if(n.inlineAfter)excluded.add(n.inlineAfter);
 const d=design.nativeDisplayBaselines;if(d)for(const id of [d.firstId,d.nextId,d.third?.blockId,d.third?.followingId,...(d.authoredFlow?.rows.map(r=>r.blockId)??[])])if(id)excluded.add(id);
 const rows=observations(i,metrics,false);
 type Proof={observed:typeof rows[number];row:NativePitchRow;node:ResumeNode};
 const eligible=(r:typeof rows[number]):Proof|undefined=>{
  const node=nodes.get(r.id),t=node?.typography,m=r.m;
  if(!node||!t||excluded.has(r.id)||exactLexical.has(r.id)&&r.region!=="main"||r.region==="lead"||r.mixed||r.date||r.terminalWrap||
    !["paragraph","bullet"].includes(node.type)||node.children?.length||node.pageBreakBefore||node.inlineAfter||node.dividerAfter||node.trailingDetail||node.dates||node.style||
    !t.font||!Object.hasOwn(historicalPortableFamilies,t.font)||t.font!==r.face?.font||!t.size||!boundedPitch(t.lineHeight)||!(t.weight===400||t.weight===700)||
    (t.letterSpacing??0)!==0||t.underline||t.strike||t.tabWidth!==undefined||
    richTextForNode(node).some(x=>x.href||x.underline||x.strike||x.spacePt!==undefined&&!exactLexical.has(node.id)||x.sizePt!==undefined&&x.sizePt!==t.size||x.bold&&t.weight!==700||x.italic&&!t.italic)||
    !Number.isInteger(r.lines)||r.lines<1||r.lines>12||m.lines!==r.lines||m.lineCount!==r.lines||!Number.isFinite(m.lastBaseline))return;
  const ink=m.nativeAuthoredInk;
  if(!ink?.length||ink.map(x=>x.text).join("").replace(/\s/gu,"")!==node.text.replace(/\s/gu,"")||
    ink.some(x=>x.part!=="body"||x.face.font!==t.font||x.face.weight!==t.weight||x.face.italic!==!!t.italic||
      !close(x.sizePt,t.size!,.005)||!Number.isFinite(x.ascentPt)||!Number.isFinite(x.descentPt)||x.ascentPt<=0||x.descentPt<0))return;
  const pitch=r.internalPitch??t.size*t.lineHeight;
  if(!close(t.size*t.lineHeight,pitch,.06)||!close(m.lineHeight,pitch,.25)||!close(m.lastBaseline!-m.baseline,(r.lines-1)*pitch,.25))return;
  // The parser's broad row grouping is not itself a strict physical
  // baseline witness. Verify every visible source paint span and its exact
  // resource face/size at each independent source line.
  const page=i.source.pages.find(p=>p.page===r.segment+1);
  if(!page)return;
  for(const sourceRow of i.source.evidence.rows.slice(r.index,r.end+1)){
   const geometry=page.rows.find(x=>x.sourceId===sourceRow.sourceId),spans=i.source.visualEvidence?.rows[sourceRow.sourceId],
     text=sourceRow.runs.map(x=>x.text).join(""),covered=new Set<number>();
   if(!geometry||!spans?.length||!text.trim())return;
   for(const span of spans){
    if(!span.text.trim())continue;
    const face=resolvePdfReviewedSpanFace(i.source,sourceRow.sourceId,span,t.font);
    if(!face||face.font!==t.font||face.weight!==t.weight||face.italic!==!!t.italic||
      span.sizePt===undefined||!close(span.sizePt,t.size,.005)||!close(span.bbox[3],geometry.bbox[3],.05)||
      !Number.isInteger(span.start)||!Number.isInteger(span.end)||span.start<0||span.end>text.length||text.slice(span.start,span.end)!==span.text)return;
    for(let k=span.start;k<span.end;k++)if(/\S/u.test(text[k])){if(covered.has(k))return;covered.add(k);}
   }
   if([...text].length!==text.length||Array.from(text).some((x,k)=>/\S/u.test(x)&&!covered.has(k)))return;
  }
  const lastId=i.source.evidence.rows[r.end]?.sourceId;
  const last=i.source.pages.find(p=>p.page===r.segment+1)?.rows.find(x=>x.sourceId===lastId)?.bbox[3];
  if(last===undefined||!close(last-r.sourceBaseline,(r.lines-1)*pitch,.25))return;
  return {observed:r,node,row:{blockId:r.id,blockSha256:firstDisplayNodeSha256(node),sourceLines:r.lines,previewLines:m.lineCount!,
    sourcePitchPt:round(pitch,10000),sourceFirstBaselinePt:round(r.sourceBaseline,10000),sourceLastBaselinePt:round(last,10000),...(exactLexical.has(r.id)?{sourceLexicalSha256:nativePitchLexicalSha256(exactLexical.get(r.id))}:{})}};
 };
 function boundedPitch(x:unknown):x is number{return typeof x==="number"&&Number.isFinite(x)&&x>=1.1&&x<=1.5;}
 const groups:NativePitchGroup[]=[];let run:Proof[]=[];
 const flush=()=>{
  if(run.length>=2&&run.some(r=>r.row.sourceLines>1&&r.observed.internalPitch!==undefined)){
   const start=run[0].observed;
   const samples=run.map(({node,row})=>({row:{text:node.text+(node.type==="bullet"?" •":""),family:node.typography!.font!,sizePt:node.typography!.size!,weight:node.typography!.weight as 400|700,italic:!!node.typography!.italic,trackingPt:node.typography!.letterSpacing},lineHeight:node.typography!.lineHeight!,sourcePitchPt:row.sourcePitchPt,sourceLines:row.sourceLines}));
   if(start.region!=="lead"&&nativeCumulativePitchLeading(samples))groups.push({segment:start.segment,region:start.region,rows:run.map(r=>r.row)});
  }
  run=[];
 };
 for(const source of rows){
  const p=eligible(source);if(!p){flush();continue;}
  const prev=run.at(-1);
  if(prev){
   const a=prev.observed,b=p.observed,sourceInterval=p.row.sourceFirstBaselinePt-prev.row.sourceLastBaselinePt,
    observedInterval=b.m.baseline-a.m.lastBaseline!;
   const matching=neighbors(a,b)&&a.face?.font===b.face?.font&&a.name===b.name&&a.size===b.size&&
    prev.node.typography?.weight===p.node.typography?.weight&&!!prev.node.typography?.italic===!!p.node.typography?.italic&&
    close(a.sourceLeft,b.sourceLeft,.75)&&close(prev.row.sourcePitchPt,p.row.sourcePitchPt,.05)&&
    sourceInterval>=p.row.sourcePitchPt-.25&&sourceInterval<=80&&close(sourceInterval,observedInterval,.25)&&
    metrics.filter(m=>m.segment===a.segment&&m.region===a.region).findIndex(m=>m.id===b.id)===
    metrics.filter(m=>m.segment===a.segment&&m.region===a.region).findIndex(m=>m.id===a.id)+1;
   if(!matching||run.length>=32)flush();
  }
  run.push(p);
 }
 flush();
 const token:NativePitchWitness={basis:"verified-pdf-source-lines",documentSha256:nativeDisplayDocumentSha256(design,i.children),groups};
 return applicableNativePitchWitness({children:i.children,design:{...design,nativePitchWitness:token}})?token:undefined;
}

/** Verify actual adjacent complete source PDF blocks and independent loaded
 * editor glyphs and line counts. No terminal wrap exception or inherited
 * source version assumption. Source lexical advance proof may coexist since
 * native gap translation does not change text widths or line rules. */
export function proposeNativePdfAdjacent(i:Input,metrics:readonly RegionParagraphMetric[],design:Partial<ResumeDesign>,explicitHistoricalFamily?:string):NativePdfAdjacentWitness|undefined{
 if(i.review.format!=="pdf"||!design.flowPlan||design.layout)return;
 const nodes=new Map(flat(i.children).map(n=>[n.id,n])),rows=observations(i,metrics,false),excluded=new Set<string>();
 for(const x of design.nativeMixedBaselines?.rows??[])for(const id of [x.previousId,x.blockId,x.nextId])excluded.add(id);
 const lexical=applicableNativeAdvanceWitnesses({children:i.children,design}),exactRows=new Set(lexical?.basis===undefined?lexical?.rows.map(r=>r.blockId):[]);
 type Proof={observed:typeof rows[number];row:NativePdfAdjacentRow;descent:number;ascent:number};
 const eligible=(r:typeof rows[number]):Proof|undefined=>{
  const n=nodes.get(r.id),t=n?.typography,m=r.m,ink=m.nativeAuthoredInk;
  if(!n||!t||excluded.has(n.id)||r.segment===0||r.region!=="main"||r.mixed||r.terminalWrap||n.inlineAfter||n.hidden||n.style||
     !["section","paragraph","role","bullet"].includes(n.type)||!t.font||!Object.hasOwn(historicalPortableFamilies,t.font)||t.font!==r.face?.font||!t.size||!(t.weight===400||t.weight===700)||t.underline||t.strike||t.tabWidth!==undefined||(t.letterSpacing??0)!==0||
     richTextForNode(n).some(x=>x.underline||x.strike||x.spacePt!==undefined&&!exactRows.has(n.id)||x.href&&design.typography?.underlineLinks!==false||x.sizePt!==undefined&&x.sizePt!==t.size||x.bold&&t.weight!==700||x.italic&&!t.italic)||
     !ink?.length||m.lines!==r.lines||m.lineCount!==r.lines||!Number.isFinite(m.lastBaseline)||r.lines<1||r.lines>12)return;
  const compact=(x:string)=>x.replace(/\s/gu,"");
  const body=ink.filter(x=>x.part==="body"),dates=ink.filter(x=>x.part==="date"),details=ink.filter(x=>x.part==="detail"),date=design.typography?.date;
  if(compact(body.map(x=>x.text).join(""))!==compact(n.text)||body.some(x=>x.face.font!==t.font||x.face.weight!==t.weight||x.face.italic!==!!t.italic||!close(x.sizePt,t.size!,.005)))return;
  if(n.dates){if(n.type!=="role"||r.lines!==1||!date?.font||date.font!==t.font||date.size!==t.size||!date.italic||compact(dates.map(x=>x.text).join(""))!==compact(n.dates)||dates.some(x=>x.face.font!==date.font||x.face.weight!==400||!x.face.italic||!close(x.sizePt,date.size!, .005)))return;}
  else if(dates.length)return;
  if(n.trailingDetail){const d=n.trailingDetail.typography,reviewRow=i.review.rows.find(x=>x.sourceId===i.source.evidence.rows[r.index]?.sourceId);
   if(n.type!=="paragraph"||n.children?.length||n.dates||n.trailingDetail.href||r.lines!==1||!d?.font||d.font!==t.font||d.size!==t.size||d.weight!==400||!d.italic||!reviewRow||!verifiedPdfDetailReplay(i.source,i.review,reviewRow,i.provenance,i.details??[])||
      compact(details.map(x=>x.text).join(""))!==compact(n.trailingDetail.text)||details.some(x=>x.face.font!==d.font||x.face.weight!==400||!x.face.italic||!close(x.sizePt,d.size!, .005)))return;
  }else if(details.length||r.date&&!n.dates)return;
  if(ink.some(x=>!Number.isFinite(x.ascentPt)||x.ascentPt<=0||!Number.isFinite(x.descentPt)||x.descentPt<0))return;
  if(n.type==="bullet"&&(!m.markerGlyph||m.markerGlyph.glyph!=="•"||m.markerGlyph.font!==t.font||m.markerGlyph.weight!==400||m.markerGlyph.italic||!close(m.markerGlyph.sizePt,t.size,.02)))return;
  // Each source paint independently covers exact text with verified static
  // font resource and physical baseline. Dated roles' separate raw date
  // row must use the independently selected exact date face.
  const page=i.source.pages.find(p=>p.page===r.segment+1);if(!page)return;
  const sourceRows=i.source.evidence.rows.slice(r.index,r.end+1),rightText=n.dates??n.trailingDetail?.text;
  const rightId=n.dates?i.dates.find(x=>x.roleSourceId===sourceRows[0]?.sourceId)?.dateSourceId:n.trailingDetail?i.details?.find(x=>x.labelSourceId===sourceRows[0]?.sourceId)?.detailSourceId:undefined;
  if(rightText&&(!rightId||sourceRows.length!==2||sourceRows[1]?.sourceId!==rightId))return;
  let adoptedRight=false;
  for(const [k,sr] of sourceRows.entries()){
   const geometry=page.rows.find(x=>x.sourceId===sr.sourceId),spans=i.source.visualEvidence?.rows[sr.sourceId],text=sr.runs.map(x=>x.text).join(""),covered=new Set<number>();
   const isRight=!!rightText&&k===sourceRows.length-1&&k>0,weight=isRight?400:t.weight,italic=isRight?true:!!t.italic;
   if(!geometry||!spans?.length||!text.trim()||isRight&&(compact(text)!==compact(rightText!)||!close(geometry.bbox[3],r.sourceBaseline,.05)))return;
   for(const span of spans){if(!span.text.trim())continue;let face=resolvePdfReviewedSpanFace(i.source,sr.sourceId,span,t.font);
    if(!face&&isRight){face=verifyAdoptedPdfRightCellSpan(i.source,sr.sourceId,span,t.font,explicitHistoricalFamily);if(face)adoptedRight=true;}
    if(!face||face.font!==t.font||face.weight!==weight||face.italic!==italic||span.sizePt===undefined||!close(span.sizePt,t.size,.005)||!close(span.bbox[3],geometry.bbox[3],.05)||!Number.isInteger(span.start)||!Number.isInteger(span.end)||span.start<0||span.end>text.length||text.slice(span.start,span.end)!==span.text)return;
    for(let p=span.start;p<span.end;p++)if(/\S/u.test(text[p])){if(covered.has(p))return;covered.add(p);}
   }
   if([...text].length!==text.length||Array.from(text).some((x,p)=>/\S/u.test(x)&&!covered.has(p)))return;
  }
  const last=page.rows.find(x=>x.sourceId===sourceRows.at(-1)?.sourceId)?.bbox[3];
  if(last===undefined||!close(last-r.sourceBaseline,m.lastBaseline!-m.baseline,.25)||r.lines>1&&!r.internalPitch)return;
  return {observed:r,row:{id:n.id,sha256:firstDisplayNodeSha256(n),sourceLines:r.lines,previewLines:m.lineCount!,firstBaselinePt:round(r.sourceBaseline,10000),lastBaselinePt:round(last,10000),...(adoptedRight?{rightCellBasis:"explicit-adopted-face" as const}:{})},descent:Math.max(...ink.map(x=>x.descentPt)),ascent:Math.max(...ink.map(x=>x.ascentPt))};
 };
 const pairs:NativePdfAdjacentWitness["pairs"]=[];
 for(let k=1;k<rows.length;k++){
  const a=eligible(rows[k-1]),b=eligible(rows[k]);if(!a||!b||!neighbors(a.observed,b.observed))continue;
  const before=nodes.get(b.row.id)?.typography?.spaceBefore,target=b.row.firstBaselinePt-a.row.lastBaselinePt;
  if(before===undefined||before<=0||before>24||target<a.descent+b.ascent+.25||target>48||target<6||!close(b.observed.m.baseline-a.observed.m.lastBaseline!,target,.75)||!close(b.observed.m.top-a.observed.m.top,a.observed.m.height+b.observed.m.marginBefore,.1))continue;
  const pair={segment:b.observed.segment,previous:a.row,next:b.row},token:NativePdfAdjacentWitness={basis:"verified-pdf-adjacent-rows",documentSha256:nativeDisplayDocumentSha256(design,i.children),pairs:[pair]};
  if(applicableNativePdfAdjacent({children:i.children,design:{...design,nativePdfAdjacent:token}}))pairs.push(pair);
 }
 if(!pairs.length)return;const token:NativePdfAdjacentWitness={basis:"verified-pdf-adjacent-rows",documentSha256:nativeDisplayDocumentSha256(design,i.children),pairs};
 return applicableNativePdfAdjacent({children:i.children,design:{...design,nativePdfAdjacent:token}});
}

/** Complete source PDF lexical positions of exactly one independently
 * observed line. Existing reviewed literal source blanks and source paint
 * resource bindings are required; source font origin proof is unchanged.
 * Native Word may compensate only those blanks with the same static face. */
export function proposeNativeStyledBlanks(i:Input,metrics:readonly RegionParagraphMetric[],design:Partial<ResumeDesign>):NativeStyledBlankWitness|undefined{
 if(i.review.format!=="pdf"||!design.flowPlan||design.layout||design.typography?.underlineLinks!==false)return;
 const nodes=new Map(flat(i.children).map(n=>[n.id,n])),observed=observations(i,metrics,false),out:NativeStyledBlankRow[]=[];
 for(const r of observed){const n=nodes.get(r.id),t=n?.typography,ink=r.m.nativeAuthoredInk;
  if(!n||!t||!t.font||!Object.hasOwn(historicalPortableFamilies,t.font)||r.segment===0||r.region!=="main"||r.lines!==1||r.m.lines!==1||r.m.lineCount!==1||r.date||r.mixed||r.terminalWrap||!ink?.length||!["paragraph","bullet"].includes(n.type)||n.children?.length||n.trailingDetail||n.dates||n.inlineAfter||n.dividerAfter||n.style||t.weight!==400||t.italic||!t.size||t.strike||t.underline||(t.letterSpacing??0)!==0)continue;
  const linkedBullet=n.type==="bullet",runs=richTextForNode(n);if(!runs.some(x=>x.href||x.underline)||!linkedBullet&&!runs.some(x=>x.spacePt!==undefined)||linkedBullet&&(!runs.some(x=>x.href)||runs.some(x=>x.underline||x.spacePt!==undefined))||runs.map(x=>x.text).join("")!==n.text)continue;
  if(ink.map(x=>x.text).join("").replace(/\s/gu,"")!==n.text.replace(/\s/gu,"")||ink.some(x=>x.part!=="body"||x.face.font!==t.font||x.face.weight!==400||x.face.italic||!close(x.sizePt,t.size!, .005)))continue;
  const raw=i.source.evidence.rows[r.index],rawWords=i.source.visualEvidence?.lexicalWords?.[raw?.sourceId],spans=i.source.visualEvidence?.rows[raw?.sourceId];
  if(!raw||r.index!==r.end||!rawWords||rawWords.length<3||rawWords.length>80||!spans?.length)continue;
  const grouped=linkedBullet?groupedPdfBullet(raw):raw;
  if(!grouped||grouped.runs.map(x=>x.text).join("")!==n.text)continue;
  const omit=linkedBullet?raw.runs.map(x=>x.text).join("").length-n.text.length:0,sourceWords=linkedBullet?rawWords.slice(1):rawWords;
  const sourceSpaces=linkedBullet?provePdfSourceSpaces(i.source,raw.sourceId):undefined;
  if(linkedBullet&&(!sourceSpaces||sourceSpaces.wideSeparators?.length||rawWords[0].text!=="•"||rawWords[0].start!==0||rawWords[1]?.start!==omit||
     !n.listStyle||n.listStyle.marker!=="bullet"||typeof n.listStyle.indent!=="number"||typeof n.listStyle.markerInset!=="number"||
     !close(rawWords[1].leftPt-rawWords[0].leftPt,n.listStyle.indent*t.size-n.listStyle.markerInset,.05)))continue;
  if(!linkedBullet&&runs.length!==sourceWords.length*2-1)continue;
  const rawLink=grouped.runs.flatMap(x=>Array.from(x.text,()=>x.link?.evidence==="exact-annotation-span"?x.link.href:x.link?"unverified":null));
  const editorLink=runs.flatMap(x=>Array.from(x.text,()=>x.href??null));
  if(linkedBullet&&!same(rawLink,editorLink))continue;
  const family=historicalPortableFamilies[t.font],face=family.faces.find(x=>x.weight===400&&x.style==="normal"),version=family.versionId.split("@").at(-1);if(!face||!version)continue;
  const words:NativeStyledBlankRow["words"]=[];let valid=true;
  for(const [j,w] of sourceWords.entries()){
   const word=runs[j*2],blank=runs[j*2+1],next=sourceWords[j+1],paints=spans.filter(p=>p.paintIndex===w.paintIndex&&p.start<=w.start&&p.end>=w.end);
   const exact:ReturnType<typeof resolvePdfReviewedSpanFace>|false=paints.length===1&&resolvePdfReviewedSpanFace(i.source,raw.sourceId,paints[0],t.font);
   if(!exact||exact.font!==t.font||exact.weight!==400||exact.italic||!linkedBullet&&w.text!==word.text||n.text.slice(w.start-omit,w.end-omit)!==w.text||w.faceName!==paints[0].faceName||!close(w.sizePt,t.size,.005)||!close(w.widthPt,w.rightPt-w.leftPt,.001)||!close(paints[0].bbox[3],r.sourceBaseline,.05)||
     (next&&(linkedBullet?!sourceSpaces!.spaces.some(g=>g.offset===w.end&&close(next.leftPt-w.rightPt,g.spacePt,.035)) : !blank||blank.text!==" "||blank.spacePt===undefined||!close(next.leftPt-w.rightPt,blank.spacePt,.035)))){valid=false;break;}
   words.push({start:w.start-omit,end:w.end-omit,sourceWidthPt:w.widthPt,sourceLeftPt:w.leftPt});
  }
  if(!valid)continue;
  const row:NativeStyledBlankRow={...(linkedBullet?{kind:"linked-bullet" as const}:{}),blockId:n.id,blockSha256:firstDisplayNodeSha256(n),font:t.font,sizePt:t.size,assetSha256:face.sha256,version,words};
  if(linkedBullet){const normalized=nativeStyledBulletRuns(n,row);if(!normalized||sourceWords.some((w,j)=>{const paint=spans.find(p=>p.paintIndex===w.paintIndex&&p.start<=w.start&&p.end>=w.end);return !paint?.color||paint.color.toLowerCase()!==(normalized[j*2].color??t.color)?.toLowerCase();}))continue;}
  const witness:NativeStyledBlankWitness={basis:"verified-pdf-styled-blanks",documentSha256:nativeDisplayDocumentSha256(design,i.children),rows:[row]};
  if(applicableNativeStyledBlanks({children:i.children,design:{...design,nativeStyledBlanks:witness}}))out.push(row);
 }
 if(!out.length)return;const token:NativeStyledBlankWitness={basis:"verified-pdf-styled-blanks",documentSha256:nativeDisplayDocumentSha256(design,i.children),rows:out};
 return applicableNativeStyledBlanks({children:i.children,design:{...design,nativeStyledBlanks:token}});
}
