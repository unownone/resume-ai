import {continuationSourceIds} from "./pdf-continuation-review.ts";
import type { ResumeNode } from "../packages/domain/types.ts";
import type { EditableFlowPlan } from "../packages/domain/flow-layout.ts";
import type { ImportEvidence } from "../server/import-evidence.ts";
import { classifyPdfSourceRegions, proposePdfEditableFlow } from "./pdf-region-review.ts";
import type { ContinuationPair } from "./pdf-continuation-review.ts";
import type { DatePair } from "./pdf-role-date-review.ts";
import type { TrailingDetailPair } from "./pdf-trailing-detail-review.ts";
import type { PdfEvidence } from "./pdf-import-evidence.ts";
import type { PdfBox } from "./pdf-visual-evidence.ts";

export type SourcePanelProof={page:number;side:"left"|"right";color:string;sourceIds:string[];bbox:PdfBox;
 horizontalPaddingPt:[left:number,right:number];inkInsetsPt:[top:number,right:number,bottom:number,left:number];
 outerFraction:number;outerGutterPt:number;contentLeftPt:number;contentRightPt:number;paintIndex:number};
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const finiteBox=(b:PdfBox)=>b.length===4&&b.every(Number.isFinite)&&b[0]<b[2]&&b[1]<b[3];
const within=(a:PdfBox,b:PdfBox)=>a[0]>=b[0]-.025&&a[1]>=b[1]-.025&&a[2]<=b[2]+.025&&a[3]<=b[3]+.025;
const intersects=(a:PdfBox,b:PdfBox)=>Math.min(a[2],b[2])-Math.max(a[0],b[0])>.025&&Math.min(a[3],b[3])-Math.max(a[1],b[1])>.025;
const round=(n:number)=>Math.round(n*1000)/1000;
const bounds=(rows:readonly {bbox:PdfBox}[]):PdfBox=>[
 Math.min(...rows.map(r=>r.bbox[0])),Math.min(...rows.map(r=>r.bbox[1])),Math.max(...rows.map(r=>r.bbox[2])),Math.max(...rows.map(r=>r.bbox[3]))];

/** Background evidence only when a single independently solved region is
 * covered by one verified flat paint rectangle, with no other source row
 * intersecting it, and every enclosed visible glyph painted afterward.
 * The ink gap is NOT a CSS padding prescription: line boxes and authored
 * row gaps must first be measured in the editable layout. */
export function provePdfSourcePanels(source:PdfEvidence):SourcePanelProof[]{
 const regions=classifyPdfSourceRegions(source);if(!regions||!source.visualEvidence)return [];
 const out:SourcePanelProof[]=[];
 for(const region of regions){
  if(region.mode!=="columns")continue;
  const page=source.pages.find(p=>p.page===region.page),visual=source.visualEvidence.pages.find(p=>p.page===region.page);
  if(!page||!visual?.complete||visual.elements.some(e=>e.kind==="unsupported-path"))continue;
  const left=page.rows.filter(r=>region.left.includes(r.sourceId)),right=page.rows.filter(r=>region.right.includes(r.sourceId));
  if(left.length<3||right.length<3)continue;
  const [leftInk,rightInk]=[bounds(left),bounds(right)];
  const candidates:SourcePanelProof[]=[];
  for(const element of visual.elements){
   if(element.kind!=="filled-rect"||!element.color||!/^#[0-9a-f]{6}$/iu.test(element.color)||
      !Number.isInteger(element.paintIndex)||element.paintIndex!<0||element.paintIndex!>=20000||!finiteBox(element.bbox))continue;
   const b=element.bbox,w=b[2]-b[0],h=b[3]-b[1],area=w*h/(page.widthPt*page.heightPt);
   if(w<30||h<30||area<.02||area>.45||element.color.toLowerCase()==="#ffffff")continue;
   // This lane can only recover a single flat background. Reject another
   // intersecting filled rectangle/image; do not reconstruct paint stacks.
   if(visual.elements.some(e=>e!==element&&["filled-rect","image","unsupported-path"].includes(e.kind)&&intersects(e.bbox,b)))continue;
   for(const side of ["left","right"] as const){
    const rows=side==="left"?left:right,ink=side==="left"?leftInk:rightInk;
    if(!within(ink,b)||page.rows.some(r=>!rows.includes(r)&&intersects(r.bbox,b)))continue;
    const padding:[number,number]=[ink[0]-b[0],b[2]-ink[2]],inkInsets:[number,number,number,number]=[ink[1]-b[1],padding[1],b[3]-ink[3],padding[0]];
    if(padding.some(n=>!Number.isFinite(n)||n<0||n>18)||inkInsets.some(n=>!Number.isFinite(n)||n<0||n>48))continue;
    // Verify paint ordering on every exact text span, not simply extraction
    // order or visual containment of a rectangle that could cover text.
    const ordered=rows.every(row=>{
     const literal=source.evidence.rows.find(r=>r.sourceId===row.sourceId)?.runs.map(r=>r.text).join("");
     const spans=source.visualEvidence!.rows[row.sourceId];if(!literal||!spans?.length)return false;
     let cursor=0;
     for(const s of spans){
      if(!Number.isInteger(s.start)||!Number.isInteger(s.end)||s.start<cursor||s.end<=s.start||s.end>literal.length||
        literal.slice(s.start,s.end)!==s.text||literal.slice(cursor,s.start).trim()||!finiteBox(s.bbox)||!within(s.bbox,b)||
        !Number.isInteger(s.paintIndex)||s.paintIndex!<=element.paintIndex!)return false;
      cursor=s.end;
     }
     return !literal.slice(cursor).trim();
    });
    if(!ordered)continue;
    const outerLeft=side==="left"?b:leftInk,outerRight=side==="right"?b:rightInk;
    const gutter=outerRight[0]-outerLeft[2],contentLeft=outerLeft[0],contentRight=outerRight[2],available=contentRight-contentLeft-gutter;
    const outerFraction=(outerLeft[2]-outerLeft[0])/available;
    if(!(available>0&&gutter>=4&&gutter<=48&&outerFraction>=.2&&outerFraction<=.8))continue;
    candidates.push({page:page.page,side,color:element.color.toLowerCase(),sourceIds:rows.map(r=>r.sourceId),bbox:b,
      horizontalPaddingPt:padding.map(round) as [number,number],inkInsetsPt:inkInsets.map(round) as [number,number,number,number],
      outerFraction:Math.round(outerFraction*10000)/10000,outerGutterPt:round(gutter),contentLeftPt:round(contentLeft),contentRightPt:round(contentRight),paintIndex:element.paintIndex!});
   }
  }
  if(candidates.length===1)out.push(candidates[0]);
 }
 return out;
}

/** Bind a panel to the same exact reviewed region plan and source tree; it is
 * an optional presentation proposal, never an imported absolute coordinate. */
export function proposePdfRegionPanels(source:PdfEvidence,review:ImportEvidence,refs:readonly {sourceId:string;blockId:string;page?:number}[],children:readonly ResumeNode[],
 acceptedFlow:EditableFlowPlan|undefined,transforms:{dates?:readonly DatePair[];continuations?:readonly ContinuationPair[];details?:readonly TrailingDetailPair[]}={}):SourcePanelProof[]{
 const plan=proposePdfEditableFlow(source,review,refs,children,transforms);
 if(!acceptedFlow||!plan||!same(plan,acceptedFlow))return [];
 return provePdfSourcePanels(source).filter(p=>acceptedFlow[p.page-1]?.mode==="columns");
}

/** Physical outer inset is shared only if every page independently supports
 * the same repeated left and right ink edges and the selected paper agrees. */
export function proposePdfPanelInsets(source:PdfEvidence,panels:readonly SourcePanelProof[],paper:"A4"|"Letter"|undefined):{marginLeft:number;marginRight:number}|undefined{
 if(!paper||!panels.length||source.pages.length<2)return;
 const [w,h]=paper==="Letter"?[612,792]:[210*72/25.4,297*72/25.4];
 const first=panels[0],left=first.contentLeftPt,right=first.contentRightPt;
 if(panels.some(p=>Math.abs(p.contentLeftPt-left)>.5||Math.abs(p.contentRightPt-right)>.5))return;
 if(left<0||w-right<0||left>60*72/25.4||w-right>60*72/25.4)return;
 if(!source.pages.every(p=>!p.rotation&&Math.abs(p.widthPt-w)<.25&&Math.abs(p.heightPt-h)<.25&&
   p.rows.every(r=>r.bbox[0]>=left-.75&&r.bbox[2]<=right+.75)&&
   p.rows.filter(r=>Math.abs(r.bbox[0]-left)<.75).length>=2&&p.rows.filter(r=>Math.abs(r.bbox[2]-right)<.75).length>=2))return;
 return {marginLeft:round(left*25.4/72),marginRight:round((w-right)*25.4/72)};
}

import {flowLimits,resolveEditableFlowPlan,type EditableFlowPanel} from "../packages/domain/flow-layout.ts";
import {richTextForNode} from "../packages/domain/rich-text.ts";
import type {RegionParagraphMetric} from "./Preview.tsx";
type PanelInput={source:PdfEvidence;review:ImportEvidence;provenance:readonly {sourceId:string;blockId:string;page?:number}[];proofChildren:readonly ResumeNode[];children:readonly ResumeNode[];plan:EditableFlowPlan;actualPlan:EditableFlowPlan;dates:readonly DatePair[];joins:readonly ContinuationPair[];details?:readonly TrailingDetailPair[]};
export type PanelVerticalGeometry={segment:number;firstBlockId:string;startPt:number;paddingTopPt:number;paddingBottomPt:number;desiredTop:number;desiredBottom:number};
const flatten=(nodes:readonly ResumeNode[]):ResumeNode[]=>nodes.flatMap(n=>n.hidden?[]:[n,...flatten(n.children??[])]);
function semanticRuns(n:ResumeNode){const out:{text:string;href:string|null}[]=[];for(const r of richTextForNode(n)){const href=r.href??null,last=out.at(-1);if(last&&last.href===href)last.text+=r.text;else out.push({text:r.text,href});}return out;}
const structure=(ns:readonly ResumeNode[]):unknown=>ns.map(n=>({id:n.id,type:n.type,text:n.text,dates:n.dates,hidden:!!n.hidden,trailingDetail:n.trailingDetail?{text:n.trailingDetail.text,href:n.trailingDetail.href}:undefined,runs:semanticRuns(n),children:structure(n.children??[])}));
const close=(a:number|undefined,b:number|undefined,t=.25)=>typeof a==="number"&&typeof b==="number"&&Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=t;
const bounded=(n:number,max:number)=>Number.isFinite(n)&&n>=-.025&&n<=max;
const regionShape=(s:EditableFlowPlan[number])=>s.mode==="columns"?{mode:s.mode,lead:s.lead,left:s.left,right:s.right,readingOrder:s.readingOrder,newPage:s.newPage}:{mode:s.mode,blocks:s.blocks,newPage:s.newPage};

/** An accepted opaque region may recover its vertical edges from independently
 * witnessed first/last source baselines and actual candidate line boxes. This
 * moves only the background edges: the first row's old ordinary gap becomes
 * external start + internal top padding. No source absolute position is saved.
 * Callers must independently remeasure every line and all baseline positions,
 * page memberships and actual panel extents before accepting this proposal. */
export function proposePdfPanelVerticalGeometry(i:PanelInput,metrics:readonly RegionParagraphMetric[]):PanelVerticalGeometry[]{
 const {source,review,provenance,proofChildren,children,plan,actualPlan,dates,joins,details}=i;
 const proved=proposePdfRegionPanels(source,review,provenance,proofChildren,plan,{dates,continuations:joins,details});
 if(!same(structure(proofChildren),structure(children))||!same(plan.map(regionShape),actualPlan.map(regionShape)))return [];
 const resolved=resolveEditableFlowPlan(children,actualPlan);if(!resolved)return [];
 const result:PanelVerticalGeometry[]=[];
 for(const p of proved){
  const segment=p.page-1,actual=actualPlan[segment],flow=resolved[segment],page=source.pages.find(q=>q.page===p.page);
  if(p.side!=="left"||actual?.mode!=="columns"||flow?.mode!=="columns"||!page)continue;
  const panel=actual.leftPanel;if(!panel||panel.color.toLowerCase()!==p.color||!close(actual.leftFraction,p.outerFraction,.0001)||!close(actual.gutterPt,p.outerGutterPt,.025)||!close(panel.paddingPt[3],p.horizontalPaddingPt[0],.025)||!close(panel.paddingPt[1],p.horizontalPaddingPt[1],.025))continue;
  const rows=metrics.filter(m=>m.segment===segment&&m.region==="left"),first=rows[0],last=rows.at(-1);
  const left=flatten(flow.left).filter(n=>n.text.trim());
  if(!first||!last||rows.length!==left.length||rows.some((m,k)=>m.id!==left[k].id||!close(m.panelTop,first.panelTop,.025)||!close(m.panelBottom,first.panelBottom,.025)))continue;
  const anchors=[p.sourceIds[0],p.sourceIds.at(-1)!],firstSource=page.rows.find(r=>r.sourceId===anchors[0]),lastSource=page.rows.find(r=>r.sourceId===anchors[1]);
  if(!firstSource||!lastSource)continue;
  const boundId=(sourceId:string)=>{
   const join=joins.find(j=>continuationSourceIds(j).slice(1).includes(sourceId));
   const original=join?.firstSourceId??sourceId;
   const ref=provenance.filter(r=>r.sourceId===original&&r.page===p.page);
   return ref.length===1?ref[0].blockId:undefined;
  };
  if(boundId(anchors[0])!==first.id||boundId(anchors[1])!==last.id)continue;
  // A trailing attached detail/date is not a body baseline witness. Unknown
  // or ambiguous anchors, mixed source sizes and changed wrapped line counts
  // are not used to infer the panel edges.
  const bodyFirst=review.rows.find(r=>r.sourceId===anchors[0]),lastJoin=joins.find(j=>continuationSourceIds(j).at(-1)===anchors[1]);
  const bodyLast=review.rows.find(r=>r.sourceId===(lastJoin?.firstSourceId??anchors[1]));
  if(!bodyFirst||!bodyLast||bodyFirst.date||bodyFirst.detail||bodyLast.date||bodyLast.detail||first.lines!==(joins.find(j=>j.firstSourceId===anchors[0])?continuationSourceIds(joins.find(j=>j.firstSourceId===anchors[0])!).length:1)||last.lines!==(lastJoin?continuationSourceIds(lastJoin).length:1)||!close(first.size,firstSource.measuredSizePt,.1)||!close(last.size,lastSource.measuredSizePt,.1))continue;
  const panelTop=first.panelTop!,panelBottom=first.panelBottom!,lastBaseline=last.lastBaseline??(last.lines===1?last.baseline:NaN);
  if(![panelTop,panelBottom,first.top,first.baseline,last.top,last.height,lastBaseline,first.marginBefore].every(Number.isFinite)||first.marginBefore<0||!close(first.top-panelTop,panel.paddingPt[0]+first.marginBefore)||!close(panelBottom-(last.top+last.height),panel.paddingPt[2]))continue;
  const desiredTop=p.bbox[1]+first.baseline-firstSource.bbox[3],desiredBottom=p.bbox[3]+lastBaseline-lastSource.bbox[3];
  const start=(panel.startPt??0)+desiredTop-panelTop,top=first.top-desiredTop,bottom=desiredBottom-last.top-last.height;
  if(!bounded(start,flowLimits.maxPanelStartPt)||!bounded(top,flowLimits.maxPanelPaddingPt)||!bounded(bottom,flowLimits.maxPanelPaddingPt)||desiredBottom<=desiredTop||
     !close(start+top,(panel.startPt??0)+panel.paddingPt[0]+first.marginBefore,.025))continue;
  result.push({segment,firstBlockId:first.id,startPt:round(Math.max(0,start)),paddingTopPt:round(Math.max(0,top)),paddingBottomPt:round(Math.max(0,bottom)),desiredTop,desiredBottom});
 }
 return result;
}

export function applyPdfPanelVerticalGeometry(children:readonly ResumeNode[],plan:EditableFlowPlan,proposals:readonly PanelVerticalGeometry[]):{children:ResumeNode[];flowPlan:EditableFlowPlan}{
 const ids=new Set(proposals.map(p=>p.firstBlockId)),bySegment=new Map(proposals.map(p=>[p.segment,p]));
 const update=(ns:readonly ResumeNode[]):ResumeNode[]=>ns.map(n=>({...n,...(ids.has(n.id)?{typography:{...n.typography,spaceBefore:0}}:{}),...(n.children?{children:update(n.children)}:{})}));
 return {children:update(children),flowPlan:plan.map((s,k)=>{
  const p=bySegment.get(k);if(!p||s.mode!=="columns"||!s.leftPanel)return s;
  const leftPanel:EditableFlowPanel={...s.leftPanel,startPt:p.startPt,paddingPt:[p.paddingTopPt,s.leftPanel.paddingPt[1],p.paddingBottomPt,s.leftPanel.paddingPt[3]]};
  return {...s,leftPanel};
 })};
}
