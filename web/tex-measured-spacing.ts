import {historicalPortableFamilies} from "../packages/fonts/historical.ts";
import type {PinnedOutlineInk} from "./measure-pinned-tex-outline.ts";
import {proveMeasuredThirdLeadBaseline} from "./third-lead-baseline.ts";
import {sharesInlineHeadingBaseline} from "./inline-heading-metrics.ts";
import {proposeTexEditableFlow} from "./tex-flow-review.ts";
import {validateEditableFlowPlan,eligibleFirstDisplayPair,firstDisplayNodeSha256,firstDisplayGeometrySha256,validateFirstDisplayBox,applicableFirstDisplayBox,validateNativeDisplayBaselines,nativeDisplayDocumentSha256,type NativeDisplayBaselines,type NativeAuthoredFlow,type NativeAuthoredFlowRow,type NativeAuthoredRegions,applicableNativeAuthoredRegions,type ThirdLeadBaseline,type FirstDisplayBox,type EditableFlowPlan,applicableNativeAdvanceWitnesses} from "../packages/domain/flow-layout.ts";
import type {ResumeNode,ResumeDesign,ParagraphDivider} from "../packages/domain/types.ts";
import type {ImportEvidence} from "../server/import-evidence.ts";
import {stageImport} from "../server/import-evidence.ts";
import type {TexTypographySource,TexTypographyProposal} from "./tex-typography-review.ts";
import {richTextForNode} from "../packages/domain/rich-text.ts";
import type {ParagraphMetric,RegionParagraphMetric} from "./Preview.tsx";
import type {TexItemizeMeasuredProposal} from "./tex-itemize-review.ts";
type Metric=ParagraphMetric & Partial<Pick<RegionParagraphMetric,"segment"|"region"|"lines">>;
type Ref={sourceId:string;blockId:string;page?:number};
export type TexMeasuredInput={source:TexTypographySource;review:ImportEvidence;refs:readonly Ref[];proofChildren:readonly ResumeNode[];children:readonly ResumeNode[];typography:TexTypographyProposal;design:Partial<ResumeDesign>;firstOutline?:PinnedOutlineInk;approvedHistoricalAlias?:string};
export type TexMeasuredPitch={blockId:string;lineHeight:number};
export type TexMeasuredGap={blockId:string;spaceBefore:number;sourcePitch:number;candidatePitch:number};
export type TexMeasuredDivider={blockId:string;divider:ParagraphDivider};
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const close=(a:number,b:number,t=.25)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=t;
const round=(n:number,p=100)=>Math.round(n*p)/p;
const authoredFace=(i:TexMeasuredInput,declared:string|undefined,chosen:string|undefined)=>!!chosen&&(chosen===declared||chosen===i.approvedHistoricalAlias&&!!Object.hasOwn(historicalPortableFamilies,chosen)&&historicalPortableFamilies[chosen].fontFamily===declared);
const bounded=(n:unknown,a:number,b:number):n is number=>typeof n==="number"&&Number.isFinite(n)&&n>=a&&n<=b;
const flat=(nodes:readonly ResumeNode[]):ResumeNode[]=>nodes.flatMap(n=>n.hidden?[]:[n,...flat(n.children??[])]);
function links(n:ResumeNode){const out:{text:string;href:string|null}[]=[];for(const r of richTextForNode(n)){const href=r.href??null,last=out.at(-1);if(last&&last.href===href)last.text+=r.text;else out.push({text:r.text,href});}return out;}
const shape=(nodes:readonly ResumeNode[]):unknown=>nodes.map(n=>({id:n.id,type:n.type,text:n.text,dates:n.dates,hidden:!!n.hidden,detail:n.trailingDetail?{text:n.trailingDetail.text,href:n.trailingDetail.href}:undefined,links:links(n),children:shape(n.children??[])}));
const sameRegion=(a:Metric,b:Metric)=>a.segment===b.segment&&a.region===b.region;
function observations(i:TexMeasuredInput,metrics:readonly Metric[]){
 if(i.source.evidence.format!=="latex"||!same(i.source.evidence,i.review)||i.design.layout||!same(shape(i.proofChildren),shape(i.children)))return [];
 const stage=stageImport(i.review),refs=(r:readonly Ref[])=>r.map(({sourceId,blockId,page})=>({sourceId,blockId,page}));
 if(!same(shape(stage.children),shape(i.proofChildren))||!same(refs(stage.provenance),refs(i.refs)))return [];
 const nodes=new Map(flat(i.children).map(n=>[n.id,n]));
 return i.review.rows.flatMap((r,index)=>{
  const hit=i.refs.filter(p=>p.sourceId===r.sourceId),proof=i.source.sourceTypography[r.sourceId];
  if(hit.length!==1||!proof)return [];
  const id=hit[0].blockId,n=nodes.get(id),t=i.typography.rows.find(p=>p.blockId===id)?.typography,m=metrics.filter(m=>m.id===id);
  if(!n||!t?.font||!t.size||m.length!==1||n.typography?.font!==t.font||n.typography.size!==t.size||n.text!==r.runs.map(x=>x.text).join("")||n.dates!==r.date?.text||n.trailingDetail?.text!==r.detail?.text)return [];
  if(![m[0].top,m[0].height,m[0].baseline,m[0].marginBefore].every(Number.isFinite))return [];
  if(n.inlineAfter||m[0].inlineHeadingOf){
   const previous=metrics[metrics.indexOf(m[0])-1];
   if(!previous||n.inlineAfter!==m[0].inlineHeadingOf||!sameRegion(previous,m[0])||!sharesInlineHeadingBaseline(previous,m[0]))return [];
  }
  return [{id,index,sourceId:r.sourceId,node:n,proof,m:m[0]}];
 });
}
/** Only an independently authored paragraph baseline sequence, actual visible
 * one-line ink, and the same verified source font/size can compact display
 * leading. No font shrink or negative margins. */
export function proposeTexCompactLeading(i:TexMeasuredInput,metrics:readonly Metric[]):{pitch:TexMeasuredPitch[];gaps:TexMeasuredGap[]}{
 const rows=observations(i,metrics),pitch:TexMeasuredPitch[]=[],gaps:TexMeasuredGap[]=[];
 if(rows.length<2)return {pitch,gaps};
 for(let k=1;k<rows.length;k++){
  const a=rows[k-1],b=rows[k],p=i.typography.pitches.find(p=>p.blockId===b.id&&p.previousBlockId===a.id),m=a.m,n=b.m;
  if(m.inlineHeadingOf||n.inlineHeadingOf||!p||p.basis!=="literal-paragraph"||p.previousSourceId!==a.sourceId||a.index+1!==b.index||!sameRegion(m,n)||!m.singleLine||!n.singleLine||m.sizePt===undefined||n.sizePt===undefined||m.lineHeightPt===undefined||n.lineHeightPt===undefined||m.inkDescentPt===undefined||n.inkAscentPt===undefined||m.sizePt<n.sizePt*1.2||p.distancePt<n.sizePt*.95||p.distancePt>=m.sizePt||!close(n.top-m.top,m.height+n.marginBefore)||!close(m.height,m.lineHeightPt)||!close(n.height,n.lineHeightPt))continue;
  // Different authored display/body faces may have independent ascenders.
  // Do not compact them based on CSS/requested family alone.
  const matchesFace=(metric:Metric,node:ResumeNode)=>!!metric.inkFace&&metric.inkFace.font===node.typography?.font&&metric.inkFace.weight===node.typography?.weight&&metric.inkFace.italic===!!node.typography?.italic;
  if(a.node.typography?.font!==b.node.typography?.font&&(!matchesFace(m,a.node)||!matchesFace(n,b.node)))continue;
  const actual=n.baseline-m.baseline,need=2*(actual-n.marginBefore-p.distancePt),ea=Math.max(0,m.lineHeightPt-m.sizePt),eb=Math.max(0,n.lineHeightPt-n.sizePt),available=ea+eb;
  if(need<=0||available<=0||actual<=p.distancePt+.3||pitch.some(x=>x.blockId===a.id||x.blockId===b.id))continue;
  const ratio=Math.min(1,need/available);
  pitch.push({blockId:a.id,lineHeight:round(Math.max(1,(m.lineHeightPt-ea*ratio)/m.sizePt),10000)},{blockId:b.id,lineHeight:round(Math.max(1,(n.lineHeightPt-eb*ratio)/n.sizePt),10000)});
  gaps.push({blockId:b.id,spaceBefore:0,sourcePitch:p.distancePt,candidatePitch:actual});
 }
 return {pitch,gaps};
}
export type TexInlineLeading=TexMeasuredPitch & {previousBlockId:string;sourcePitch:number;beforePitch:number};
/** A literal authored inline heading remains part of the preceding paragraph
 * line. Only repeated earlier actual body baselines, exact authored normal
 * pitch, loaded unmodified body/heading faces and actual terminal extra
 * leading warrant a bounded physical inline line-height proposal. */
export function proposeTexInlineLeading(i:TexMeasuredInput,metrics:readonly Metric[]):TexInlineLeading[]{
 const rows=observations(i,metrics),out:TexInlineLeading[]=[];
 for(let k=1;k<rows.length;k++){
  const a=rows[k-1],b=rows[k],m=a.m,n=b.m,w=m.inlineBodyInk,prior=a.proof;
  if(!w||a.index+1!==b.index||b.proof.inlineAfterSourceId!==a.sourceId||b.node.inlineAfter!==a.id||!sameRegion(m,n)||!sharesInlineHeadingBaseline(m,n)||
    !prior.size||!prior.lineHeight||a.node.typography?.lineHeight!==prior.lineHeight||!b.node.typography?.size||
    w.text!==a.node.text||w.face.font!==a.node.typography?.font||w.face.weight!==a.node.typography?.weight||w.face.italic!==!!a.node.typography?.italic||
    !close(w.sizePt,prior.size,.005)||n.inkFace?.font!==b.node.typography?.font||n.inkFace?.weight!==b.node.typography?.weight||n.inkFace?.italic!==!!b.node.typography?.italic||
    !close(n.sizePt??NaN,b.node.typography.size,.005)||!bounded(n.inkAscentPt,.01,60)||!bounded(n.inkDescentPt,0,30)||
    w.baselines.length!==m.lineCount||w.baselines.length<3||w.lineMembership.length!==w.baselines.length||w.lineMembership.join("")!==w.text.replace(/\s/gu,""))continue;
  {
   const p=prior.size*prior.lineHeight,ratio=p/b.node.typography!.size!,target=round(Math.max(1,ratio),10000);
   const beforePitch=w.baselines.at(-1)!-w.baselines.at(-2)!;
   if(ratio<.998||ratio>3||!n.lineHeightPt||target>=n.lineHeightPt/b.node.typography.size-.05||
     w.baselines.slice(1,-1).some((y,j)=>!close(y-w.baselines[j],p,.15))||beforePitch<=p+.3)continue;
   out.push({blockId:b.id,previousBlockId:a.id,lineHeight:target,sourcePitch:p,beforePitch});
  }
 }
 return out;
}
export function validateTexInlineLeading(proposals:readonly TexInlineLeading[],before:readonly Metric[],after:readonly Metric[]):boolean{
 return proposals.every(p=>{
  const a=before.find(m=>m.id===p.previousBlockId),b=after.find(m=>m.id===p.previousBlockId),oldHeading=before.find(m=>m.id===p.blockId),h=after.find(m=>m.id===p.blockId),x=a?.inlineBodyInk,y=b?.inlineBodyInk;
  if(!a||!b||!h||!oldHeading?.inkFace||!same(oldHeading.inkFace,h.inkFace)||!close(oldHeading.sizePt??NaN,h.sizePt??NaN,.005)||!x||!y||!same(x.face,y.face)||x.text!==y.text||!close(x.sizePt,y.sizePt,.005)||!sameRegion(b,h)||!sharesInlineHeadingBaseline(b,h)||
     y.baselines.length!==x.baselines.length||!same(x.lineMembership,y.lineMembership)||y.baselines.slice(0,-1).some((v,j)=>!close(v,x.baselines[j],.05))||
     !bounded(h.inkAscentPt,.01,60)||!bounded(h.inkDescentPt,0,30)||!close(h.lineHeightPt??NaN,(h.sizePt??NaN)*p.lineHeight,.05))return false;
  const actual=y.baselines.at(-1)!-y.baselines.at(-2)!;
  return actual>=p.sourcePitch-.25&&Math.abs(actual-p.sourcePitch)<Math.abs(p.beforePitch-p.sourcePitch)-.2&&
    actual>=y.descentPt+Math.max(y.ascentPt,h.inkAscentPt)-.1;
 });
}
export function proposeTexMeasuredDividers(i:TexMeasuredInput,metrics:readonly Metric[]):TexMeasuredDivider[]{
 return observations(i,metrics).flatMap(({id,node,m})=>{
  const d=i.typography.dividers.find(d=>d.blockId===id);if(!d||node.dividerAfter||!["section","header","paragraph","subtitle"].includes(node.type)||node.dates||node.trailingDetail||!/^#[0-9a-f]{6}$/iu.test(d.color)||!bounded(d.widthPt,.25,3)||!bounded(d.baselineDistancePt,0,30))return [];
  const below=m.top+m.height-m.baseline,gap=d.baselineDistancePt-below-d.widthPt/2;
  if(!bounded(below,0,24)||!bounded(gap,0,24))return [];
  return [{blockId:id,divider:{color:d.color,widthPt:d.widthPt,gapPt:round(gap,1000)}}];
 });
}
export function proposeTexMeasuredGaps(i:TexMeasuredInput,metrics:readonly Metric[]):TexMeasuredGap[]{
 const rows=observations(i,metrics),out:TexMeasuredGap[]=[];
 for(let k=1;k<rows.length;k++){
  const a=rows[k-1],b=rows[k],p=i.typography.pitches.find(p=>p.blockId===b.id&&p.previousBlockId===a.id),m=a.m,n=b.m;
  if(n.inlineHeadingOf||!p||!bounded(p.distancePt,1,100)||p.previousSourceId!==a.sourceId||a.index+1!==b.index||!sameRegion(m,n)||m.lastBaseline===undefined)continue;
  const ordered=metrics.filter(r=>sameRegion(r,m));if(ordered.indexOf(n)!==ordered.indexOf(m)+1||!close(n.top-m.top,m.height+n.marginBefore))continue;
  const actual=n.baseline-m.lastBaseline,gap=n.marginBefore+p.distancePt-actual;
  if(actual<=0||!bounded(gap,-.05,80)||close(gap,n.marginBefore,.1))continue;
  out.push({blockId:b.id,spaceBefore:round(Math.max(0,gap)),sourcePitch:p.distancePt,candidatePitch:actual});
 }
 return out;
}
export function applyTexMeasuredGeometry(nodes:readonly ResumeNode[],pitch:readonly TexMeasuredPitch[],gaps:readonly TexMeasuredGap[],dividers:readonly TexMeasuredDivider[]):ResumeNode[]{
 const p=new Map(pitch.map(x=>[x.blockId,x.lineHeight])),g=new Map(gaps.map(x=>[x.blockId,x.spaceBefore])),d=new Map(dividers.map(x=>[x.blockId,x.divider]));
 return nodes.map(n=>({...n,...(p.has(n.id)||g.has(n.id)?{typography:{...n.typography,...(p.has(n.id)?{lineHeight:p.get(n.id)!}:{}),...(g.has(n.id)?{spaceBefore:g.get(n.id)!}:{})}}:{}),...(d.has(n.id)?{dividerAfter:d.get(n.id)!}:{}),...(n.children?{children:applyTexMeasuredGeometry(n.children,pitch,gaps,dividers)}:{})}));
}

export function applyTexMeasuredItemize(nodes:readonly ResumeNode[],proposals:readonly TexItemizeMeasuredProposal[]):ResumeNode[]{
 const map=new Map(proposals.map(p=>[p.listId,p]));
 return nodes.map(n=>{const p=map.get(n.id);return {...n,...(p&&n.type==="list"&&!n.listStyle?{listStyle:{marker:"bullet" as const,indent:p.indent,markerInset:p.markerInset,...(p.color&&/^#[0-9a-f]{6}$/iu.test(p.color)?{color:p.color}:{})}}:{}),...(n.children?{children:applyTexMeasuredItemize(n.children,proposals)}:{})};});
}


/** A pinned adopted face's nominal unhinted glyph geometry is independent
 * of Canvas raster quantization. Require the same reviewed source row and
 * actual loaded face; otherwise retain the established ordinary witness. */
function firstDisplayAscent(i:TexMeasuredInput,node:ResumeNode,metric:Metric):number{
 const o=i.firstOutline,f=metric.inkFace;
 if(o&&f&&o.text===node.text&&close(o.sizePt,node.typography?.size??NaN,.001)&&close(o.sizePt,metric.sizePt??NaN,.02)&&
    o.face.font===node.typography?.font&&o.face.weight===node.typography?.weight&&o.face.italic===!!node.typography?.italic&&
    same(o.face,f)&&/^[a-f0-9]{64}$/u.test(o.assetSha256)&&bounded(o.ascentPt,.01,60)&&bounded(o.descentPt,0,24)&&
    close(o.ascentPt,metric.inkAscentPt??NaN,.75)&&close(o.descentPt,metric.inkDescentPt??NaN,.75))return o.ascentPt;
 return metric.inkAscentPt!;
}
/** The first standard article box begins at max(topskip, actual loaded
 * glyph ascent). Recover only the first physical segment's normal-flow
 * inset; authored margins and the exact remaining region plan stay intact. */
export function proposeTexMeasuredTopInset(i:TexMeasuredInput,metrics:readonly Metric[]):{plan:EditableFlowPlan;expectedBaseline:number}|undefined{
 const top=i.typography.topSkip,margin=i.typography.margins?.marginTop;
 if(!top||!bounded(margin,0,60)||i.design.marginTop!==margin||i.design.paper!==i.source.declaredPaper)return;
 const obs=observations(i,metrics),first=metrics[0],r=obs.find(row=>row.index===0&&row.id===top.blockId&&row.m===first);
 if(!r||!first||!same(r.proof.topSkip,{distancePt:top.distancePt,basis:top.basis})||!bounded(top.distancePt,9.96,9.97)||i.children[0]?.id!==r.id||!first.singleLine||!first.inkFace||!bounded(first.inkAscentPt,.01,60)||!bounded(first.sizePt,6,60)||!close(first.sizePt,r.node.typography?.size??NaN,.02)||
   first.inkFace.font!==r.node.typography?.font||first.inkFace.weight!==r.node.typography?.weight||first.inkFace.italic!==!!r.node.typography?.italic)return;
 const existing=i.design.flowPlan;
 if(existing){
  if(!validateEditableFlowPlan(i.children,existing)||!same(proposeTexEditableFlow(i.source,i.review,i.refs,i.proofChildren,i.design),existing))return;
  const segment=existing[0];
  if(segment.topInsetMm!==undefined&&segment.topInsetMm!==margin)return;
  if(first.segment!==0||(segment.mode==="columns"?(first.region!=="lead"||segment.lead[0]!==r.id):(first.region!=="main"||segment.blocks[0]!==r.id)))return;
 }else if(first.segment!==undefined||first.region!==undefined)return;
 const expectedBaseline=margin*72/25.4+Math.max(top.distancePt,firstDisplayAscent(i,r.node,first));
 const inset=round(margin+(expectedBaseline-first.baseline)*25.4/72,1000);
 if(!bounded(inset,0,60)||Math.abs(inset-margin)>3||Math.abs(expectedBaseline-first.baseline)<=.025)return;
 const plan:EditableFlowPlan=existing?existing.map((segment,k)=>k===0?{...segment,topInsetMm:inset}:segment):
   [{mode:"single",newPage:false,blocks:i.children.filter(n=>!n.hidden).map(n=>n.id),topInsetMm:inset}];
 return validateEditableFlowPlan(i.children,plan)?{plan,expectedBaseline}:undefined;
}

/** Combine independently verified physical first boxes of explicitly authored
 * pages. Each segment starts at its own article top skip, never at a guessed
 * absolute offset. Preserve the user's global margin, source page membership
 * and all other region/column settings. */
export function proposeTexMeasuredTopInsets(i:TexMeasuredInput,metrics:readonly Metric[]):{plan:EditableFlowPlan;anchors:{blockId:string;segment:number;expectedBaseline:number}[]}|undefined{
 const first=proposeTexMeasuredTopInset(i,metrics);
 const anchors:{blockId:string;segment:number;expectedBaseline:number}[]=first&&i.typography.topSkip?[{blockId:i.typography.topSkip.blockId,segment:0,expectedBaseline:first.expectedBaseline}]:[];
 const existing=i.design.flowPlan,margin=i.typography.margins?.marginTop;
 let plan=first?.plan??existing;
 if(existing&&plan&&bounded(margin,0,60)&&i.design.marginTop===margin&&i.design.paper===i.source.declaredPaper&&
    validateEditableFlowPlan(i.children,existing)&&same(proposeTexEditableFlow(i.source,i.review,i.refs,i.proofChildren,i.design),existing)){
  const obs=observations(i,metrics),updates=new Map<number,number>();
  for(const top of i.typography.pageTopSkips??[]){
   const row=obs.find(r=>r.sourceId===top.sourceId&&r.id===top.blockId),m=row?.m;
   if(!row||!m||!bounded(top.distancePt,9.96,9.97)||top.basis!=="literal-article-page-heading"||
      !same(row.proof.topSkip,{distancePt:top.distancePt,basis:top.basis})||!m.singleLine||!m.inkFace||
      !bounded(m.inkAscentPt,.01,60)||!bounded(m.sizePt,6,60)||!close(m.sizePt,row.node.typography?.size??NaN,.02)||
      m.inkFace.font!==row.node.typography?.font||m.inkFace.weight!==row.node.typography?.weight||
      m.inkFace.italic!==!!row.node.typography?.italic||m.region!=="main"||m.segment===undefined||m.segment<=0||
      metrics.find(x=>x.segment===m.segment)!==m||row.node.type!=="section"||row.node.inlineAfter)continue;
   const segment=existing[m.segment],sourceSegment=i.source.sourceFlow?.segments[m.segment];
   if(!segment||segment.mode!=="single"||!segment.newPage||segment.blocks[0]!==row.id||segment.topInsetMm!==undefined&&segment.topInsetMm!==margin||
      !sourceSegment||sourceSegment.mode!=="single"||!sourceSegment.newPage||sourceSegment.blocks[0]!==row.sourceId||updates.has(m.segment))continue;
   const expectedBaseline=margin*72/25.4+Math.max(top.distancePt,m.inkAscentPt);
   const inset=round(margin+(expectedBaseline-m.baseline)*25.4/72,1000);
   if(!bounded(inset,0,60)||Math.abs(inset-margin)>3||Math.abs(expectedBaseline-m.baseline)<=.025)continue;
   updates.set(m.segment,inset);anchors.push({blockId:row.id,segment:m.segment,expectedBaseline});
  }
  if(updates.size)plan=plan.map((segment,k)=>updates.has(k)?{...segment,topInsetMm:updates.get(k)!}:segment);
 }
 return anchors.length&&plan&&validateEditableFlowPlan(i.children,plan)?{plan,anchors}:undefined;
}

// The independently recognized top-aligned literal minipage pair has a
// zero-height reference at its first glue. The nested left colorbox is a
// single first box, whose height above that reference is fboxsep. For the
// outer paragraph, TeX inserts its normal baseline skip only when previous
// depth plus the next box height does not exceed that skip. The browser
// supplies the actual visible static-face glyph witness, not a guessed
// position, and the final viewport must validate the three anchors.
export function proposeTexColumnEntrance(i:TexMeasuredInput,metrics:readonly RegionParagraphMetric[],actualPlan:EditableFlowPlan):{plan:EditableFlowPlan;gaps:TexMeasuredGap[];anchors:{blockId:string;segment:number;expectedBaseline:number;expectedPanelTop?:number}[]}|undefined{
 const proof=i.source.sourceFlow?.columnEntrance,base=i.design.flowPlan;
 if(!proof||!base||!same(proposeTexEditableFlow(i.source,i.review,i.refs,i.proofChildren,i.design),base)||
    !validateEditableFlowPlan(i.children,actualPlan)||!same(base.map(({topInsetMm,...rest})=>rest),actualPlan.map(({topInsetMm,...rest})=>rest)))return;
 const segment=actualPlan[0],original=i.source.sourceFlow?.segments[0];
 if(segment?.mode!=="columns"||!segment.leftPanel||original?.mode!=="columns"||!original.leftPanel||
    segment.leftPanel.startPt!==undefined||!same(segment.leftPanel,original.leftPanel))return;
 const observed=observations(i,metrics),lead=observed.find(r=>r.sourceId===proof.leadId),left=observed.find(r=>r.sourceId===proof.leftId),right=observed.find(r=>r.sourceId===proof.rightId);
 if(!lead||!left||!right||segment.lead.at(-1)!==lead.id||segment.left[0]!==left.id||segment.right[0]!==right.id||
    lead.m.segment!==0||lead.m.region!=="lead"||left.m.segment!==0||left.m.region!=="left"||right.m.segment!==0||right.m.region!=="right"||
    left.node.type!=="section"||right.node.type!=="section"||lead.node.inlineAfter||left.node.inlineAfter||right.node.inlineAfter||
    lead.node.dates||lead.node.trailingDetail||left.node.dates||right.node.dates||left.m.inlineHeadingOf||right.m.inlineHeadingOf)return;
 const lm=lead.m as RegionParagraphMetric,am=left.m as RegionParagraphMetric,bm=right.m as RegionParagraphMetric,ink=lm.texRegionLeadInk;
 const faceMatches=(face:{font:string;weight:number;italic:boolean}|undefined,n:ResumeNode)=>!!face&&face.font===n.typography?.font&&face.weight===n.typography?.weight&&face.italic===!!n.typography?.italic;
 if(lm.lines!==1||lm.lineCount!==1||!ink||!faceMatches(ink.face,lead.node)||ink.text!==lead.node.text||
    !close(ink.sizePt,lead.proof.size??NaN,.02)||!close(ink.sizePt,lead.node.typography?.size??NaN,.02)||
    !bounded(ink.descentPt,0,12)||!bounded(lm.lastBaseline,0,900)||!close(lm.lastBaseline,lm.baseline,.05)||
    !bounded(proof.baselinePt,8,24)||!bounded(proof.paragraphGapPt,0,12)||!bounded(proof.outerSkipPt,0,24)||
    !bounded(proof.framePt,2.98,3)||!bounded(proof.innerSkipPt,0,24)||!bounded(proof.leftSkipPt,0,24)||!bounded(proof.rightSkipPt,0,24)||
    !close(lead.proof.lineHeight!*lead.proof.size!,proof.baselinePt,.02)||lead.proof.weight!==400||lead.proof.italic===true||
    ink.descentPt+proof.framePt>proof.baselinePt-.25||!close(segment.leftPanel.paddingPt[0],proof.framePt+proof.innerSkipPt,.025)||
    !am.singleLine||!bm.singleLine||am.lines!==1||bm.lines!==1||!faceMatches(am.inkFace,left.node)||!faceMatches(bm.inkFace,right.node)||
    !bounded(am.inkAscentPt,.01,24)||!bounded(bm.inkAscentPt,.01,24)||!bounded(am.panelTop,0,900)||
    !close(am.sizePt??NaN,left.proof.size??NaN,.02)||!close(bm.sizePt??NaN,right.proof.size??NaN,.02))return;
 // TeX default lineskiplimit=0pt, already proved by the supported
 // standard-kernel closed command set. No source font size is changed.
 const common=lm.lastBaseline+proof.baselinePt+proof.paragraphGapPt+proof.outerSkipPt;
 const expectedPanelTop=common-proof.framePt,expectedLeft=common+proof.innerSkipPt+proof.leftSkipPt+am.inkAscentPt,
   expectedRight=common+proof.rightSkipPt+bm.inkAscentPt;
 const start=expectedPanelTop-am.panelTop;
 const leftGap=am.marginBefore+expectedLeft-am.baseline-start,rightGap=bm.marginBefore+expectedRight-bm.baseline;
 if(!bounded(start,-.025,30)||!bounded(leftGap,-.025,30)||!bounded(rightGap,-.025,30)||
    expectedPanelTop<lm.lastBaseline+ink.descentPt+.25||
    expectedLeft-am.inkAscentPt<expectedPanelTop+segment.leftPanel.paddingPt[0]-.025||
    ![start,leftGap,rightGap].every(Number.isFinite))return;
 const next:EditableFlowPlan=actualPlan.map((p,index)=>index===0?{...segment,leftPanel:{...segment.leftPanel!,startPt:round(Math.max(0,start),1000)}}:p);
 if(!validateEditableFlowPlan(i.children,next))return;
 return {plan:next,gaps:[
  {blockId:left.id,spaceBefore:round(Math.max(0,leftGap),1000),sourcePitch:expectedLeft-lm.lastBaseline,candidatePitch:am.baseline-lm.lastBaseline},
  {blockId:right.id,spaceBefore:round(Math.max(0,rightGap),1000),sourcePitch:expectedRight-lm.lastBaseline,candidatePitch:bm.baseline-lm.lastBaseline}],
 anchors:[{blockId:left.id,segment:0,expectedBaseline:expectedLeft,expectedPanelTop},{blockId:right.id,segment:0,expectedBaseline:expectedRight}]};
}

/** The same optional reviewed first-display box shared with PDF import, but
 * only on an independently authored literal TeX topskip and paragraph pitch.
 * The full reviewed fonts, source IDs, root membership and ordinary metrics
 * are still required. No measured source PDF or guessed position is used. */
export function proposeTexFirstDisplayBox(i:TexMeasuredInput,metrics:readonly RegionParagraphMetric[],actualPlan:EditableFlowPlan):{plan:EditableFlowPlan;box:FirstDisplayBox}|undefined{
 const base=i.design.flowPlan,top=i.typography.topSkip,margin=i.typography.margins?.marginTop;
 if(!base||!top||!bounded(margin,0,60)||i.design.marginTop!==margin||i.design.paper!==i.source.declaredPaper||
    !same(proposeTexEditableFlow(i.source,i.review,i.refs,i.proofChildren,i.design),base)||!validateEditableFlowPlan(i.children,actualPlan))return;
 const ordinary=(p:EditableFlowPlan)=>p.map(s=>{
  const {topInsetMm,...rest}=s;
  if(rest.mode!=="columns")return rest;
  const {firstDisplayBox,leftPanel,...column}=rest;
  const padding=leftPanel&&(({startPt,...r})=>r)(leftPanel);
  return {...column,...(padding?{leftPanel:padding}:{})};
 });
 if(!same(ordinary(base),ordinary(actualPlan)))return;
 const segment=actualPlan[0],sourceSegment=i.source.sourceFlow?.segments[0];
 if(segment?.mode!=="columns"||segment.firstDisplayBox||sourceSegment?.mode!=="columns"||sourceSegment.lead.length<2||
    segment.lead.length<2||segment.topInsetMm===undefined||!bounded(top.distancePt,9.96,9.97)||top.basis!=="literal-article-first-display")return;
 const observed=observations(i,metrics),first=observed.find(r=>r.id===segment.lead[0]),next=observed.find(r=>r.id===segment.lead[1]);
 if(!first||!next||first.index!==0||next.index!==1||first.id!==top.blockId||first.sourceId!==sourceSegment.lead[0]||next.sourceId!==sourceSegment.lead[1]||
    !same(first.proof.topSkip,{distancePt:top.distancePt,basis:top.basis})||!eligibleFirstDisplayPair(first.node,next.node))return;
 const pitch=i.typography.pitches.find(p=>p.blockId===next.id&&p.previousBlockId===first.id&&p.previousSourceId===first.sourceId&&p.basis==="literal-paragraph");
 if(!pitch||!same(next.proof.baselinePitch,{previousSourceId:first.sourceId,distancePt:pitch.distancePt,basis:pitch.basis})||!bounded(pitch.distancePt,10,24))return;
 const m=first.m as RegionParagraphMetric,n=next.m as RegionParagraphMetric,lead=metrics.filter(row=>row.segment===0&&row.region==="lead");
 const faceMatches=(metric:RegionParagraphMetric,node:ResumeNode)=>!!metric.inkFace&&metric.inkFace.font===node.typography?.font&&metric.inkFace.weight===node.typography?.weight&&metric.inkFace.italic===!!node.typography?.italic;
 if(lead[0]!==m||lead[1]!==n||!m.singleLine||!n.singleLine||m.lines!==1||n.lines!==1||m.lineCount!==1||n.lineCount!==1||
    !faceMatches(m,first.node)||!faceMatches(n,next.node)||!bounded(m.sizePt,18,60)||!bounded(n.sizePt,6,24)||
    !bounded(m.inkAscentPt,.01,60)||!bounded(m.inkDescentPt,0,24)||!bounded(n.inkAscentPt,.01,24)||
    !close(m.sizePt,first.proof.size??NaN,.02)||!close(n.sizePt,next.proof.size??NaN,.02)||!close(m.height,m.sizePt,.05)||!close(n.height,n.sizePt,.05)||
    !close(m.height,m.lineHeightPt??NaN,.05)||!close(n.height,n.lineHeightPt??NaN,.05)||!close(n.marginBefore,0,.05)||!close(n.top-m.top,m.height,.05)||!close(m.left,n.left,.05))return;
 const sourceFirst=margin*72/25.4+Math.max(top.distancePt,firstDisplayAscent(i,first.node,m)),sourceNext=sourceFirst+pitch.distancePt;
 if(!close(m.baseline,sourceFirst,.25))return;
 const reduction=(n.baseline-m.baseline-pitch.distancePt),normalHeight=m.height,height=normalHeight-2*reduction;
 if(!bounded(reduction,.15,4)||height<m.sizePt*.8||height<m.inkAscentPt+m.inkDescentPt+.25||
    n.baseline-m.baseline-m.inkDescentPt-n.inkAscentPt-reduction<.25)return;
 const box:FirstDisplayBox={firstId:first.id,nextId:next.id,firstSha256:firstDisplayNodeSha256(first.node),nextSha256:firstDisplayNodeSha256(next.node),geometrySha256:firstDisplayGeometrySha256(i.design,segment),normalHeightPt:round(normalHeight,10000),heightPt:round(height,10000),baseTopInsetMm:segment.topInsetMm,compensatedTopInsetMm:round(segment.topInsetMm+reduction*25.4/72,10000),sourceFirstBaselinePt:sourceFirst,sourceNextBaselinePt:sourceNext};
 if(!validateFirstDisplayBox(box))return;
 const plan:EditableFlowPlan=actualPlan.map((s,k)=>k===0?{...segment,firstDisplayBox:box}:s);
 return validateEditableFlowPlan(i.children,plan)?{plan,box}:undefined;
}

/** The third ordinary lead baseline follows an independently parsed literal
 * paragraph pitch, with the previous absolute source anchor established by
 * the verified first-display proof. This is not a guessed native font box. */
export function proposeTexThirdLeadBaseline(i:TexMeasuredInput,metrics:readonly RegionParagraphMetric[],actualPlan:EditableFlowPlan):ThirdLeadBaseline|undefined{
 const base=i.design.flowPlan,segment=actualPlan[0],source=i.source.sourceFlow?.segments[0];
 if(!base||!same(proposeTexEditableFlow(i.source,i.review,i.refs,i.proofChildren,i.design),base)||!validateEditableFlowPlan(i.children,actualPlan)||
    segment?.mode!=="columns"||source?.mode!=="columns"||segment.lead.length<3||source.lead.length<3||segment.thirdLeadBaseline)return;
 // Same reviewed topology and horizontal source geometry; the actual page
 // may have already accepted independent top/panel/first-display geometry.
 const ordinary=(p:EditableFlowPlan)=>p.map(s=>{const {topInsetMm,...rest}=s;if(rest.mode!=="columns")return rest;
  const {firstDisplayBox,thirdLeadBaseline,leftPanel,...column}=rest,padding=leftPanel&&(({startPt,...r})=>r)(leftPanel);
  return {...column,...(padding?{leftPanel:padding}:{})};});
 if(!same(ordinary(base),ordinary(actualPlan)))return;
 const observed=observations(i,metrics),previous=observed.find(r=>r.id===segment.lead[1]),next=observed.find(r=>r.id===segment.lead[2]),first=i.children.find(n=>n.id===segment.lead[0]);
 if(!previous||!next||previous.index!==1||next.index!==2||previous.sourceId!==source.lead[1]||next.sourceId!==source.lead[2])return;
 const design={...i.design,flowPlan:actualPlan};
 const display=applicableFirstDisplayBox(design,segment,first,previous.node);
 const pitch=i.typography.pitches.find(p=>p.blockId===next.id&&p.previousBlockId===previous.id&&p.previousSourceId===previous.sourceId&&p.basis==="literal-paragraph");
 if(!display||!pitch||!same(next.proof.baselinePitch,{previousSourceId:previous.sourceId,distancePt:pitch.distancePt,basis:pitch.basis})||
    !bounded(pitch.distancePt,6,60))return;
 return proveMeasuredThirdLeadBaseline(design,segment,0,previous.node,next.node,display.sourceNextBaselinePt,display.sourceNextBaselinePt+pitch.distancePt,metrics);
}

/** An existing complete single-column authored TeX flow already matches its
 * exact adopted face's source first two baselines. Preserve only the native
 * Word anchor; do not add/reposition a browser page or alter its lineboxes. */
export function proposeTexNativeDisplayBaselines(i:TexMeasuredInput,metrics:readonly RegionParagraphMetric[]):NativeDisplayBaselines|undefined{
 const plan=i.design.flowPlan,segment=plan?.[0],sourcePlan=i.source.sourceFlow?.segments,top=i.typography.topSkip,margin=i.typography.margins?.marginTop;
 if(!plan||plan.length!==1||segment?.mode!=="single"||segment.topInsetMm===undefined||!validateEditableFlowPlan(i.children,plan)||
 i.design.layout||i.design.nativeDisplayBaselines||!top||!bounded(margin,0,60)||i.design.marginTop!==margin||i.design.paper!==i.source.declaredPaper||
 (sourcePlan&&(sourcePlan.length!==1||sourcePlan[0].mode!=="single"))||!bounded(top.distancePt,9.96,9.97)||top.basis!=="literal-article-first-display")return;
 if(sourcePlan){const authored=proposeTexEditableFlow(i.source,i.review,i.refs,i.proofChildren,i.design);
  if(authored?.length!==1||authored[0].mode!=="single"||!same(authored[0].blocks,segment.blocks))return;}
 const observed=observations(i,metrics),[first,next]=observed;
 if(!first||!next||first.index!==0||next.index!==1||first.id!==segment.blocks[0]||next.id!==segment.blocks[1]||
 first.id!==top.blockId||!same(first.proof.topSkip,{distancePt:top.distancePt,basis:top.basis})||!eligibleFirstDisplayPair(first.node,next.node))return;
 const pitch=i.typography.pitches.find(p=>p.blockId===next.id&&p.previousBlockId===first.id&&p.previousSourceId===first.sourceId&&p.basis==="literal-paragraph");
 if(!pitch||!same(next.proof.baselinePitch,{previousSourceId:first.sourceId,distancePt:pitch.distancePt,basis:pitch.basis})||!bounded(pitch.distancePt,10,24))return;
 const m=first.m as RegionParagraphMetric,n=next.m as RegionParagraphMetric,outline=i.firstOutline;
 const face=(metric:RegionParagraphMetric,node:ResumeNode)=>metric.inkFace&&metric.inkFace.font===node.typography?.font&&metric.inkFace.weight===node.typography?.weight&&metric.inkFace.italic===!!node.typography?.italic;
 if(metrics[0]!==m||metrics[1]!==n||m.region!=="main"||n.region!=="main"||m.segment!==0||n.segment!==0||!m.singleLine||!n.singleLine||m.lineCount!==1||n.lineCount!==1||!face(m,first.node)||!face(n,next.node)||
 !outline||outline.text!==first.node.text||!same(outline.face,m.inkFace)||!close(outline.sizePt,first.node.typography?.size??NaN,.001)||!bounded(outline.ascentPt,.01,60)||!bounded(outline.descentPt,0,24)||!/^[a-f0-9]{64}$/u.test(outline.assetSha256)||
 !close(outline.ascentPt,m.inkAscentPt??NaN,.75)||!close(outline.descentPt,m.inkDescentPt??NaN,.75)||!close(m.sizePt??NaN,first.proof.size??NaN,.02)||!close(n.sizePt??NaN,next.proof.size??NaN,.02)||
 !close(m.left,n.left,.05)||!close(n.marginBefore,0,.05)||!bounded(m.inkDescentPt,0,24)||!bounded(n.inkAscentPt,.01,24)||n.baseline-n.inkAscentPt<m.baseline+m.inkDescentPt+.25)return;
 const sourceFirst=margin*72/25.4+Math.max(top.distancePt,outline.ascentPt),sourceNext=sourceFirst+pitch.distancePt;
 if(!close(m.baseline,sourceFirst,.25)||!close(n.baseline,sourceNext,.25))return;
 const token:NativeDisplayBaselines={firstId:first.id,nextId:next.id,firstSha256:firstDisplayNodeSha256(first.node),nextSha256:firstDisplayNodeSha256(next.node),documentSha256:nativeDisplayDocumentSha256(i.design,i.children),paper:i.design.paper!,baseTopInsetMm:segment.topInsetMm,sourceFirstBaselinePt:sourceFirst,sourceNextBaselinePt:sourceNext};
 const complete=proposeAuthoredNativeFlow(i,metrics);
 if(complete)token.authoredFlow=complete;
 return validateNativeDisplayBaselines(token)?token:undefined;
}

/** Complete literal authoring source, not observed original PDF positions.
 * Exact single-page source replay, source-declared typography and actual
 * loaded face/ink of every physical row are required; one unsupported row
 * leaves the established title-only native witness intact. */
function proposeAuthoredNativeFlow(i:TexMeasuredInput,metrics:readonly RegionParagraphMetric[]):NativeAuthoredFlow|undefined{
 const rows=observations(i,metrics);
 if(rows.length!==i.review.rows.length||rows.length!==metrics.length||rows.length<4||rows.length>130||
    rows.some((r,index)=>r.index!==index||r.m!==metrics[index]||metrics[index].segment!==0||metrics[index].region!=="main"))return;
 return proveAuthoredRows(i,rows,2);
}
function proveAuthoredRows(i:TexMeasuredInput,rows:ReturnType<typeof observations>,start:number):NativeAuthoredFlow|undefined{
 const out:NativeAuthoredFlowRow[]=[];
 const listParents=new Map<string,ResumeNode>();const walk=(ns:readonly ResumeNode[],parent?:ResumeNode)=>ns.forEach(n=>{if(parent?.type==="list")listParents.set(n.id,parent);walk(n.children??[],n);});walk(i.children);
 const charStyles=(runs:readonly {text:string;face:{font:string;weight:number;italic:boolean};sizePt:number}[])=>runs.flatMap(r=>[...r.text].filter(c=>/\S/u.test(c)).map(text=>({text,face:r.face,size:r.sizePt})));
 for(let k=start;k<rows.length;k++){
  const previous=rows[k-1],current=rows[k],node=current.node,proof=current.proof,m=current.m as RegionParagraphMetric,p=previous.m as RegionParagraphMetric,t=node.typography,ink=m.nativeAuthoredInk;
  if(!t?.font||!authoredFace(i,proof.font,t.font)||t.size!==proof.size||t.weight!==proof.weight||!(t.weight===400||t.weight===700)||!!t.italic!==!!proof.italic||
   proof.letterSpacing!==0||(t.letterSpacing??0)!==0||t.underline||t.strike||t.tabWidth!==undefined||
   !["paragraph","section","bullet","role"].includes(node.type)||node.inlineAfter||node.trailingDetail||node.style||node.hidden||!ink?.length||
   !bounded(m.lines,1,8)||m.lineCount!==m.lines||m.lastBaseline===undefined||p.lastBaseline===undefined||!close(m.size,t.size!, .02)||
   !close(m.top-p.top,p.height+m.marginBefore,.1))return;
  if(node.type==="section"){
   if(m.lines!==1||!proof.divider||!node.dividerAfter||node.dividerAfter.color!==proof.divider.color||!close(node.dividerAfter.widthPt,proof.divider.widthPt,.001)||proof.lineHeight!==undefined)return;
  }else if(!bounded(proof.lineHeight,1.1,1.5)||t.lineHeight!==proof.lineHeight||
   !close(m.lineHeight,t.size!*proof.lineHeight,.05)||!close(m.lastBaseline-m.baseline,(m.lines-1)*t.size!*proof.lineHeight,.25))return;
  const expected=charStyles(richTextForNode(node).map(r=>({text:r.text,face:{font:t.font!,weight:r.bold?700:t.weight!,italic:!!(r.italic||t.italic)},sizePt:r.sizePt??t.size!})));
  const actual=charStyles(ink.filter(r=>r.part==="body"));
  if(!expected.length||expected.length!==actual.length||expected.some((e,n)=>e.text!==actual[n].text||!same(e.face,actual[n].face)||!close(e.size,actual[n].size,.02))||
     ink.some(r=>!bounded(r.ascentPt,.01,60)||!bounded(r.descentPt,0,24)))return;
  const dates=ink.filter(r=>r.part==="date");
  if(node.type==="role"){
   const date=i.design.typography?.date;
   if(m.lines!==1||!node.dates||!proof.date||!date||!authoredFace(i,proof.date.font,date.font)||date.size!==proof.date.size||date.italic!==proof.date.italic||
     dates.map(r=>r.text).join("").trim()!==node.dates.trim()||dates.some(r=>r.face.font!==date.font||r.face.weight!==400||r.face.italic!==!!date.italic||!close(r.sizePt,date.size!, .02)))return;
  }else if(dates.length||node.dates)return;
  if(node.type==="bullet"){
   const marker=m.markerGlyph,list=listParents.get(node.id),item=proof.itemize;
   if(!marker||!item||!list?.listStyle||list.listStyle.marker!=="bullet"||node.listStyle||
      marker.glyph!=="•"||marker.font!==t.font||marker.weight!==400||marker.italic||!close(marker.sizePt,t.size!, .02)||
      !close((list.listStyle.indent??NaN)*t.size!,item.bodyIndentPt,.01)||
      !close((list.listStyle.markerInset??NaN)+marker.widthPt+item.labelGapPt,item.bodyIndentPt,.03))return;
  }
  const pitch=i.typography.pitches.find(x=>x.blockId===current.id&&x.previousBlockId===previous.id&&x.previousSourceId===previous.sourceId);
  let sourcePitchPt:number,basis:NativeAuthoredFlowRow["basis"];
  if(pitch&&same(proof.baselinePitch,{previousSourceId:previous.sourceId,distancePt:pitch.distancePt,basis:pitch.basis})){sourcePitchPt=pitch.distancePt;basis=pitch.basis;}
  else if(node.type==="bullet"&&previous.node.type==="bullet"&&listParents.get(node.id)===listParents.get(previous.id)&&proof.gapBasis==="literal-item-gap"&&proof.previousSourceId===previous.sourceId&&
       bounded(proof.spaceBefore,0,12)&&close(t.spaceBefore??NaN,proof.spaceBefore,.01)&&proof.lineHeight===previous.proof.lineHeight&&proof.size===previous.proof.size){
    sourcePitchPt=proof.size!*proof.lineHeight!+proof.spaceBefore;basis="literal-item-gap";
  }else return;
  if(!bounded(sourcePitchPt,6,48)||!close(m.baseline-p.lastBaseline,sourcePitchPt,.75)||
      !p.nativeAuthoredInk?.length||sourcePitchPt<Math.max(...p.nativeAuthoredInk.map(r=>r.descentPt))+Math.max(...ink.map(r=>r.ascentPt))+.25)return;
  out.push({blockId:node.id,blockSha256:firstDisplayNodeSha256(node),lineCount:m.lines,sourcePitchPt,basis,...(proof.lineHeight!==undefined?{sourceLineHeight:proof.lineHeight}:{})});
 }
 return out.length?{basis:"literal-tex-flow",rows:out}:undefined;
}

/** Actual computed inline paint for the explicitly selected source face.
 * Do not accept only requested styles, text content alone, or a partial link. */
export function verifiedTerminalMarkedPaint(node:ResumeNode,sourceRow:ImportEvidence["rows"][number],ink:NonNullable<RegionParagraphMetric["nativeAuthoredInk"]>):boolean{
 const t=node.typography;if(!t?.font||!t.size||t.weight!==400||t.italic||!ink.length||sourceRow.kind!=="paragraph")return false;
 const runs=richTextForNode(node),glyphPaint=(rs:readonly {text:string;color?:string;underline?:boolean;href?:string}[])=>rs.flatMap(r=>[...r.text].filter(c=>/\S/u.test(c)).map(text=>({text,color:(r.color??t.color??"#000000").toLowerCase(),underline:!!r.underline,href:r.href??null})));
 const expected=glyphPaint(runs),sourcePaint=glyphPaint(sourceRow.runs.map(r=>({...r,href:r.link?.evidence==="explicit-source"?r.link.href:undefined})));
 const actual=ink.filter(r=>r.part==="body");
 return runs.some(r=>r.href)&&runs.some(r=>r.underline)&&sourceRow.runs.every(r=>!r.link||r.link.evidence==="explicit-source")&&same(sourcePaint,expected)&&
  actual.length===ink.length&&actual.every(r=>!!r.paint&&r.face.font===t.font&&r.face.weight===400&&!r.face.italic&&close(r.sizePt,t.size!, .02))&&
  same(expected,glyphPaint(actual.map(r=>({text:r.text,...r.paint!}))));
}

/** Review only complete contiguous authored prefix within an independently
 * declared subsequent single page. No assertion of source line counts; editor
 * line counts verify observed pitch/reflow, and unsupported inline decoration
 * terminates the group before its boundary. */
export function proposeNativeAuthoredRegions(i:TexMeasuredInput,metrics:readonly RegionParagraphMetric[]):NativeAuthoredRegions|undefined{
 if(!validateEditableFlowPlan(i.children,i.design.flowPlan)||!i.design.flowPlan)return;
 const all=observations(i,metrics),groups:NativeAuthoredRegions["groups"]=[],rightEntries:NonNullable<NativeAuthoredRegions["rightEntries"]>=[];
 for(const [segment,plan] of i.design.flowPlan.entries()){
  if(plan.mode==="columns"&&plan.readingOrder==="left-first"){
   const region=all.filter(r=>r.m.segment===segment&&r.m.region==="right"),physical=metrics.filter(m=>m.segment===segment&&m.region==="right");
   const [h,b,n]=region,hm=h?.m as RegionParagraphMetric|undefined,bm=b?.m as RegionParagraphMetric|undefined,nm=n?.m as RegionParagraphMetric|undefined,w=bm?.inlineBodyInk;
   if(h&&b&&n&&hm&&bm&&nm&&w&&h.index+1===b.index&&b.index+1===n.index&&region.length>=3&&physical[0]===hm&&physical[1]===bm&&physical[2]===nm&&
      i.source.sourceFlow?.columnEntrance?.rightId===h.sourceId&&h.node.id===plan.right[0]&&h.node.type==="section"&&b.node.type==="paragraph"&&n.node.type==="section"&&
      h.node.children?.find(c=>!c.hidden)?.id===b.id&&h.node.dividerAfter&&n.node.dividerAfter&&!b.node.dividerAfter&&!b.node.children?.length&&
      !h.node.inlineAfter&&!b.node.inlineAfter&&n.node.inlineAfter===b.id&&n.proof.inlineAfterSourceId===b.sourceId&&sharesInlineHeadingBaseline(bm,nm)&&
      [h,b,n].every(r=>{const t=r.node.typography;return !!t?.font&&!!t.size&&authoredFace(i,r.proof.font,t.font)&&t.size===r.proof.size&&t.weight===r.proof.weight&&!t.italic&&!r.proof.italic&&
          t.letterSpacing===0&&r.proof.letterSpacing===0&&!t.underline&&!t.strike&&!t.tabWidth&&!r.node.style&&!r.node.dates&&!r.node.trailingDetail&&
          richTextForNode(r.node).every(run=>!run.href&&!run.italic&&!run.underline&&!run.strike&&run.spacePt===undefined&&(run.sizePt===undefined||run.sizePt===t.size)&&(!run.bold||t.weight===700&&!i.design.typography?.emphasisFont||t.weight===700&&i.design.typography?.emphasisFont===t.font));})&&
      h.proof.divider?.color===h.node.dividerAfter.color&&close(h.proof.divider.widthPt,h.node.dividerAfter.widthPt,.001)&&n.proof.divider?.color===n.node.dividerAfter.color&&close(n.proof.divider.widthPt,n.node.dividerAfter.widthPt,.001)&&
      h.node.typography?.weight===700&&b.node.typography?.weight===400&&n.node.typography?.weight===700&&h.node.typography.font===b.node.typography.font&&b.node.typography.font===n.node.typography.font&&
      hm.singleLine&&hm.lineCount===1&&!!hm.inkFace&&hm.inkFace.font===h.node.typography.font&&hm.inkFace.weight===700&&!hm.inkFace.italic&&close(hm.sizePt??NaN,h.node.typography.size!,.02)&&
      !!nm.inkFace&&nm.inkFace.font===n.node.typography.font&&nm.inkFace.weight===700&&!nm.inkFace.italic&&close(nm.sizePt??NaN,n.node.typography.size!,.02)&&
      b.proof.align==="justify"&&b.node.typography.align==="justify"&&b.node.typography.lineHeight===b.proof.lineHeight&&bounded(b.proof.lineHeight,1.1,1.5)&&
      w.text===b.node.text&&w.face.font===b.node.typography.font&&w.face.weight===400&&!w.face.italic&&close(w.sizePt,b.node.typography.size!,.02)&&
      bounded(bm.lineCount,3,8)&&w.baselines.length===bm.lineCount&&w.lineMembership.length===bm.lineCount&&w.lineMembership.join("")===w.text.replace(/\s/gu,"")&&
      close(w.baselines[0],bm.baseline,.05)&&close(hm.left,bm.left,.05)&&close(bm.top-hm.top,hm.height+bm.marginBefore,.1)&&
      w.baselines.slice(1,-1).every((y,k)=>close(y-w.baselines[k],b.proof.size!*b.proof.lineHeight!,.15))){
    const pitch=i.typography.pitches.find(x=>x.blockId===b.id&&x.previousBlockId===h.id&&x.previousSourceId===h.sourceId);
    if(pitch?.basis==="literal-section-exit"&&same(b.proof.baselinePitch,{previousSourceId:h.sourceId,distancePt:pitch.distancePt,basis:pitch.basis})&&bounded(pitch.distancePt,6,48)&&
       hm.lastBaseline!==undefined&&close(bm.baseline-hm.lastBaseline,pitch.distancePt,.75)&&bounded(hm.inkDescentPt,0,24)&&bounded(w.ascentPt,.01,60)&&pitch.distancePt>=hm.inkDescentPt+w.ascentPt+.25){
     const entry:NonNullable<NativeAuthoredRegions["rightEntries"]>[number]={segment,headingId:h.id,headingSha256:firstDisplayNodeSha256(h.node),bodyId:b.id,bodySha256:firstDisplayNodeSha256(b.node),inlineId:n.id,inlineSha256:firstDisplayNodeSha256(n.node),sourcePitchPt:pitch.distancePt,bodyLines:bm.lineCount!};
     // A literal terminal heading shares the final body baseline. A source
     // exit into the immediate dated role can recover the cumulative authored
     // interval while leaving the larger native mixed final line unconstrained.
     const role=region[3],rm=role?.m as RegionParagraphMetric|undefined,rt=role?.node.typography,ri=rm?.nativeAuthoredInk,dt=i.design.typography?.date;
     const exit=role&&i.typography.pitches.find(x=>x.blockId===role.id&&x.previousBlockId===n.id&&x.previousSourceId===n.sourceId);
     // The verified larger terminal inline heading may raise the final
     // browser baseline by its independently measured excess ink ascent.
     // Never treat this as a different authored body pitch: all preceding
     // homogeneous baselines must match the declared pitch exactly.
     const bodyPitch=b.proof.size!*b.proof.lineHeight!,terminalPitch=w.baselines.at(-1)!-w.baselines.at(-2)!,
       headingAscentExtra=(nm.inkAscentPt??NaN)-w.ascentPt,headingSizeExtra=n.node.typography.size!-b.node.typography.size!;
     const terminalPitchVerified=close(w.baselines.at(-1)!,nm.baseline,.05)&&close(w.baselines.at(-1)!,bm.lastBaseline??NaN,.05)&&
       w.baselines.slice(1,-1).every((y,k)=>close(y-w.baselines[k],bodyPitch,.15))&&
       (close(terminalPitch,bodyPitch,.15)||bounded(headingAscentExtra,.01,headingSizeExtra+.15)&&headingSizeExtra>0&&
         terminalPitch>bodyPitch&&close(terminalPitch,bodyPitch+headingAscentExtra,.15));
     if(role&&rm&&rt&&ri?.length&&dt&&exit?.basis==="literal-section-exit"&&role.index===n.index+1&&physical[3]===rm&&
       n.node.children?.find(c=>!c.hidden)?.id===role.id&&role.node.type==="role"&&role.node.dates&&!role.node.pageBreakBefore&&!role.node.dividerAfter&&!role.node.inlineAfter&&!role.node.trailingDetail&&!role.node.style&&
       same(role.proof.baselinePitch,{previousSourceId:n.sourceId,distancePt:exit.distancePt,basis:exit.basis})&&bounded(exit.distancePt,6,48)&&
       rt.font===b.node.typography.font&&rt.weight===700&&rt.size===b.node.typography.size&&rt.size===role.proof.size&&rt.weight===role.proof.weight&&
       authoredFace(i,role.proof.font,rt.font)&&rt.letterSpacing===0&&role.proof.letterSpacing===0&&!rt.italic&&!rt.underline&&!rt.strike&&!rt.tabWidth&&
       dt.font===rt.font&&dt.size===rt.size&&dt.italic===true&&role.proof.date&&authoredFace(i,role.proof.date.font,dt.font)&&role.proof.date.size===dt.size&&role.proof.date.italic===dt.italic&&
       rm.lineCount===1&&rm.lines===1&&close(rm.dateBaselinePt??NaN,rm.baseline,.05)&&close(rm.lastBaseline??NaN,rm.baseline,.05)&&
       close(rm.baseline-nm.baseline,exit.distancePt,.75)&&close(rm.top-nm.top,nm.height+rm.marginBefore,.1)&&bounded(rt.spaceBefore,.25,24)&&
       terminalPitchVerified&&bounded(w.descentPt,0,24)&&bounded(nm.inkDescentPt,0,24)&&
       richTextForNode(role.node).every(run=>!run.href&&!run.underline&&!run.strike&&!run.italic&&run.spacePt===undefined&&(run.sizePt===undefined||run.sizePt===rt.size))&&
       ri.filter(r=>r.part==="body").map(r=>r.text).join("")===role.node.text&&ri.filter(r=>r.part==="date").map(r=>r.text).join("").trim()===role.node.dates.trim()&&
       ri.every(r=>r.face.font===rt.font&&r.face.weight===(r.part==="body"?700:400)&&r.face.italic===(r.part==="date")&&close(r.sizePt,rt.size!,.02)&&bounded(r.ascentPt,.01,60)&&bounded(r.descentPt,0,24))&&
       exit.distancePt>=Math.max(w.descentPt,nm.inkDescentPt!)+Math.max(...ri.map(r=>r.ascentPt))+1){
       entry.exit={roleId:role.id,roleSha256:firstDisplayNodeSha256(role.node),sourcePitchPt:exit.distancePt};
     }
     rightEntries.push(entry);
    }
   }
  }
  if(segment===0&&plan.mode==="columns"&&plan.readingOrder==="left-first"&&plan.leftPanel&&bounded(plan.leftPanel.startPt,0,30)){
   const authored=i.source.sourceFlow?.segments[0],rows=all.filter(r=>r.m.segment===segment&&r.m.region==="left"),physical=metrics.filter(m=>m.segment===segment&&m.region==="left"),anchor=rows[0],am=anchor?.m as RegionParagraphMetric|undefined;
   const sourcePanel=authored?.mode==="columns"?authored.leftPanel:undefined;
   if(anchor&&am&&sourcePanel&&i.source.sourceFlow?.columnEntrance?.leftId===anchor.sourceId&&plan.left[0]===anchor.id&&
      same(sourcePanel,{color:plan.leftPanel.color,paddingPt:plan.leftPanel.paddingPt})&&rows.length>=3&&rows.length<=49&&rows.length===physical.length&&
      anchor.node.type==="section"&&anchor.node.dividerAfter&&anchor.proof.divider&&anchor.m.singleLine&&
      am.nativeAuthoredInk?.length&&bounded(am.panelTop,0,900)&&bounded(am.panelBottom,0,900)&&am.panelBottom>am.panelTop&&
      am.baseline-am.panelTop>=plan.leftPanel.paddingPt[0]&&
      rows.every((r,k)=>{const m=r.m as RegionParagraphMetric,t=r.node.typography;return r.m===physical[k]&&(!k||r.index===rows[k-1].index+1)&&
       ["section","paragraph"].includes(r.node.type)&&!r.node.inlineAfter&&!r.node.dates&&!r.node.trailingDetail&&!r.node.style&&
       !!t?.font&&(t.align??"left")===(r.proof.align??"left")&&authoredFace(i,r.proof.font,t.font)&&t.font===i.approvedHistoricalAlias&&
       !richTextForNode(r.node).some(x=>x.href||x.underline||x.strike||x.italic||x.spacePt!==undefined)&&
       close(m.panelTop??NaN,am.panelTop!, .05)&&close(m.panelBottom??NaN,am.panelBottom!, .05)&&close(m.left,am.left,.05)&&
       m.top>=am.panelTop!- .05&&m.top+m.height<=am.panelBottom!+.05;})){
    const t=anchor.node.typography!,ink=am.nativeAuthoredInk!;
    if(t.weight===700&&anchor.proof.weight===700&&t.size===anchor.proof.size&&!t.italic&&t.letterSpacing===0&&
      ink.map(r=>r.text).join("")===anchor.node.text&&ink.every(r=>r.part==="body"&&r.face.font===t.font&&r.face.weight===700&&!r.face.italic&&close(r.sizePt,t.size!, .02)&&bounded(r.ascentPt,.01,60)&&bounded(r.descentPt,0,24))){
     const proof=proveAuthoredRows(i,rows,1);if(proof)groups.push({segment,region:"left",anchorId:anchor.id,anchorSha256:firstDisplayNodeSha256(anchor.node),rows:proof.rows});
    }
   }
  }
  if(segment===0||plan.mode!=="single"||!plan.newPage)continue;
  const rows=all.filter(r=>r.m.segment===segment&&r.m.region==="main"),physical=metrics.filter(m=>m.segment===segment&&m.region==="main");
  const anchor=rows[0];if(!anchor||anchor.node.type!=="section"||!anchor.node.dividerAfter||!anchor.proof.divider||anchor.node.inlineAfter||!anchor.m.singleLine||!(anchor.m as RegionParagraphMetric).nativeAuthoredInk?.length||rows.length!==physical.length||rows.some((r,k)=>r.m!==physical[k]||k>0&&r.index!==rows[k-1].index+1))continue;
  const t=anchor.node.typography,ink=(anchor.m as RegionParagraphMetric).nativeAuthoredInk!;
  if(!t?.font||!t.size||!authoredFace(i,anchor.proof.font,t.font)||t.size!==anchor.proof.size||t.weight!==700||anchor.proof.weight!==700||t.italic||t.letterSpacing!==0||
    ink.map(r=>r.text).join("")!==anchor.node.text||ink.some(r=>r.part!=="body"||r.face.font!==t.font||r.face.weight!==700||r.face.italic||!close(r.sizePt,t.size!, .02)||!bounded(r.ascentPt,.01,60)||!bounded(r.descentPt,0,24)))continue;
  // Exclude decorations/mixed row semantics from the source region review;
  // first unsupported row ends the contiguous prefix, never skip it.
  const unsupported=rows.findIndex((r,k)=>k>0&&richTextForNode(r.node).some(x=>x.underline||x.strike||x.sizePt!==undefined&&x.sizePt!==r.node.typography?.size));
  const end=Math.min(unsupported<0?rows.length:unsupported,49);
  let proof:NativeAuthoredFlow|undefined;
  for(let n=end;n>=3&&!proof;n--)proof=proveAuthoredRows(i,rows.slice(0,n),1);
  if(proof){
   const group:NativeAuthoredRegions["groups"][number]={segment,anchorId:anchor.id,anchorSha256:firstDisplayNodeSha256(anchor.node),rows:proof.rows};
   // The exact chosen-font source model independently establishes two
   // lines; the current ordinary editor may visibly render three or the separately verified two. Only the
   // final physical row can take this separate native-only correction.
   const terminal=rows.at(-1),previous=rows.at(-2),m=terminal?.m as RegionParagraphMetric|undefined;
   const glue=applicableNativeAdvanceWitnesses({children:i.children,design:i.design})?.texMarkedGlue?.rows.find(r=>r.blockId===terminal?.id);
   if(terminal&&previous&&m&&glue&&rows.length===proof.rows.length+2&&terminal.proof.literalRaggedMarked&&
     previous.node.type==="section"&&previous.node.dividerAfter&&terminal.node.type==="paragraph"&&(m.lines===3||m.lines===2&&m.markedSourcePreview===true)&&m.lineCount===m.lines&&
     glue.blockSha256===firstDisplayNodeSha256(terminal.node)&&i.design.typography?.underlineLinks===false&&
     terminal.node.typography?.font===i.approvedHistoricalAlias&&m.nativeAuthoredInk?.length){
    if(verifiedTerminalMarkedPaint(terminal.node,i.review.rows[terminal.index],m.nativeAuthoredInk)){
     // Reuses exact literal entry pitch and actual first/last editor
     // baselines, face and glyph guards; the model's line count is distinct.
     const complete=proveAuthoredRows(i,rows,1),row=complete?.rows.at(-1);
     if(row?.basis==="literal-section-exit"&&row.lineCount===m.lines&&row.sourceLineHeight!==undefined)
      group.terminalMarked={row:{...row,lineCount:2},previewLineCount:m.lines as 2|3};
    }
   }
   // A file EOF may preserve the literal section-exit interval but
   // does not independently establish the paragraph's closure or wrapping.
   // Review only the first baseline; never store a terminal line count.
   if(!group.terminalMarked&&terminal&&previous&&m&&!glue&&!terminal.proof.literalRaggedMarked&&
      rows.length===proof.rows.length+2&&previous.node.type==="section"&&previous.node.dividerAfter&&
      terminal.node.type==="paragraph"&&!terminal.node.children?.length&&!terminal.node.dividerAfter&&
      terminal.node.typography?.font===i.approvedHistoricalAlias&&i.design.typography?.underlineLinks===false&&m.nativeAuthoredInk?.length&&
      verifiedTerminalMarkedPaint(terminal.node,i.review.rows[terminal.index],m.nativeAuthoredInk)){
    const complete=proveAuthoredRows(i,rows,1),row=complete?.rows.at(-1);
    if(row?.basis==="literal-section-exit"&&row.sourceLineHeight!==undefined){
     const {lineCount:_,...entry}=row;
     group.terminalEntry={...entry,basis:"literal-section-exit",sourceLineHeight:row.sourceLineHeight};
     const runs=richTextForNode(terminal.node),prefix=runs[0],end=prefix?.text.trimEnd().length,face=terminal.node.typography?.font&&historicalPortableFamilies[terminal.node.typography.font]?.faces.find(f=>f.weight===400&&f.style==="normal");
     // Raw lexical grammar, independent of paragraph termination. Only the
     // entire ordinary prefix before the first hyperlink may be reviewed.
     if(terminal.proof.literalMarkedNaturalPrefix&&prefix&&runs[1]?.href&&end&&end>=12&&end<=1000&&prefix.text===terminal.node.text.slice(0,end)+" "&&
        !prefix.href&&!prefix.underline&&!prefix.bold&&!prefix.italic&&!prefix.strike&&prefix.sizePt===undefined&&prefix.spacePt===undefined&&face)
      group.terminalEntry.naturalPrefix={end,assetSha256:face.sha256};
    }
   }
   groups.push(group);
  }
 }
 const token:NativeAuthoredRegions={basis:"literal-tex-region",documentSha256:nativeDisplayDocumentSha256(i.design,i.children),groups,...(rightEntries.length?{rightEntries}:{})};
 return applicableNativeAuthoredRegions({children:i.children,design:{...i.design,nativeAuthoredRegions:token}});
}
