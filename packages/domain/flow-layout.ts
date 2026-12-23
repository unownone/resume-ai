import {sha256} from "@noble/hashes/sha2.js";
import {bytesToHex,utf8ToBytes} from "@noble/hashes/utils.js";
import { EXPANDED_TREE_LIMITS } from "./import-limits.ts";
import type { ResumeDesign, ResumeNode } from "./types.ts";

/** Reviewed source flow expressed only in editable root-group membership and
 * ordinary relative column geometry. A segment is one source page; native
 * rendering may reflow but may never drop/reorder text to force it to fit. */
/** Opaque normal-flow panel. Physical padding is independent of text
 * color and natural content height; no source absolute coordinates. */
export type EditableFlowPanel={color:string;paddingPt:[top:number,right:number,bottom:number,left:number];startPt?:number};
export type EditableFlowSegment =
 | {mode:"single";blocks:string[];newPage:boolean;topInsetMm?:number}
 | {mode:"columns";lead:string[];left:string[];right:string[];leftFraction:number;gutterPt:number;readingOrder:"left-first"|"right-first";newPage:boolean;leftPanel?:EditableFlowPanel;topInsetMm?:number;firstDisplayBox?:FirstDisplayBox};
export type EditableFlowPlan=EditableFlowSegment[];
export const flowLimits=Object.freeze({segments:12,roots:EXPANDED_TREE_LIMITS.root,minFraction:.2,maxFraction:.8,minGutterPt:4,maxGutterPt:48,maxPanelPaddingPt:24,maxPanelStartPt:80,maxPanelHorizontalPaddingPt:24,minPanelBodyWidthPt:24,minTopInsetMm:0,maxTopInsetMm:60});
const safeId=(x:unknown):x is string=>typeof x==="string"&&/^[\w-]{1,100}$/u.test(x);
const ids=(value:unknown):value is string[]=>Array.isArray(value)&&value.length<=flowLimits.roots&&value.every(safeId);
const finite=(value:unknown,min:number,max:number):value is number=>typeof value==="number"&&Number.isFinite(value)&&value>=min&&value<=max;
const object=(value:unknown):value is Record<string,unknown>=>value!==null&&typeof value==="object"&&!Array.isArray(value);
const exactKeys=(value:Record<string,unknown>,keys:readonly string[])=>Object.keys(value).length===keys.length&&keys.every(k=>Object.hasOwn(value,k));
export function validateEditableFlowPanel(value:unknown):value is EditableFlowPanel{
 return object(value)&&exactKeys(value,["color","paddingPt",...(Object.hasOwn(value,"startPt")?["startPt"]:[])])&&(value.startPt===undefined||finite(value.startPt,0,flowLimits.maxPanelStartPt))&&typeof value.color==="string"&&/^#[0-9a-f]{6}$/iu.test(value.color)&&
   Array.isArray(value.paddingPt)&&value.paddingPt.length===4&&value.paddingPt.every(v=>finite(v,0,flowLimits.maxPanelPaddingPt))&&
   value.paddingPt[1]+value.paddingPt[3]<=flowLimits.maxPanelHorizontalPaddingPt;
}

/** Runtime checks are deliberately independent of transport schemas, since
 * old snapshots/local guest state may contain a stale or malformed plan.
 * Validate the complete visible root order; inner nodes can never be assigned
 * independently, duplicated, omitted or moved across a source region. */
export function validateEditableFlowPlan(children:readonly ResumeNode[],plan:unknown):plan is EditableFlowPlan{
 if(!Array.isArray(children)||children.some(n=>!object(n)||!safeId(n.id))||new Set(children.map(n=>n.id)).size!==children.length||!Array.isArray(plan)||!plan.length||plan.length>flowLimits.segments)return false;
 // A malformed local snapshot with a root ID reused in descendants
 // must not make a source region appear to reference both instances.
 const treeIds=new Set<string>(),stack=children.map(node=>({node,depth:1}));
 while(stack.length){
  const {node,depth}=stack.pop()!;
  if(!object(node)||!safeId(node.id)||treeIds.has(node.id)||depth>12||treeIds.size>=EXPANDED_TREE_LIMITS.nodes)return false;
  treeIds.add(node.id);
  if(node.children!==undefined){
    if(!Array.isArray(node.children)||node.children.length>flowLimits.roots)return false;
    for(const child of node.children)stack.push({node:child,depth:depth+1});
  }
 }
 const roots=children.filter(n=>!n.hidden);
 if(!roots.length||roots.length>flowLimits.roots||roots.some(n=>!safeId(n.id))||new Set(roots.map(n=>n.id)).size!==roots.length)return false;
 let offset=0;
 for(let page=0;page<plan.length;page++){
  const segment=plan[page];if(!object(segment)||segment.newPage!==(page>0)||
    (segment.topInsetMm!==undefined&&!finite(segment.topInsetMm,flowLimits.minTopInsetMm,flowLimits.maxTopInsetMm)))return false;
  const topKey=Object.hasOwn(segment,"topInsetMm")?["topInsetMm"]:[];
  let reading:string[];
  if(segment.mode==="single"){
    if(!exactKeys(segment,["mode","blocks","newPage",...topKey])||!ids(segment.blocks)||!segment.blocks.length)return false;
    reading=segment.blocks;
  }else if(segment.mode==="columns"){
    if(!exactKeys(segment,["mode","lead","left","right","leftFraction","gutterPt","readingOrder","newPage",...topKey,...(Object.hasOwn(segment,"leftPanel")?["leftPanel"]:[]),...(Object.hasOwn(segment,"firstDisplayBox")?["firstDisplayBox"]:[])])||
       (segment.firstDisplayBox!==undefined&&(!validateFirstDisplayBox(segment.firstDisplayBox)||!Array.isArray(segment.lead)||segment.firstDisplayBox.firstId!==segment.lead[0]||segment.firstDisplayBox.nextId!==segment.lead[1]))||
       (segment.leftPanel!==undefined&&!validateEditableFlowPanel(segment.leftPanel))||
       !ids(segment.lead)||!ids(segment.left)||!ids(segment.right)||!segment.left.length||!segment.right.length||
       !finite(segment.leftFraction,flowLimits.minFraction,flowLimits.maxFraction)||!finite(segment.gutterPt,flowLimits.minGutterPt,flowLimits.maxGutterPt)||
       (segment.readingOrder!=="left-first"&&segment.readingOrder!=="right-first"))return false;
    reading=[...segment.lead,...(segment.readingOrder==="left-first"?segment.left:segment.right),...(segment.readingOrder==="left-first"?segment.right:segment.left)];
  }else return false;
  if(offset+reading.length>roots.length)return false;
  for(const [index,id] of reading.entries()){
    const root=roots[offset+index];
    if(root.id!==id)return false;
    // Preserve a compatible authored root page break, but reject a plan
    // conflicting with a break inside a segment. Never silently suppress it.
    if(root.pageBreakBefore&&index!==0)return false;
  }
  offset+=reading.length;
 }
 return offset===roots.length;
}
type ResolvedSingle={mode:"single";newPage:boolean;main:ResumeNode[];reading:ResumeNode[];topInsetMm?:number};
type ResolvedColumns={mode:"columns";newPage:boolean;lead:ResumeNode[];left:ResumeNode[];right:ResumeNode[];leftFraction:number;gutterPt:number;readingOrder:"left-first"|"right-first";reading:ResumeNode[];leftPanel?:EditableFlowPanel;topInsetMm?:number;firstDisplayBox?:FirstDisplayBox};
export type ResolvedEditableFlowSegment=ResolvedSingle|ResolvedColumns;

/** Resolve only a complete valid plan; callers must use ordinary canonical
 * single-flow rendering when undefined. This never mutates the source tree. */
export function resolveEditableFlowPlan(children:readonly ResumeNode[],plan:unknown):ResolvedEditableFlowSegment[]|undefined{
 if(!validateEditableFlowPlan(children,plan))return;
 const byId=new Map(children.filter(n=>!n.hidden).map(n=>[n.id,n]));
 const get=(values:readonly string[])=>values.map(id=>byId.get(id)!);
 return plan.map(segment=>{
  if(segment.mode==="single"){const main=get(segment.blocks);return {mode:"single",newPage:segment.newPage,main,reading:main,...(segment.topInsetMm===undefined?{}:{topInsetMm:segment.topInsetMm})};}
  const lead=get(segment.lead),left=get(segment.left),right=get(segment.right);
  return {...segment,lead,left,right,reading:[...lead,...(segment.readingOrder==="left-first"?left:right),...(segment.readingOrder==="left-first"?right:left)]};
 });
}

/** An incompatible template/photo or stale root tree never partially applies
 * a plan. UI and native consumers must use their ordinary safe flow fallback. */
export function applicableEditableFlowPlan(draft:{children:readonly ResumeNode[];design:Partial<ResumeDesign>;photo?:string|null}):EditableFlowPlan|undefined{
 const {design}=draft;
 if(design.layout||draft.photo||!validateEditableFlowPlan(draft.children,design.flowPlan))return;
 // A panel must leave useful body width on the actual designed paper. Do
 // not squeeze or overlap text if a later margin/column edit invalidates it.
 const width=design.paper==="Letter"?612:210*72/25.4;
 const left=design.marginLeft??design.margin??16,right=design.marginRight??design.margin??16;
 if(design.flowPlan.some(segment=>segment.mode==="columns"&&segment.leftPanel&&
   (!finite(left,0,60)||!finite(right,0,60)||
    (width-(left+right)*72/25.4-segment.gutterPt)*segment.leftFraction-
      segment.leftPanel.paddingPt[1]-segment.leftPanel.paddingPt[3]<flowLimits.minPanelBodyWidthPt)))return;
 if(!design.flowPlan.some(segment=>segment.mode==="columns"&&segment.firstDisplayBox))return design.flowPlan;
 return design.flowPlan.map(segment=>{if(segment.mode!=="columns"||!segment.firstDisplayBox)return segment;const first=draft.children.find(n=>n.id===segment.lead[0]),next=draft.children.find(n=>n.id===segment.lead[1]);if(applicableFirstDisplayBox(design,segment,first,next))return segment;const {firstDisplayBox,...ordinary}=segment;return ordinary;});
}

/** Optional, revision-specific correction of the first, single-line display
 * box in a reviewed column lead. The ordinary segment inset stays unchanged.
 * Native renderers can retain ordinary flow while browser applies a verified
 * compact box only after actual glyph, baseline and fit checks. */
export type FirstDisplayBox={firstId:string;nextId:string;firstSha256:string;nextSha256:string;geometrySha256:string;normalHeightPt:number;heightPt:number;baseTopInsetMm:number;compensatedTopInsetMm:number;sourceFirstBaselinePt:number;sourceNextBaselinePt:number};
const sha=(x:unknown):x is string=>typeof x==="string"&&/^[a-f0-9]{64}$/u.test(x);
export function validateFirstDisplayBox(x:unknown):x is FirstDisplayBox{
 if(!object(x)||!exactKeys(x,["firstId","nextId","firstSha256","nextSha256","geometrySha256","normalHeightPt","heightPt","baseTopInsetMm","compensatedTopInsetMm","sourceFirstBaselinePt","sourceNextBaselinePt"])||
 !safeId(x.firstId)||!safeId(x.nextId)||x.firstId===x.nextId||!sha(x.firstSha256)||!sha(x.nextSha256)||!sha(x.geometrySha256)||
 !finite(x.normalHeightPt,6,60)||!finite(x.heightPt,6,60)||!finite(x.baseTopInsetMm,0,60)||!finite(x.compensatedTopInsetMm,0,60)||
 !finite(x.sourceFirstBaselinePt,0,842)||!finite(x.sourceNextBaselinePt,0,842))return false;
 const delta=x.normalHeightPt-x.heightPt;
 return delta>=.3&&delta<=8&&delta<=x.normalHeightPt*.25&&x.sourceNextBaselinePt>x.sourceFirstBaselinePt&&
 Math.abs((x.compensatedTopInsetMm-x.baseTopInsetMm)*72/25.4-delta/2)<=.5;
}
const canonical=(value:unknown):unknown=>Array.isArray(value)?value.map(canonical):object(value)?Object.fromEntries(Object.entries(value).filter(([,v])=>v!==undefined).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,v])=>[k,canonical(v)])):value;
const digest=(v:unknown)=>bytesToHex(sha256(utf8ToBytes(JSON.stringify(canonical(v)))));
export const firstDisplayNodeSha256=(n:ResumeNode)=>digest({id:n.id,type:n.type,text:n.text,richText:n.richText,typography:n.typography,style:n.style,children:n.children?.length?n.children:undefined,listStyle:n.listStyle,dividerAfter:n.dividerAfter,inlineAfter:n.inlineAfter,dates:n.dates,trailingDetail:n.trailingDetail,hidden:n.hidden||undefined,pageBreakBefore:n.pageBreakBefore||undefined});
export function firstDisplayGeometrySha256(design:Partial<ResumeDesign>,s:Extract<EditableFlowSegment,{mode:"columns"}>){
 const {flowPlan, ...rest}=design;const {firstDisplayBox, ...segment}=s;
 return digest({design:{font:"Instrument Sans",gap:14,size:11,color:"#006b58",align:"left",margin:16,paper:"A4",...rest},segment});
}
export function eligibleFirstDisplayPair(first:ResumeNode|undefined,next:ResumeNode|undefined):boolean{
 const uniform=(n:ResumeNode)=>{
  const runs=n.richText;if(!runs?.length)return true;
  const visible=runs.filter(r=>r.text.trim());if(!visible.length||runs.map(r=>r.text).join("")!==n.text||
   runs.some(r=>r.href||r.sizePt!==undefined||r.spacePt!==undefined||r.underline||r.strike||r.color!==undefined))return false;
  const bold=!!visible[0].bold,italic=!!visible[0].italic;
  return visible.every(r=>!!r.bold===bold&&!!r.italic===italic)&&(!bold||n.typography?.weight===700)&&(!italic||n.typography?.italic===true);
 };
 if(!first||!next||first.hidden||next.hidden||![first,next].every(n=>["paragraph","header","subtitle"].includes(n.type)&&!!n.text.trim()&&!/[\r\n\t]/u.test(n.text)&&!n.children?.length&&!n.inlineAfter&&!n.dividerAfter&&!n.trailingDetail&&!n.dates&&!n.style&&!n.listStyle&&uniform(n)))return false;
 const a=first.typography,b=next.typography;
 return !!a&&!!b&&finite(a.size,18,60)&&finite(b.size,6,24)&&b.size<=a.size*.8&&finite(a.weight,600,900)&&finite(b.weight,100,900)&&!!a.font&&!!b.font&&finite(a.lineHeight,1,3)&&finite(b.lineHeight,1,3);
}
export function applicableFirstDisplayBox(design:Partial<ResumeDesign>,s:Extract<EditableFlowSegment,{mode:"columns"}>,first:ResumeNode|undefined,next:ResumeNode|undefined):FirstDisplayBox|undefined{
 const token=s.firstDisplayBox;if(!validateFirstDisplayBox(token)||!eligibleFirstDisplayPair(first,next)||!first||!next||
 token.firstId!==s.lead[0]||token.nextId!==s.lead[1]||first.id!==token.firstId||next.id!==token.nextId||
 token.firstSha256!==firstDisplayNodeSha256(first)||token.nextSha256!==firstDisplayNodeSha256(next)||token.geometrySha256!==firstDisplayGeometrySha256(design,s)||
 Math.abs(token.baseTopInsetMm-(s.topInsetMm??design.marginTop??design.margin??16))>.001||
 token.heightPt<(first.typography!.size??60)*.8)return;
 return token;
}
