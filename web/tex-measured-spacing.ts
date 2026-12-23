import {sharesInlineHeadingBaseline} from "./inline-heading-metrics.ts";
import {proposeTexEditableFlow} from "./tex-flow-review.ts";
import {validateEditableFlowPlan,eligibleFirstDisplayPair,firstDisplayNodeSha256,firstDisplayGeometrySha256,validateFirstDisplayBox,type FirstDisplayBox,type EditableFlowPlan} from "../packages/domain/flow-layout.ts";
import type {ResumeNode,ResumeDesign,ParagraphDivider} from "../packages/domain/types.ts";
import type {ImportEvidence} from "../server/import-evidence.ts";
import {stageImport} from "../server/import-evidence.ts";
import type {TexTypographySource,TexTypographyProposal} from "./tex-typography-review.ts";
import {richTextForNode} from "../packages/domain/rich-text.ts";
import type {ParagraphMetric,RegionParagraphMetric} from "./Preview.tsx";
import type {TexItemizeMeasuredProposal} from "./tex-itemize-review.ts";
type Metric=ParagraphMetric & Partial<Pick<RegionParagraphMetric,"segment"|"region"|"lines">>;
type Ref={sourceId:string;blockId:string;page?:number};
export type TexMeasuredInput={source:TexTypographySource;review:ImportEvidence;refs:readonly Ref[];proofChildren:readonly ResumeNode[];children:readonly ResumeNode[];typography:TexTypographyProposal;design:Partial<ResumeDesign>};
export type TexMeasuredPitch={blockId:string;lineHeight:number};
export type TexMeasuredGap={blockId:string;spaceBefore:number;sourcePitch:number;candidatePitch:number};
export type TexMeasuredDivider={blockId:string;divider:ParagraphDivider};
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const close=(a:number,b:number,t=.25)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=t;
const round=(n:number,p=100)=>Math.round(n*p)/p;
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
 const expectedBaseline=margin*72/25.4+Math.max(top.distancePt,first.inkAscentPt);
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
 const sourceFirst=margin*72/25.4+Math.max(top.distancePt,m.inkAscentPt),sourceNext=sourceFirst+pitch.distancePt;
 if(!close(m.baseline,sourceFirst,.25))return;
 const reduction=(n.baseline-m.baseline-pitch.distancePt),normalHeight=m.height,height=normalHeight-2*reduction;
 if(!bounded(reduction,.15,4)||height<m.sizePt*.8||height<m.inkAscentPt+m.inkDescentPt+.25||
    n.baseline-m.baseline-m.inkDescentPt-n.inkAscentPt-reduction<.25)return;
 const box:FirstDisplayBox={firstId:first.id,nextId:next.id,firstSha256:firstDisplayNodeSha256(first.node),nextSha256:firstDisplayNodeSha256(next.node),geometrySha256:firstDisplayGeometrySha256(i.design,segment),normalHeightPt:round(normalHeight,10000),heightPt:round(height,10000),baseTopInsetMm:segment.topInsetMm,compensatedTopInsetMm:round(segment.topInsetMm+reduction*25.4/72,10000),sourceFirstBaselinePt:sourceFirst,sourceNextBaselinePt:sourceNext};
 if(!validateFirstDisplayBox(box))return;
 const plan:EditableFlowPlan=actualPlan.map((s,k)=>k===0?{...segment,firstDisplayBox:box}:s);
 return validateEditableFlowPlan(i.children,plan)?{plan,box}:undefined;
}
