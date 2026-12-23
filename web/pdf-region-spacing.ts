import {proposePdfRunSizes} from "./pdf-run-size-review.ts";
import {proposePdfRunEmphasis} from "./pdf-run-emphasis.ts";
import {continuationSourceIds} from "./pdf-continuation-review.ts";
import type {TrailingDetailPair} from "./pdf-trailing-detail-review.ts";
import type {ResumeDesign,ResumeNode} from "../packages/domain/types.ts";
import type {ImportEvidence} from "../server/import-evidence.ts";
import {exactBundledPdfFace,type PdfFontEvidence} from "./pdf-font-review.ts";
import {resolveEditableFlowPlan,eligibleFirstDisplayPair,firstDisplayNodeSha256,firstDisplayGeometrySha256,validateFirstDisplayBox,type FirstDisplayBox,type EditableFlowPlan} from "../packages/domain/flow-layout.ts";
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
 if(!same(proposePdfEditableFlow(source,review,provenance,proofChildren,{dates,continuations:joins,details}),plan)||!same(shape(proofChildren),shape(children)))return [];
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
  const id=refs[0].blockId,node=nodes.get(id),loc=locations.get(id),page=source.pages.find(p=>p.page===row.page),g=page?.rows.find(g=>g.sourceId===row.sourceId),name=source.observedFaceNames?.[row.sourceId],face=name&&exactBundledPdfFace(name);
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
   for(const span of spans){if(!span.text.trim())continue;const f=span.faceName&&exactBundledPdfFace(span.faceName),s=span.sizePt;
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
  if(index<0||m.lines!==expectedLines&&!terminalWrap||!close(m.size,size,.1)||![m.top,m.height,m.baseline,m.marginBefore,m.left,m.lineHeight].every(Number.isFinite)||m.marginBefore<0)return [];
  let internalPitch:number|undefined;
  if(join){let prior=g;for(const id of continuationSourceIds(join).slice(1)){const next=page.rows.find(r=>r.sourceId===id);if(!next||next.measuredSizePt!==g.measuredSizePt||source.observedFaceNames?.[id]!==name)return [];const d=next.bbox[3]-prior.bbox[3];if(d<size||d>1.5*size||internalPitch!==undefined&&Math.abs(d-internalPitch)>.25)return [];internalPitch??=d;prior=next;}}
  return [{id,index,end:index+(join?expectedLines-1:date||detail?1:0),size,name,mixed,sourceLeft:g.bbox[0],sourceBaseline:g.bbox[3],lines:expectedLines,internalPitch,date:!!(date||detail),terminal,terminalWrap,m,...loc}];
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
  const af=a.name&&exactBundledPdfFace(a.name),bf=b.name&&exactBundledPdfFace(b.name);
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
