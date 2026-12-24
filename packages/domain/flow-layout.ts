import {historicalPortableFamilies} from "../fonts/historical.ts";
import {safeHref,richTextForNode} from "./rich-text.ts";
import {sha256} from "@noble/hashes/sha2.js";
import {bytesToHex,utf8ToBytes} from "@noble/hashes/utils.js";
import { EXPANDED_TREE_LIMITS } from "./import-limits.ts";
import type { ResumeDesign, ResumeNode, RichTextRun } from "./types.ts";

/** Reviewed source flow expressed only in editable root-group membership and
 * ordinary relative column geometry. A segment is one source page; native
 * rendering may reflow but may never drop/reorder text to force it to fit. */
/** Opaque normal-flow panel. Physical padding is independent of text
 * color and natural content height; no source absolute coordinates. */
export type EditableFlowPanel={color:string;paddingPt:[top:number,right:number,bottom:number,left:number];startPt?:number};
export type EditableFlowSegment =
 | {mode:"single";blocks:string[];newPage:boolean;topInsetMm?:number}
 | {mode:"columns";lead:string[];left:string[];right:string[];leftFraction:number;gutterPt:number;rightEndInsetPt?:number;readingOrder:"left-first"|"right-first";newPage:boolean;leftPanel?:EditableFlowPanel;topInsetMm?:number;firstDisplayBox?:FirstDisplayBox;thirdLeadBaseline?:ThirdLeadBaseline};
export type EditableFlowPlan=EditableFlowSegment[];
export const flowLimits=Object.freeze({segments:12,roots:EXPANDED_TREE_LIMITS.root,minFraction:.2,maxFraction:.8,minGutterPt:4,maxGutterPt:48,maxRightEndInsetPt:8,maxPanelPaddingPt:24,maxPanelStartPt:80,maxPanelHorizontalPaddingPt:24,minPanelBodyWidthPt:24,minTopInsetMm:0,maxTopInsetMm:60});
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
    if(!exactKeys(segment,["mode","lead","left","right","leftFraction","gutterPt","readingOrder","newPage",...topKey,...(Object.hasOwn(segment,"rightEndInsetPt")?["rightEndInsetPt"]:[]),...(Object.hasOwn(segment,"leftPanel")?["leftPanel"]:[]),...(Object.hasOwn(segment,"firstDisplayBox")?["firstDisplayBox"]:[]),...(Object.hasOwn(segment,"thirdLeadBaseline")?["thirdLeadBaseline"]:[])])||
       (segment.thirdLeadBaseline!==undefined&&(!validateThirdLeadBaseline(segment.thirdLeadBaseline)||!Array.isArray(segment.lead)||segment.thirdLeadBaseline.previousId!==segment.lead[1]||segment.thirdLeadBaseline.nextId!==segment.lead[2]))||
       (segment.firstDisplayBox!==undefined&&(!validateFirstDisplayBox(segment.firstDisplayBox)||!Array.isArray(segment.lead)||segment.firstDisplayBox.firstId!==segment.lead[0]||segment.firstDisplayBox.nextId!==segment.lead[1]))||
       (segment.leftPanel!==undefined&&!validateEditableFlowPanel(segment.leftPanel))||
       !ids(segment.lead)||!ids(segment.left)||!ids(segment.right)||!segment.left.length||!segment.right.length||
       !finite(segment.leftFraction,flowLimits.minFraction,flowLimits.maxFraction)||!finite(segment.gutterPt,flowLimits.minGutterPt,flowLimits.maxGutterPt)||
       (Object.hasOwn(segment,"rightEndInsetPt")&&!finite(segment.rightEndInsetPt,0,flowLimits.maxRightEndInsetPt))||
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
type ResolvedColumns={mode:"columns";newPage:boolean;lead:ResumeNode[];left:ResumeNode[];right:ResumeNode[];leftFraction:number;gutterPt:number;rightEndInsetPt?:number;readingOrder:"left-first"|"right-first";reading:ResumeNode[];leftPanel?:EditableFlowPanel;topInsetMm?:number;firstDisplayBox?:FirstDisplayBox;thirdLeadBaseline?:ThirdLeadBaseline};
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
    (width-(left+right)*72/25.4-segment.gutterPt-(segment.rightEndInsetPt??0))*segment.leftFraction-
      segment.leftPanel.paddingPt[1]-segment.leftPanel.paddingPt[3]<flowLimits.minPanelBodyWidthPt)))return;
 if(design.flowPlan.some(segment=>segment.mode==="columns"&&segment.rightEndInsetPt!==undefined&&
   (!finite(left,0,60)||!finite(right,0,60)||
    (width-(left+right)*72/25.4-segment.gutterPt-segment.rightEndInsetPt)*Math.min(segment.leftFraction,1-segment.leftFraction)<flowLimits.minPanelBodyWidthPt)))return;
 if(!design.flowPlan.some(segment=>segment.mode==="columns"&&(segment.firstDisplayBox||segment.thirdLeadBaseline)))return design.flowPlan;
 return design.flowPlan.map(segment=>{
  if(segment.mode!=="columns")return segment;
  let actual=segment;
  const [first,previous,next]=segment.lead.slice(0,3).map(id=>draft.children.find(n=>n.id===id));
  if(segment.firstDisplayBox&&!applicableFirstDisplayBox(design,segment,first,previous)){const {firstDisplayBox,...ordinary}=actual;actual=ordinary;}
  if(segment.thirdLeadBaseline&&!applicableThirdLeadBaseline(design,segment,previous,next)){const {thirdLeadBaseline,...ordinary}=actual;actual=ordinary;}
  return actual;
 });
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
// Empty child arrays and absent child arrays are identical editable trees;
// preview serialization expands empties while raw workspace may omit them.
// Preserve every other descendant field and order in the original digest.
const normalizeDescendantChildren=(n:ResumeNode):ResumeNode=>{const {children,...node}=n;return {...node,...(children?.length?{children:children.map(normalizeDescendantChildren)}:{})};};
export const firstDisplayNodeSha256=(n:ResumeNode)=>digest({id:n.id,type:n.type,text:n.text,richText:n.richText,typography:n.typography,style:n.style,children:n.children?.length?n.children.map(normalizeDescendantChildren):undefined,listStyle:n.listStyle,dividerAfter:n.dividerAfter,inlineAfter:n.inlineAfter,dates:n.dates,trailingDetail:n.trailingDetail,hidden:n.hidden||undefined,pageBreakBefore:n.pageBreakBefore||undefined});
export function firstDisplayGeometrySha256(design:Partial<ResumeDesign>,s:Extract<EditableFlowSegment,{mode:"columns"}>){
 // Native-only lexical/baseline witnesses do not alter the editor or TeX
 // physical geometry and independently hash the complete document (including
 // these flow tokens). Including them here would make mutually valid
 // witnesses recursively invalidate one another on exact review/save.
 const {flowPlan,nativeDisplayBaselines:_,nativeAdvanceWitnesses:__,nativeMixedBaselines:___,nativePitchWitness:____,nativeAuthoredRegions:_____,nativePdfAdjacent:______,nativeStyledBlanks:_______,...rest}=design;const {firstDisplayBox,thirdLeadBaseline, ...segment}=s;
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

/** Source-proven ordinary pitch between the second and third lead rows.
 * Stores no native font-box adjustment: each native renderer must measure
 * its own selected face/glyph extents and use only a legal nonnegative
 * ordinary gap, or retain the original layout. Independent of display box. */
export type ThirdLeadBaseline={previousId:string;nextId:string;previousSha256:string;nextSha256:string;geometrySha256:string;sourcePreviousBaselinePt:number;sourceNextBaselinePt:number;ordinaryGapPt:number};
export function validateThirdLeadBaseline(x:unknown):x is ThirdLeadBaseline{
 if(!object(x)||!exactKeys(x,["previousId","nextId","previousSha256","nextSha256","geometrySha256","sourcePreviousBaselinePt","sourceNextBaselinePt","ordinaryGapPt"])||
    !safeId(x.previousId)||!safeId(x.nextId)||x.previousId===x.nextId||!sha(x.previousSha256)||!sha(x.nextSha256)||!sha(x.geometrySha256)||
    !finite(x.sourcePreviousBaselinePt,0,842)||!finite(x.sourceNextBaselinePt,0,842)||!finite(x.ordinaryGapPt,0,12))return false;
 return finite(x.sourceNextBaselinePt-x.sourcePreviousBaselinePt,6,60);
}
export function eligibleThirdLeadPair(previous:ResumeNode|undefined,next:ResumeNode|undefined):boolean{
 if(!previous||!next||![previous,next].every(n=>!n.hidden&&["paragraph","subtitle","contact","header"].includes(n.type)&&!!n.text.trim()&&!/[\r\n\t]/u.test(n.text)&&
    !n.children?.length&&!n.inlineAfter&&!n.dividerAfter&&!n.trailingDetail&&!n.dates&&!n.style&&!n.listStyle&&(!n.richText?.length||n.richText.map(r=>r.text).join("")===n.text)&&!n.richText?.some(r=>r.href!==undefined&&safeHref(r.href)!==r.href||r.sizePt!==undefined||r.bold&&n.typography?.weight!==700||r.italic&&!n.typography?.italic)))return false;
 const a=previous.typography,b=next.typography;
 return !!a&&!!b&&!!a.font&&!!b.font&&finite(a.size,6,30)&&finite(b.size,6,24)&&finite(a.weight,100,900)&&finite(b.weight,100,900)&&finite(b.spaceBefore,0,12);
}
export function applicableThirdLeadBaseline(design:Partial<ResumeDesign>,s:Extract<EditableFlowSegment,{mode:"columns"}>,previous:ResumeNode|undefined,next:ResumeNode|undefined):ThirdLeadBaseline|undefined{
 const token=s.thirdLeadBaseline;
 if(!validateThirdLeadBaseline(token)||!eligibleThirdLeadPair(previous,next)||!previous||!next||token.previousId!==s.lead[1]||token.nextId!==s.lead[2]||
    previous.id!==token.previousId||next.id!==token.nextId||token.previousSha256!==firstDisplayNodeSha256(previous)||token.nextSha256!==firstDisplayNodeSha256(next)||
    token.geometrySha256!==firstDisplayGeometrySha256(design,s)||Math.abs(token.ordinaryGapPt-(next.typography!.spaceBefore??Infinity))>.0001)return;
 const pitch=token.sourceNextBaselinePt-token.sourcePreviousBaselinePt;
 if(pitch<Math.min(previous.typography!.size!,next.typography!.size!)*.95||pitch>Math.max(previous.typography!.size!,next.typography!.size!)*2.5)return;
 return token;
}

/** Native-only source baseline witness. It does not specify a browser linebox
 * or a page break and must never alter ordinary preview/PDF/TeX geometry. */
export type NativeThirdDisplayBaseline={blockId:string;followingId:string;blockSha256:string;followingSha256:string;sourceBaselinePt:number;sourceFollowingBaselinePt:number};
export const nativeAuthoredPitchBases=["literal-paragraph","literal-section-entry","literal-section-exit","literal-list-section-entry","literal-list-role-entry","literal-role-list-entry","literal-paragraph-list-entry","literal-list-paragraph-entry","literal-item-gap"] as const;
export type NativeAuthoredFlowRow={blockId:string;blockSha256:string;lineCount:number;sourcePitchPt:number;basis:typeof nativeAuthoredPitchBases[number];sourceLineHeight?:number};
export type NativeAuthoredFlow={basis:"literal-tex-flow";rows:NativeAuthoredFlowRow[]};
export function validateNativeAuthoredFlow(x:unknown):x is NativeAuthoredFlow{
 if(!object(x)||!exactKeys(x,["basis","rows"])||x.basis!=="literal-tex-flow"||!Array.isArray(x.rows)||!x.rows.length||x.rows.length>128)return false;
 const used=new Set<string>();return x.rows.every(r=>{
 if(!object(r)||!exactKeys(r,["blockId","blockSha256","lineCount","sourcePitchPt","basis",...(Object.hasOwn(r,"sourceLineHeight")?["sourceLineHeight"]:[])])||
 !safeId(r.blockId)||used.has(r.blockId)||!sha(r.blockSha256)||!Number.isInteger(r.lineCount)||!finite(r.lineCount,1,8)||!finite(r.sourcePitchPt,6,48)||
 !nativeAuthoredPitchBases.includes(r.basis as typeof nativeAuthoredPitchBases[number])||
 (Object.hasOwn(r,"sourceLineHeight")&&!finite(r.sourceLineHeight,1.1,1.5)))return false;
 used.add(r.blockId);return true;
 });
}
export type NativeDisplayBaselines={authoredFlow?:NativeAuthoredFlow;third?:NativeThirdDisplayBaseline;firstId:string;nextId:string;firstSha256:string;nextSha256:string;documentSha256:string;paper:"A4"|"Letter";baseTopInsetMm:number;sourceFirstBaselinePt:number;sourceNextBaselinePt:number};
export function validateNativeDisplayBaselines(x:unknown):x is NativeDisplayBaselines{
 return object(x)&&exactKeys(x,["firstId","nextId","firstSha256","nextSha256","documentSha256","paper","baseTopInsetMm","sourceFirstBaselinePt","sourceNextBaselinePt",...(Object.hasOwn(x,"third")?["third"]:[]),...(Object.hasOwn(x,"authoredFlow")?["authoredFlow"]:[])])&&
 safeId(x.firstId)&&safeId(x.nextId)&&x.firstId!==x.nextId&&sha(x.firstSha256)&&sha(x.nextSha256)&&sha(x.documentSha256)&&
 (x.paper==="A4"||x.paper==="Letter")&&finite(x.baseTopInsetMm,0,60)&&finite(x.sourceFirstBaselinePt,0,300)&&finite(x.sourceNextBaselinePt,0,300)&&
 x.sourceNextBaselinePt>x.sourceFirstBaselinePt&&x.sourceNextBaselinePt-x.sourceFirstBaselinePt>=6&&x.sourceNextBaselinePt-x.sourceFirstBaselinePt<=48&&(!Object.hasOwn(x,"authoredFlow")||!Object.hasOwn(x,"third")&&validateNativeAuthoredFlow(x.authoredFlow))&&(!Object.hasOwn(x,"third")||(
 object(x.third)&&exactKeys(x.third,["blockId","followingId","blockSha256","followingSha256","sourceBaselinePt","sourceFollowingBaselinePt"])&&
 safeId(x.third.blockId)&&safeId(x.third.followingId)&&new Set([x.firstId,x.nextId,x.third.blockId,x.third.followingId]).size===4&&
 sha(x.third.blockSha256)&&sha(x.third.followingSha256)&&finite(x.third.sourceBaselinePt,0,300)&&finite(x.third.sourceFollowingBaselinePt,0,300)&&
 finite(x.third.sourceBaselinePt-x.sourceNextBaselinePt,6,36)&&finite(x.third.sourceFollowingBaselinePt-x.third.sourceBaselinePt,6,48)));
}
export function nativeDisplayDocumentSha256(design:Partial<ResumeDesign>,children:readonly ResumeNode[]){
 const {nativeDisplayBaselines:_,nativeAdvanceWitnesses:__,nativeMixedBaselines:___,nativePitchWitness:____,nativeAuthoredRegions:_____,nativePdfAdjacent:______,nativeStyledBlanks:_______,...rest}=design;
 const shape=(nodes:readonly ResumeNode[]):unknown=>nodes.map(n=>({id:n.id,type:n.type,text:n.text,kind:n.kind,richText:n.richText,typography:n.typography,style:n.style,listStyle:n.listStyle,dividerAfter:n.dividerAfter,inlineAfter:n.inlineAfter,dates:n.dates,trailingDetail:n.trailingDetail,hidden:n.hidden||undefined,pageBreakBefore:n.pageBreakBefore||undefined,children:shape(n.children??[])}));
 return digest({design:{font:"Instrument Sans",gap:14,size:11,color:"#006b58",align:"left",margin:16,paper:"A4",...rest},children:shape(children)});
}
export function applicableNativeDisplayBaselines(draft:{children:readonly ResumeNode[];design:Partial<ResumeDesign>;photo?:string|null}):NativeDisplayBaselines|undefined{
 const {design,children,photo}=draft,token=design.nativeDisplayBaselines;
 if(!validateNativeDisplayBaselines(token)||design.layout||photo||children.length<2)return;
 const single=design.flowPlan?.[0];
 if(design.flowPlan&&(design.flowPlan.length!==1||single?.mode!=="single"||!validateEditableFlowPlan(children,design.flowPlan)))return;
 const [first,next]=children,visible=(nodes:readonly ResumeNode[]):boolean=>nodes.every(n=>!n.hidden&&!n.pageBreakBefore&&visible(n.children??[]));
 if(!visible(children)||!eligibleFirstDisplayPair(first,next)||first.id!==token.firstId||next.id!==token.nextId||
 firstDisplayNodeSha256(first)!==token.firstSha256||firstDisplayNodeSha256(next)!==token.nextSha256||
 nativeDisplayDocumentSha256(design,children)!==token.documentSha256||(design.paper??"A4")!==token.paper||
 Math.abs((single?.topInsetMm??design.marginTop??design.margin??16)-token.baseTopInsetMm)>.001)return;
 if(token.authoredFlow){
  if(!single||single.mode!=="single"||!design.flowPlan||design.flowPlan.length!==1)return;
  const flatten=(ns:readonly ResumeNode[]):ResumeNode[]=>ns.flatMap(n=>n.type==="list"&&!n.text.trim()?[...flatten(n.children??[])]:[n,...flatten(n.children??[])]);
  const physical=flatten(children);
  if(physical.length!==token.authoredFlow.rows.length+2||physical[0].id!==token.firstId||physical[1].id!==token.nextId)return;
  const authoredIds=new Set(token.authoredFlow.rows.map(r=>r.blockId));
  // Relative source pitch is compatible with adopted-font lexical advances
  // on the same exact authored document: the next gap starts after the real
  // last line, not a forced absolute row position. Independent PDF source
  // lexical positions or mixed adjacent baselines are not this same proof.
  if(validateNativeAdvanceWitnesses(design.nativeAdvanceWitnesses)&&design.nativeAdvanceWitnesses.basis!=="reviewed-adopted-font"&&design.nativeAdvanceWitnesses.rows.some(r=>authoredIds.has(r.blockId)))return;
  if(validateNativeMixedBaselines(design.nativeMixedBaselines)&&design.nativeMixedBaselines.rows.some(r=>[r.previousId,r.blockId,r.nextId].some(id=>authoredIds.has(id))))return;
  for(const [i,row] of token.authoredFlow.rows.entries()){
   const node=physical[i+2],previous=physical[i+1];
   const before=previous.type,after=node.type;
   const boundary=row.basis==="literal-paragraph"?before==="paragraph"&&after==="paragraph":
      row.basis==="literal-section-entry"?["paragraph","role"].includes(before)&&after==="section":
      row.basis==="literal-section-exit"?before==="section"&&["paragraph","role"].includes(after):
      row.basis==="literal-list-section-entry"?before==="bullet"&&after==="section":
      row.basis==="literal-list-role-entry"?before==="bullet"&&after==="role":
      row.basis==="literal-role-list-entry"?before==="role"&&after==="bullet":
      row.basis==="literal-paragraph-list-entry"?before==="paragraph"&&after==="bullet":
      row.basis==="literal-list-paragraph-entry"?before==="bullet"&&after==="paragraph":
      row.basis==="literal-item-gap"&&before==="bullet"&&after==="bullet";
   if(!boundary)return;
   if(node.id!==row.blockId||firstDisplayNodeSha256(node)!==row.blockSha256||!["paragraph","section","role","bullet"].includes(node.type)||
      !node.text.trim()||node.inlineAfter||node.trailingDetail||node.style||
      (row.sourceLineHeight===undefined?node.type!=="section":node.type==="section"||node.typography?.lineHeight!==row.sourceLineHeight))return;
  }
 }
 if(token.third){
  const third=children[2],following=children[3],t=token.third;
  if(!third||!following||!eligibleThirdLeadPair(next,third)||third.id!==t.blockId||following.id!==t.followingId||
   !["paragraph","section"].includes(following.type)||!following.text.trim()||following.inlineAfter||following.dates||following.trailingDetail||
   firstDisplayNodeSha256(third)!==t.blockSha256||firstDisplayNodeSha256(following)!==t.followingSha256||
   (validateNativeAdvanceWitnesses(design.nativeAdvanceWitnesses)&&design.nativeAdvanceWitnesses.rows.some(r=>[t.blockId,t.followingId].includes(r.blockId))))return;
 }
 return token;
}

/** Independently measured source lexical advances for a plain editable row;
 * native Word only unless separately consented source lexical preview;
 * never a browser tracking or page-fit instruction. */
export type NativeAdvanceToken={start:number;end:number;sourceWidthPt:number;sourceAdvancePt:number};
export type NativeAdvanceRow={blockId:string;blockSha256:string;font:string;weight:400|700;italic:boolean;sizePt:number;assetSha256:string;version:string;tokens:NativeAdvanceToken[];adoptedListWidthPt?:number;plainRaggedWidthPt?:number};
/** Absent basis denotes independently measured PDF source lexical advances.
 * Reviewed adopted-font basis uses exact selected font natural glyph geometry,
 * not measured original-page/source font identity. */
export type NativeTexGlueRow={blockId:string;blockSha256:string;font:string;weight:400;italic:false;sizePt:number;assetSha256:string;version:string;widthPt:number};
export type NativeTexGlue={model:"luaotfload-article-firstpass-v1";rows:NativeTexGlueRow[]};
export type NativeTexMarkedGlue={model:"luaotfload-article-ragged-marked-v1";rows:NativeTexGlueRow[];preview?:true};
export type NativeTexSentenceGapRow=Omit<NativeTexGlueRow,"weight"|"italic">&{offsets:number[]};
export type NativeTexSentenceGaps={model:"luaotfload-article-sentence-gap-v1";rows:NativeTexSentenceGapRow[];preview?:true};
export type NativeSourceTitleAdvanceRow=Omit<NativeAdvanceRow,"weight"|"italic"|"adoptedListWidthPt">&{weight:700;italic:false;tailWidthPt:number};
export type NativeAdvanceWitnesses={basis?:"reviewed-adopted-font";documentSha256:string;rows:NativeAdvanceRow[];texGlue?:NativeTexGlue;texMarkedGlue?:NativeTexMarkedGlue;texLinkedBullets?:NativeTexGlueRow[];titleRows?:NativeSourceTitleAdvanceRow[];sourcePreview?:true;texSentenceGaps?:NativeTexSentenceGaps;texPlainPreview?:true};
export function validateNativeAdvanceWitnesses(x:unknown):x is NativeAdvanceWitnesses{
 if(!object(x)||!exactKeys(x,["documentSha256","rows",...(Object.hasOwn(x,"basis")?["basis"]:[]),...(Object.hasOwn(x,"texGlue")?["texGlue"]:[]),...(Object.hasOwn(x,"texMarkedGlue")?["texMarkedGlue"]:[]),...(Object.hasOwn(x,"texLinkedBullets")?["texLinkedBullets"]:[]),...(Object.hasOwn(x,"titleRows")?["titleRows"]:[]),...(Object.hasOwn(x,"sourcePreview")?["sourcePreview"]:[]),...(Object.hasOwn(x,"texSentenceGaps")?["texSentenceGaps"]:[]),...(Object.hasOwn(x,"texPlainPreview")?["texPlainPreview"]:[])])||Object.hasOwn(x,"sourcePreview")&&(x.sourcePreview!==true||Object.hasOwn(x,"basis")||!Array.isArray(x.rows)||!x.rows.length)||(Object.hasOwn(x,"basis")&&x.basis!=="reviewed-adopted-font")||!sha(x.documentSha256)||!Array.isArray(x.rows)||x.rows.length>16)return false;
 if(Object.hasOwn(x,"texPlainPreview")&&(x.texPlainPreview!==true||x.basis!=="reviewed-adopted-font"||!x.rows.some(r=>object(r)&&Object.hasOwn(r,"plainRaggedWidthPt"))))return false;
 const ids=new Set<string>();let count=0;
 if(Object.hasOwn(x,"texGlue")){
  const glue=x.texGlue;if(x.basis!=="reviewed-adopted-font"||!object(glue)||!exactKeys(glue,["model","rows"])||glue.model!=="luaotfload-article-firstpass-v1"||
    !Array.isArray(glue.rows)||!glue.rows.length||glue.rows.length>4)return false;
  for(const r of glue.rows){if(!object(r)||!exactKeys(r,["blockId","blockSha256","font","weight","italic","sizePt","assetSha256","version","widthPt"])||
    !safeId(r.blockId)||ids.has(r.blockId)||!sha(r.blockSha256)||!sha(r.assetSha256)||typeof r.font!=="string"||r.font.length>100||
    r.weight!==400||r.italic!==false||!finite(r.sizePt,6,24)||!finite(r.widthPt,100,600)||typeof r.version!=="string"||!/^[1-9][0-9]{0,2}\.[0-9]{1,6}$/u.test(r.version))return false;ids.add(r.blockId);}
 }
 if(Object.hasOwn(x,"texMarkedGlue")){
  const glue=x.texMarkedGlue;if(x.basis!=="reviewed-adopted-font"||!object(glue)||!exactKeys(glue,["model","rows",...(Object.hasOwn(glue,"preview")?["preview"]:[])])||Object.hasOwn(glue,"preview")&&glue.preview!==true||glue.model!=="luaotfload-article-ragged-marked-v1"||
    !Array.isArray(glue.rows)||!glue.rows.length||glue.rows.length>4)return false;
  for(const r of glue.rows){if(!object(r)||!exactKeys(r,["blockId","blockSha256","font","weight","italic","sizePt","assetSha256","version","widthPt"])||
    !safeId(r.blockId)||ids.has(r.blockId)||!sha(r.blockSha256)||!sha(r.assetSha256)||typeof r.font!=="string"||r.font.length>100||
    r.weight!==400||r.italic!==false||!finite(r.sizePt,6,18)||!finite(r.widthPt,100,600)||typeof r.version!=="string"||!/^[1-9][0-9]{0,2}\.[0-9]{1,6}$/u.test(r.version))return false;ids.add(r.blockId);}
 }
 if(Object.hasOwn(x,"texLinkedBullets")){
  if(x.basis!=="reviewed-adopted-font"||!Array.isArray(x.texLinkedBullets)||!x.texLinkedBullets.length||x.texLinkedBullets.length>4)return false;
  for(const r of x.texLinkedBullets){if(!object(r)||!exactKeys(r,["blockId","blockSha256","font","weight","italic","sizePt","assetSha256","version","widthPt"])||
    !safeId(r.blockId)||ids.has(r.blockId)||!sha(r.blockSha256)||!sha(r.assetSha256)||typeof r.font!=="string"||r.font.length>100||
    r.weight!==400||r.italic!==false||!finite(r.sizePt,6,18)||!finite(r.widthPt,100,600)||typeof r.version!=="string"||!/^[1-9][0-9]{0,2}\.[0-9]{1,6}$/u.test(r.version))return false;ids.add(r.blockId);}
 }
 if(Object.hasOwn(x,"texSentenceGaps")){
  const sentence=x.texSentenceGaps;if(x.basis!=="reviewed-adopted-font"||!object(sentence)||!exactKeys(sentence,["model","rows",...(Object.hasOwn(sentence,"preview")?["preview"]:[])])||Object.hasOwn(sentence,"preview")&&sentence.preview!==true||sentence.model!=="luaotfload-article-sentence-gap-v1"||!Array.isArray(sentence.rows)||!sentence.rows.length||sentence.rows.length>4)return false;
  const seen=new Set<string>();
  for(const r of sentence.rows){
   if(!object(r)||!exactKeys(r,["blockId","blockSha256","font","sizePt","assetSha256","version","widthPt","offsets"])||!safeId(r.blockId)||seen.has(r.blockId)||ids.has(r.blockId)||!sha(r.blockSha256)||!sha(r.assetSha256)||
    typeof r.font!=="string"||r.font.length>100||!finite(r.sizePt,6,18)||!finite(r.widthPt,100,600)||typeof r.version!=="string"||!/^[1-9][0-9]{0,2}\.[0-9]{1,6}$/u.test(r.version)||
    !Array.isArray(r.offsets)||!r.offsets.length||r.offsets.length>4||r.offsets.some((v,i)=>!Number.isInteger(v)||!finite(v,2,1999)||i>0&&v<=(r.offsets as number[])[i-1]))return false;
   const natural=x.rows.find(n=>object(n)&&n.blockId===r.blockId);
   if(!natural||natural.blockSha256!==r.blockSha256||natural.font!==r.font||natural.sizePt!==r.sizePt||natural.assetSha256!==r.assetSha256||natural.version!==r.version||natural.weight!==400||natural.italic!==false||
      !Array.isArray(natural.tokens)||r.offsets.some(i=>!natural.tokens.some((t:unknown)=>object(t)&&t.end===i+1)))return false;
   seen.add(r.blockId);
  }
 }
 if(Object.hasOwn(x,"titleRows")){
  if(!Array.isArray(x.titleRows)||!x.titleRows.length||x.titleRows.length>12)return false;
  for(const r of x.titleRows){
   if(!object(r)||!exactKeys(r,["blockId","blockSha256","font","weight","italic","sizePt","assetSha256","version","tokens","tailWidthPt"])||
    !safeId(r.blockId)||ids.has(r.blockId)||!sha(r.blockSha256)||!sha(r.assetSha256)||typeof r.font!=="string"||r.font.length>100||r.weight!==700||r.italic!==false||
    !finite(r.sizePt,6,18)||!finite(r.tailWidthPt,.1,200)||typeof r.version!=="string"||!/^[1-9][0-9]{0,2}\.[0-9]{1,6}$/u.test(r.version)||
    !Array.isArray(r.tokens)||!r.tokens.length||r.tokens.length>24||(count+=r.tokens.length)>512)return false;
   ids.add(r.blockId);let previous=0;
   for(const t of r.tokens){if(!object(t)||!exactKeys(t,["start","end","sourceWidthPt","sourceAdvancePt"])||!Number.isInteger(t.start)||!Number.isInteger(t.end)||t.start!==previous||!finite(t.end,t.start+2,200)||!finite(t.sourceWidthPt,.1,200)||!finite(t.sourceAdvancePt,t.sourceWidthPt+.1,t.sourceWidthPt+24))return false;previous=t.end;}
  }
 }
 if(!x.rows.length&&!x.texGlue&&!x.texMarkedGlue&&!x.texLinkedBullets&&!x.titleRows)return false;
 return x.rows.every(row=>{
  if(!object(row)||!exactKeys(row,["blockId","blockSha256","font","weight","italic","sizePt","assetSha256","version","tokens",...(Object.hasOwn(row,"adoptedListWidthPt")?["adoptedListWidthPt"]:[]),...(Object.hasOwn(row,"plainRaggedWidthPt")?["plainRaggedWidthPt"]:[])])||
   (Object.hasOwn(row,"plainRaggedWidthPt")&&(x.basis!=="reviewed-adopted-font"||row.weight!==400||row.italic!==false||!finite(row.plainRaggedWidthPt,100,600)))||
   (Object.hasOwn(row,"adoptedListWidthPt")&&(x.basis!=="reviewed-adopted-font"||!finite(row.adoptedListWidthPt,100,600)))||
   !safeId(row.blockId)||ids.has(row.blockId)||!sha(row.blockSha256)||!sha(row.assetSha256)||typeof row.font!=="string"||row.font.length>100||
   !(row.weight===400||row.weight===700)||typeof row.italic!=="boolean"||!finite(row.sizePt,6,24)||typeof row.version!=="string"||!/^[1-9][0-9]{0,2}\.[0-9]{1,6}$/u.test(row.version)||
   !Array.isArray(row.tokens)||!row.tokens.length||row.tokens.length>128||(count+=row.tokens.length)>512)return false;
  ids.add(row.blockId);let previous=0;
  return row.tokens.every(t=>{if(!object(t)||!exactKeys(t,["start","end","sourceWidthPt","sourceAdvancePt"])||
    !Number.isInteger(t.start)||!Number.isInteger(t.end)||!finite(t.start,previous,2000)||!finite(t.end,t.start+2,2000)||!finite(t.sourceWidthPt,.1,500)||!finite(t.sourceAdvancePt,t.sourceWidthPt+.1,t.sourceWidthPt+24))return false;previous=t.end;return true;});
 });
}
/** The adopted model uses the independently reviewed right-column width
 * and literal list body indentation; no output/target line fit. */
export function nativeTexGlueWidthPt(children:readonly ResumeNode[],design:Partial<ResumeDesign>,id:string,size:number):number|undefined{
 if(!validateEditableFlowPlan(children,design.flowPlan))return;
 const resolved=resolveEditableFlowPlan(children,design.flowPlan);if(!resolved)return;
 const contains=(ns:readonly ResumeNode[]):boolean=>ns.some(n=>n.id===id||contains(n.children??[]));
 const matches=resolved.flatMap((segment,i)=>segment.mode==="columns"&&contains(segment.right)?[design.flowPlan![i]]:[]);
 if(matches.length!==1||matches[0].mode!=="columns")return;
 const segment=matches[0],body=(design.paper==="Letter"?612:210*72/25.4)-((design.marginLeft??design.margin??16)+(design.marginRight??design.margin??16))*72/25.4;
 const locate=(ns:readonly ResumeNode[],parent?:ResumeNode):{node:ResumeNode;parent?:ResumeNode}|undefined=>{for(const node of ns){if(node.id===id)return {node,parent};const nested=locate(node.children??[],node);if(nested)return nested;}};
 const hit=locate(children),list={...hit?.parent?.listStyle,...hit?.node.listStyle};
 if(!hit||hit.parent?.type!=="list"||!finite(list.indent,.3,8))return;
 const width=(body-segment.gutterPt-(segment.rightEndInsetPt??0))*(1-segment.leftFraction)-list.indent*size;
 return finite(width,100,600)?width:undefined;
}
/** A plain adopted-font bullet can use natural advance review only in a
 * complete reviewed main column with exact literal list indentation. */
export function nativeAdoptedBulletWidthPt(children:readonly ResumeNode[],design:Partial<ResumeDesign>,id:string,size:number):number|undefined{
 if(!validateEditableFlowPlan(children,design.flowPlan))return;
 const resolved=resolveEditableFlowPlan(children,design.flowPlan);if(!resolved)return;
 const contains=(ns:readonly ResumeNode[]):boolean=>ns.some(n=>n.id===id||contains(n.children??[]));
 if(resolved.filter(s=>s.mode==="single"&&contains(s.main)).length!==1)return;
 const locate=(ns:readonly ResumeNode[],parent?:ResumeNode,grand?:ResumeNode):{node:ResumeNode;parent?:ResumeNode;grand?:ResumeNode}|undefined=>{for(const node of ns){if(node.id===id)return {node,parent,grand};const nested=locate(node.children??[],node,parent);if(nested)return nested;}};
 const hit=locate(children),list={...hit?.parent?.listStyle,...hit?.node.listStyle};
 if(!hit||hit.node.type!=="bullet"||hit.parent?.type!=="list"||hit.grand?.type==="list"||!hit.parent.children?.every(n=>n.type==="bullet"&&!n.children?.length)||list.marker!=="bullet"||!finite(list.indent,.3,8)||!finite(list.markerInset,0,30)||list.indent*size<=list.markerInset)return;
 const body=(design.paper==="Letter"?612:210*72/25.4)-((design.marginLeft??design.margin??16)+(design.marginRight??design.margin??16))*72/25.4;
 const width=body-list.indent*size;return finite(width,100,600)?width:undefined;
}
/** Complete reviewed main-column physical width for a marked paragraph. */
export function nativeAdoptedMarkedWidthPt(children:readonly ResumeNode[],design:Partial<ResumeDesign>,id:string):number|undefined{
 if(!validateEditableFlowPlan(children,design.flowPlan))return;
 const resolved=resolveEditableFlowPlan(children,design.flowPlan);if(!resolved)return;
 const contains=(ns:readonly ResumeNode[]):boolean=>ns.some(n=>n.id===id||contains(n.children??[]));
 if(resolved.filter(s=>s.mode==="single"&&contains(s.main)).length!==1)return;
 const body=(design.paper==="Letter"?612:210*72/25.4)-((design.marginLeft??design.margin??16)+(design.marginRight??design.margin??16))*72/25.4;
 return finite(body,100,600)?body:undefined;
}

/** Preserve only exact learned positive sentence blanks already stored in the
 * editable row. A native lexical witness must cover each such literal blank. */
export function nativeExplicitAdvanceBlanks(node:ResumeNode,row:NativeAdvanceRow):Map<number,number>|undefined{
 const out=new Map<number,number>();let offset=0;
 for(const r of node.richText??[]){
  if(r.href||r.bold||r.italic||r.underline||r.strike||r.color||r.sizePt!==undefined)return;
  if(r.spacePt!==undefined){
   if(node.type!=="paragraph"||r.text!==" "||!finite(r.spacePt,row.sizePt*.15,row.sizePt*.65)||
     !/[.!?]$/u.test(node.text.slice(0,offset))||!/[A-Z]/u.test(node.text[offset+1]??""))return;
   const token=row.tokens.find(t=>t.end-1===offset);
   if(!token||Math.abs(token.sourceAdvancePt-token.sourceWidthPt-r.spacePt)>.035||out.size>=4)return;
   out.set(offset,r.spacePt);
  }
  offset+=r.text.length;
 }
 return offset===node.text.length?out:undefined;
}
export function applicableNativeAdvanceWitnesses(draft:{children:readonly ResumeNode[];design:Partial<ResumeDesign>;photo?:string|null}):NativeAdvanceWitnesses|undefined{
 const {children,design,photo}=draft,witness=design.nativeAdvanceWitnesses;
 if(!validateNativeAdvanceWitnesses(witness)||design.layout||photo||nativeDisplayDocumentSha256(design,children)!==witness.documentSha256)return;
 // A compact or independently authored native display row must not also
 // undergo native lexical spacing changes that could alter its wrap. These
 // independently validated proofs can coexist on disjoint physical rows.
 const baselineRows=new Set<string>();
 if(validateNativeDisplayBaselines(design.nativeDisplayBaselines)){
  baselineRows.add(design.nativeDisplayBaselines.firstId);baselineRows.add(design.nativeDisplayBaselines.nextId);
  if(design.nativeDisplayBaselines.third){baselineRows.add(design.nativeDisplayBaselines.third.blockId);baselineRows.add(design.nativeDisplayBaselines.third.followingId);}
 }
 if(validateEditableFlowPlan(children,design.flowPlan))for(const segment of design.flowPlan){
  if(segment.mode!=="columns")continue;
  if(segment.firstDisplayBox){baselineRows.add(segment.firstDisplayBox.firstId);baselineRows.add(segment.firstDisplayBox.nextId);}
  if(segment.thirdLeadBaseline){baselineRows.add(segment.thirdLeadBaseline.previousId);baselineRows.add(segment.thirdLeadBaseline.nextId);}
 }
 if([...witness.rows,...(witness.texGlue?.rows??[]),...(witness.texMarkedGlue?.rows??[]),...(witness.texLinkedBullets??[]),...(witness.titleRows??[])].some(r=>baselineRows.has(r.blockId)))return;
 if((witness.texGlue||witness.texMarkedGlue||witness.texLinkedBullets)&&(design.nativeMixedBaselines||design.nativePitchWitness))return;
 if((witness.texMarkedGlue||witness.texLinkedBullets)&&(design.typography?.underlineLinks!==false||"nativeStyledBlanks" in design&&design.nativeStyledBlanks))return;
 const nodes=new Map<string,ResumeNode>(),parents=new Map<string,ResumeNode>();const visit=(ns:readonly ResumeNode[],parent?:ResumeNode):boolean=>ns.every(n=>{if(n.hidden||nodes.has(n.id))return false;nodes.set(n.id,n);if(parent)parents.set(n.id,parent);return visit(n.children??[],n);});
 if(!visit(children))return;
 for(const row of witness.texGlue?.rows??[]){
  const node=nodes.get(row.blockId),t=node?.typography,parent=node&&parents.get(node.id),list={...parent?.listStyle,...node?.listStyle},width=nativeTexGlueWidthPt(children,design,row.blockId,row.sizePt);
  if(!node||node.type!=="bullet"||parent?.type!=="list"||parents.get(parent.id)?.type==="list"||!parent.children?.every(n=>n.type==="bullet"&&!n.children?.length)||
   list.marker!=="bullet"||!finite(list.indent,.3,8)||!finite(list.markerInset,0,30)||list.indent*row.sizePt<=list.markerInset||
   node.children?.length||node.dates||node.trailingDetail||node.inlineAfter||node.dividerAfter||node.style||!t||t.font!==row.font||t.size!==row.sizePt||
   t.weight!==400||t.italic||t.underline||t.strike||(t.letterSpacing??0)!==0||t.align!=="justify"||width===undefined||Math.abs(width-row.widthPt)>.15||
   !node.richText?.length||node.richText.some(r=>r.href||r.bold||r.italic||r.underline||r.strike||r.color||r.sizePt!==undefined||r.spacePt!==undefined)||
   node.richText.map(r=>r.text).join("")!==node.text||firstDisplayNodeSha256(node)!==row.blockSha256)return;
 }
 for(const row of witness.texMarkedGlue?.rows??[]){
  const node=nodes.get(row.blockId),t=node?.typography,width=nativeAdoptedMarkedWidthPt(children,design,row.blockId);
  if(!node||node.type!=="paragraph"||node.children?.length||node.dates||node.trailingDetail||node.inlineAfter||node.dividerAfter||node.style||node.listStyle||
    !t||t.font!==row.font||t.size!==row.sizePt||t.weight!==400||t.italic||t.underline||t.strike||(t.letterSpacing??0)!==0||(t.align??design.align??"left")!=="left"||
    width===undefined||Math.abs(width-row.widthPt)>.15||!node.richText?.length||node.richText.some(r=>r.bold||r.italic||r.strike||r.sizePt!==undefined||r.spacePt!==undefined)||
    !node.richText.some(r=>r.href)||!node.richText.some(r=>r.underline)||node.richText.map(r=>r.text).join("")!==node.text||firstDisplayNodeSha256(node)!==row.blockSha256)return;
 }
 for(const row of witness.texLinkedBullets??[]){
  const node=nodes.get(row.blockId),t=node?.typography,width=nativeAdoptedBulletWidthPt(children,design,row.blockId,row.sizePt);
  if(!node||node.type!=="bullet"||node.children?.length||node.dates||node.trailingDetail||node.inlineAfter||node.dividerAfter||node.style||node.listStyle||
    !t||t.font!==row.font||t.size!==row.sizePt||t.weight!==400||t.italic||t.underline||t.strike||(t.letterSpacing??0)!==0||(t.align??design.align??"left")!=="left"||
    width===undefined||Math.abs(width-row.widthPt)>.15||!node.richText?.length||!node.richText.some(r=>r.href)||
    node.richText.some(r=>r.href&&safeHref(r.href)!==r.href||r.bold||r.italic||r.underline||r.strike||r.sizePt!==undefined||r.spacePt!==undefined)||
    node.richText.map(r=>r.text).join("")!==node.text||firstDisplayNodeSha256(node)!==row.blockSha256)return;
 }
 for(const row of witness.titleRows??[]){
  const node=nodes.get(row.blockId),t=node?.typography,title=node?.text.trimEnd(),regions=validateEditableFlowPlan(children,design.flowPlan)?resolveEditableFlowPlan(children,design.flowPlan):undefined;
  const contains=(ns:readonly ResumeNode[]):boolean=>ns.some(n=>n.id===row.blockId||contains(n.children??[]));
  if(!node||!title||!regions||regions.filter(s=>s.mode==="single"&&s.newPage&&contains(s.main)).length!==1||
     !["section","paragraph","role"].includes(node.type)||node.inlineAfter||node.style||node.listStyle||witness.basis==="reviewed-adopted-font"&&!!node.trailingDetail||node.dividerAfter&&node.type!=="section"||
     !t||t.font!==row.font||t.weight!==700||t.italic||t.size!==row.sizePt||t.underline||t.strike||t.tabWidth!==undefined||(t.letterSpacing??0)!==0||(t.align??design.align??"left")!=="left"||
     node.text!==title&&node.text!==title+" "||title.length>200||!/^[ -~\u2014]+$/u.test(title)||!node.richText?.length||
     node.richText.some(r=>r.href||(witness.basis==="reviewed-adopted-font"?r.bold!==true:!!r.bold)||r.italic||r.underline||r.strike||r.color||r.sizePt!==undefined||r.spacePt!==undefined)||node.richText.map(r=>r.text).join("")!==node.text||
     firstDisplayNodeSha256(node)!==row.blockSha256||row.tokens.some(r=>r.end>=title.length||title[r.end-1]!==" ")||
     row.tokens.at(-1)!.end>=title.length)return;
 }
 for(const row of witness.rows){const node=nodes.get(row.blockId),t=node?.typography;
  const parent=node&&parents.get(node.id),list={...parent?.listStyle,...node?.listStyle};
  const adoptedWidth=row.adoptedListWidthPt===undefined?undefined:nativeAdoptedBulletWidthPt(children,design,row.blockId,row.sizePt);
  const adoptedBullet=witness.basis==="reviewed-adopted-font"&&adoptedWidth!==undefined&&Math.abs(adoptedWidth-row.adoptedListWidthPt!)<=.15;
  if(row.adoptedListWidthPt!==undefined&&!adoptedBullet)return;
  if(row.plainRaggedWidthPt!==undefined){
   const body=nativeAdoptedMarkedWidthPt(children,design,row.blockId);
   const width=node?.type==="bullet"&&body!==undefined?adoptedWidth:body;
   if(width===undefined||Math.abs(width-row.plainRaggedWidthPt)>.15||row.weight!==400||row.italic||(t?.align??design.align??"left")!=="left"||node?.richText?.some(r=>r.spacePt!==undefined))return;
  }
  const eligibleBullet=node?.type==="bullet"&&(witness.basis===undefined||adoptedBullet)&&parent?.type==="list"&&list.marker==="bullet"&&finite(list.indent,.3,8)&&finite(list.markerInset,0,30)&&list.indent*row.sizePt>list.markerInset&&
     parents.get(parent.id)?.type!=="list"&&parent.children?.every(n=>n.type==="bullet"&&!n.children?.length);
  if(!node||node.type!=="paragraph"&&!eligibleBullet||node.children?.length||node.dates||node.trailingDetail||node.inlineAfter||node.dividerAfter||
   node.style||node.listStyle&&!eligibleBullet||!t||t.font!==row.font||t.size!==row.sizePt||t.weight!==row.weight||!!t.italic!==row.italic||(t.letterSpacing??0)!==0||
   t.underline||t.strike||t.align==="justify"||!node.richText?.length||(!nativeExplicitAdvanceBlanks(node,row)||witness.basis!==undefined&&node.richText.some(r=>r.spacePt!==undefined))||
   node.richText.map(r=>r.text).join("")!==node.text||firstDisplayNodeSha256(node)!==row.blockSha256||
   row.tokens.some(g=>g.end>=node.text.length||node.text[g.end-1]!==" "||g.start>0&&node.text[g.start-1]!==" "))return;
 }
 for(const row of witness.texSentenceGaps?.rows??[]){
  const node=nodes.get(row.blockId),t=node?.typography,width=nativeAdoptedMarkedWidthPt(children,design,row.blockId);
  if(!node||node.type!=="paragraph"||node.children?.length||node.dates||node.trailingDetail||node.inlineAfter||node.dividerAfter||node.style||node.listStyle||
     !t||t.font!==row.font||t.size!==row.sizePt||t.weight!==400||t.italic||t.underline||t.strike||(t.letterSpacing??0)!==0||(t.align??design.align??"left")!=="left"||
     width===undefined||Math.abs(width-row.widthPt)>.15||!node.richText?.length||node.richText.some(r=>r.href||r.bold||r.italic||r.underline||r.strike||r.color||r.sizePt!==undefined||r.spacePt!==undefined)||
     node.richText.map(r=>r.text).join("")!==node.text||firstDisplayNodeSha256(node)!==row.blockSha256||row.offsets.some(i=>!/[a-z]\.$/u.test(node.text.slice(0,i))||node.text[i]!==" "||!/[A-Z]/u.test(node.text[i+1]??"")))return;
 }
 return witness;
}

/** Only the explicitly consented visible single-region browser proof may
 * survive public/PDF projection. Other Word-only source/title rows stay
 * private, and the complete visible document hash must still verify. */
export function sourceLexicalPreviewWitness(draft:{children:readonly ResumeNode[];design:Partial<ResumeDesign>;photo?:string|null}):NativeAdvanceWitnesses|undefined{
 const witness=applicableNativeAdvanceWitnesses(draft),plan=applicableEditableFlowPlan(draft),regions=plan&&resolveEditableFlowPlan(draft.children,plan);
 if(witness?.sourcePreview!==true||!regions)return;
 const visible=new Set<string>(),walk=(ns:readonly ResumeNode[])=>ns.forEach(n=>{if(!n.hidden){visible.add(n.id);walk(n.children??[]);}});
 for(const segment of regions)if(segment.mode==="single")walk(segment.main);
 const rows=witness.rows.filter(r=>visible.has(r.blockId));if(!rows.length)return;
 const selected:NativeAdvanceWitnesses={documentSha256:witness.documentSha256,rows,sourcePreview:true};
 return applicableNativeAdvanceWitnesses({...draft,design:{...draft.design,nativeAdvanceWitnesses:selected}});
}

/** Exact source mixed-paint row sharing a source baseline, preceded by an
 * independent multiline source paragraph and followed by a measured row.
 * Native-only metadata, not a general compact line-height override. */
export type NativeMixedBaselineRow={previousId:string;blockId:string;nextId:string;previousSha256:string;blockSha256:string;nextSha256:string;previousLines:number;sourcePreviousPitchPt:number;sourceNextPitchPt:number;previousJustified?:true;entry?:{headingId:string;headingSha256:string;sourcePitchPt:number};exit?:true;exitDateBasis?:"explicit-adopted-date"};
export type NativeMixedBaselines={documentSha256:string;rows:NativeMixedBaselineRow[]};
export function validateNativeMixedBaselines(x:unknown):x is NativeMixedBaselines{
 if(!object(x)||!exactKeys(x,["documentSha256","rows"])||!sha(x.documentSha256)||!Array.isArray(x.rows)||!x.rows.length||x.rows.length>8)return false;
 const used=new Set<string>();
 return x.rows.every(r=>{
  if(!object(r)||!exactKeys(r,["previousId","blockId","nextId","previousSha256","blockSha256","nextSha256","previousLines","sourcePreviousPitchPt","sourceNextPitchPt",...(Object.hasOwn(r,"previousJustified")?["previousJustified"]:[]),...(Object.hasOwn(r,"entry")?["entry"]:[]),...(Object.hasOwn(r,"exit")?["exit"]:[]),...(Object.hasOwn(r,"exitDateBasis")?["exitDateBasis"]:[])])||(Object.hasOwn(r,"previousJustified")&&r.previousJustified!==true)||
  (Object.hasOwn(r,"exit")&&r.exit!==true)||(Object.hasOwn(r,"exitDateBasis")&&(r.exit!==true||r.exitDateBasis!=="explicit-adopted-date"))||
  (Object.hasOwn(r,"entry")&&(!object(r.entry)||!exactKeys(r.entry,["headingId","headingSha256","sourcePitchPt"])||!safeId(r.entry.headingId)||!sha(r.entry.headingSha256)||!finite(r.entry.sourcePitchPt,6,60)))||
  !safeId(r.previousId)||!safeId(r.blockId)||!safeId(r.nextId)||new Set([r.previousId,r.blockId,r.nextId]).size!==3||used.has(r.blockId)||
  !sha(r.previousSha256)||!sha(r.blockSha256)||!sha(r.nextSha256)||!Number.isInteger(r.previousLines)||!finite(r.previousLines,2,6)||
  !finite(r.sourcePreviousPitchPt,6,24)||!finite(r.sourceNextPitchPt,6,80))return false;used.add(r.blockId);return true;
 });
}
export function applicableNativeMixedBaselines(draft:{children:readonly ResumeNode[];design:Partial<ResumeDesign>;photo?:string|null}):NativeMixedBaselines|undefined{
 const {children,design,photo}=draft,token=design.nativeMixedBaselines,plan=applicableEditableFlowPlan(draft);
 if(!validateNativeMixedBaselines(token)||design.layout||photo||!plan||nativeDisplayDocumentSha256(design,children)!==token.documentSha256)return;
 const lexical=new Set(applicableNativeAdvanceWitnesses(draft)?.rows.map(row=>row.blockId)??[]);
 if(token.rows.some(row=>[row.previousId,row.blockId,row.nextId].some(id=>lexical.has(id))))return;
 const regions=resolveEditableFlowPlan(children,plan)?.flatMap(s=>s.mode==="single"?[s.main]:[s.lead,s.left,s.right]);
 const flat=(ns:readonly ResumeNode[]):ResumeNode[]=>ns.flatMap(n=>n.hidden?[]:[n,...flat(n.children??[])]);
 const all=regions?.map(flat);if(!all)return;
 for(const r of token.rows){
  const hits=all.filter(ns=>ns.some(n=>n.id===r.blockId));if(hits.length!==1)return;
  const ns=hits[0],i=ns.findIndex(n=>n.id===r.blockId),a=ns[i-1],b=ns[i],c=ns[i+1];
  if(!a||!b||!c||a.id!==r.previousId||c.id!==r.nextId||a.type!=="paragraph"||b.type!=="paragraph"||a.children?.length||b.children?.length||
   !a.typography?.font||a.typography.font!==b.typography?.font||b.typography.lineHeight!==1||b.typography.spaceBefore!==0||
   firstDisplayNodeSha256(a)!==r.previousSha256||firstDisplayNodeSha256(b)!==r.blockSha256||firstDisplayNodeSha256(c)!==r.nextSha256)return;
  if(r.entry){
   const h=ns[i-2];
   if(!h||h.id!==r.entry.headingId||h.type!=="section"||h.children?.[0]?.id!==a.id||h.dividerAfter||h.hidden||h.pageBreakBefore||h.dates||h.trailingDetail||h.inlineAfter||h.style||h.listStyle||
      h.typography?.font!==a.typography?.font||firstDisplayNodeSha256(h)!==r.entry.headingSha256||!h.typography||h.typography.weight!==700||
      a.typography?.weight!==400||!finite(a.typography.spaceBefore,.25,80)||lexical.has(h.id))return;
  }
  if(r.exit){
   if(c.type!=="role"||c.hidden||c.pageBreakBefore||c.dividerAfter||c.trailingDetail||c.inlineAfter||c.style||!c.dates||
      c.typography?.font!==b.typography.font||c.typography?.weight!==700||!finite(c.typography.spaceBefore,.25,24)||
      design.typography?.date?.font!==c.typography.font||design.typography.date.size!==c.typography.size||!design.typography.date.italic)return;
  }
  if(r.previousJustified){
   const siblings=(xs:readonly ResumeNode[]):boolean=>xs.some((n,i)=>n.id===a.id&&xs[i+1]?.id===b.id||siblings(n.children??[]));
   if(!siblings(children)||[a,b].some(n=>n.hidden||n.pageBreakBefore||n.dividerAfter||n.inlineAfter||n.trailingDetail||n.dates||n.style||n.listStyle||
      !n.typography||n.typography.weight!==400||n.typography.italic||n.typography.underline||n.typography.strike||n.typography.tabWidth||
      (n.typography.letterSpacing??0)!==0||!n.richText?.length||n.richText.map(x=>x.text).join("")!==n.text||
      n.richText.some(x=>x.href||x.italic||x.underline||x.strike||x.spacePt!==undefined))||
      a.typography!.size!==b.typography!.size||a.typography!.align&&a.typography!.align!=="left"||
      a.richText!.some(x=>x.bold||x.sizePt!==undefined||x.color||!x.text)||
      b.richText!.some(x=>x.text.trim()&&!x.color&&b.typography!.color!==a.typography!.color)||
      a.text!==a.text.trim()||b.text!==b.text.trim())return;
  }
 }
 return token;
}

/** Independent PDF source line counts/baselines, corroborated by actual
 * editor line measurements in the same reviewed region. Native Word only.
 * This is not an instruction to fit pages, force wraps or change text. */
export type NativePitchRow={blockId:string;blockSha256:string;sourceLines:number;previewLines:number;sourcePitchPt:number;sourceFirstBaselinePt:number;sourceLastBaselinePt:number;sourceLexicalSha256?:string};
export const nativePitchLexicalSha256=(row:NativeAdvanceRow)=>digest(row);
export type NativePitchGroup={segment:number;region:"left"|"right"|"main";rows:NativePitchRow[]};
export type NativePitchWitness={basis:"verified-pdf-source-lines";documentSha256:string;groups:NativePitchGroup[]};
export function validateNativePitchWitness(x:unknown):x is NativePitchWitness{
 if(!object(x)||!exactKeys(x,["basis","documentSha256","groups"])||x.basis!=="verified-pdf-source-lines"||
    !sha(x.documentSha256)||!Array.isArray(x.groups)||!x.groups.length||x.groups.length>24)return false;
 const ids=new Set<string>();let rows=0,lines=0;
 return x.groups.every(group=>{
  if(!object(group)||!exactKeys(group,["segment","region","rows"])||!Number.isInteger(group.segment)||!finite(group.segment,0,flowLimits.segments-1)||
    !["left","right","main"].includes(String(group.region))||!Array.isArray(group.rows)||group.rows.length<2||group.rows.length>32)return false;
  let previous:NativePitchRow|undefined;let multi=false;
  const valid=group.rows.every(r=>{
   if(!object(r)||!exactKeys(r,["blockId","blockSha256","sourceLines","previewLines","sourcePitchPt","sourceFirstBaselinePt","sourceLastBaselinePt",...(Object.hasOwn(r,"sourceLexicalSha256")?["sourceLexicalSha256"]:[])])||
      (Object.hasOwn(r,"sourceLexicalSha256")&&!sha(r.sourceLexicalSha256))||
      !safeId(r.blockId)||ids.has(r.blockId)||!sha(r.blockSha256)||!Number.isInteger(r.sourceLines)||!finite(r.sourceLines,1,12)||
      r.previewLines!==r.sourceLines||!finite(r.sourcePitchPt,6,27)||!finite(r.sourceFirstBaselinePt,0,900)||!finite(r.sourceLastBaselinePt,0,900)||
      Math.abs(r.sourceLastBaselinePt-r.sourceFirstBaselinePt-(r.sourceLines-1)*r.sourcePitchPt)>(r.sourceLines===1?.001:.25))return false;
   if(previous){const interval=r.sourceFirstBaselinePt-previous.sourceLastBaselinePt;
    if(interval<r.sourcePitchPt-.25||interval>80||Math.abs(previous.sourcePitchPt-r.sourcePitchPt)>.05)return false;}
   ids.add(r.blockId);rows++;lines+=r.sourceLines;multi||=r.sourceLines>1;previous=r as NativePitchRow;
   return rows<=96&&lines<=384;
  });
  return valid&&multi;
 });
}
export function applicableNativePitchWitness(draft:{children:readonly ResumeNode[];design:Partial<ResumeDesign>;photo?:string|null}):NativePitchWitness|undefined{
 const {children,design,photo}=draft,token=design.nativePitchWitness,plan=applicableEditableFlowPlan(draft);
 if(!validateNativePitchWitness(token)||!plan||design.layout||photo||
    nativeDisplayDocumentSha256(design,children)!==token.documentSha256)return;
 // Native row witnesses which can change wrapping or override baseline
 // geometry must not compete with cumulative pitch. Even unchanged stale
 // proof metadata is excluded conservatively here.
 const excluded=new Set<string>();
 const lexical=applicableNativeAdvanceWitnesses(draft),exactLexical=lexical&&lexical.basis===undefined&&!lexical.texGlue?new Map(lexical.rows.map(r=>[r.blockId,r])):new Map<string,NativeAdvanceRow>();
 if(validateNativeAdvanceWitnesses(design.nativeAdvanceWitnesses))for(const r of design.nativeAdvanceWitnesses.rows)if(!exactLexical.has(r.blockId))excluded.add(r.blockId);
 for(const r of [...(design.nativeAdvanceWitnesses?.texGlue?.rows??[]),...(design.nativeAdvanceWitnesses?.texMarkedGlue?.rows??[]),...(design.nativeAdvanceWitnesses?.texLinkedBullets??[])])excluded.add(r.blockId);
 if(validateNativeMixedBaselines(design.nativeMixedBaselines))for(const r of design.nativeMixedBaselines.rows)for(const id of [r.previousId,r.blockId,r.nextId])excluded.add(id);
 if(validateNativeDisplayBaselines(design.nativeDisplayBaselines)){
  const d=design.nativeDisplayBaselines;
  for(const id of [d.firstId,d.nextId,d.third?.blockId,d.third?.followingId,...(d.authoredFlow?.rows.map(r=>r.blockId)??[])])if(id)excluded.add(id);
 }
 const inline=(ns:readonly ResumeNode[])=>{for(const n of ns){if(n.inlineAfter)excluded.add(n.inlineAfter);inline(n.children??[]);}};inline(children);
 const resolved=resolveEditableFlowPlan(children,plan);if(!resolved)return;
 const bulletSafe=new Set<string>();
 const inspectLists=(ns:readonly ResumeNode[],lists:readonly ResumeNode[]=[],ancestorBullet=false)=>{
  for(const n of ns){
   if(n.hidden)continue;
   if(n.type==="bullet"&&!ancestorBullet&&lists.length<=1&&[...lists,n].every(x=>x.listStyle?.marker===undefined||x.listStyle.marker==="bullet"))bulletSafe.add(n.id);
   inspectLists(n.children??[],n.type==="list"?[...lists,n]:lists,ancestorBullet||n.type==="bullet");
  }
 };
 inspectLists(children);
 const physical=(ns:readonly ResumeNode[]):ResumeNode[]=>ns.flatMap(n=>n.hidden?[]:n.type==="list"&&!n.text.trim()?[...physical(n.children??[])]:[n,...physical(n.children??[])]);
 for(const group of token.groups){
  const seg=resolved[group.segment];
  if(!seg||group.region==="main"&&seg.mode!=="single"||group.region!=="main"&&seg.mode!=="columns")return;
  const region=seg.mode==="single"?seg.main:group.region==="left"?seg.left:seg.right,ns=physical(region);
  const start=ns.findIndex(n=>n.id===group.rows[0].blockId);if(start<0)return;
  let previous:ResumeNode|undefined;
  for(const [i,r] of group.rows.entries()){
   const n=ns[start+i],t=n?.typography,dependency=exactLexical.get(r.blockId);
   if(dependency?group.region!=="main"||r.sourceLexicalSha256!==nativePitchLexicalSha256(dependency):r.sourceLexicalSha256!==undefined)return;
   if(!n||n.id!==r.blockId||excluded.has(n.id)||firstDisplayNodeSha256(n)!==r.blockSha256||
      !["paragraph","bullet"].includes(n.type)||n.type==="bullet"&&!bulletSafe.has(n.id)||n.children?.length||n.hidden||n.pageBreakBefore||n.inlineAfter||n.dividerAfter||n.dates||n.trailingDetail||n.style||
      !n.text.trim()||!t?.font||!finite(t.size,6,18)||!finite(t.lineHeight,1.1,1.5)||Math.abs(t.size*t.lineHeight-r.sourcePitchPt)>.06||
      !(t.weight===400||t.weight===700)||t.underline||t.strike||t.tabWidth!==undefined||!finite(t.letterSpacing??0,0,0)||
      (design.typography?.emphasisFont&&design.typography.emphasisFont!==t.font)||
      (n.richText?.length&&n.richText.map(a=>a.text).join("")!==n.text)||
      n.richText?.some(a=>a.href||a.underline||a.strike||a.spacePt!==undefined&&!dependency||a.sizePt!==undefined&&a.sizePt!==t.size||a.bold||a.italic))return;
   if(previous&&(previous.typography?.font!==t.font||previous.typography.size!==t.size||previous.typography.weight!==t.weight||!!previous.typography.italic!==!!t.italic))return;
   previous=n;
  }
 }
 return token;
}

/** Explicit owner-reviewed literal TeX boundary intervals, restricted to
 * contiguous rows following a section heading on an explicit single region
 * page. The line counts are observed editor counts, not source wrap claims. */
/** First physical right-column section exit into an independently verified
 * homogeneous body with separately retained terminal inline heading. */
export type NativeAuthoredRightEntry={segment:number;headingId:string;headingSha256:string;bodyId:string;bodySha256:string;inlineId:string;inlineSha256:string;sourcePitchPt:number;bodyLines:number;exit?:{roleId:string;roleSha256:string;sourcePitchPt:number}};
export type NativeAuthoredTerminalEntry=Pick<NativeAuthoredFlowRow,"blockId"|"blockSha256"|"sourcePitchPt">&{basis:"literal-section-exit";sourceLineHeight:number;naturalPrefix?:{end:number;assetSha256:string}};
export type NativeAuthoredRegions={basis:"literal-tex-region";documentSha256:string;groups:{segment:number;region?:"left";anchorId:string;anchorSha256:string;rows:NativeAuthoredFlowRow[];terminalMarked?:{row:NativeAuthoredFlowRow;previewLineCount:2|3};terminalEntry?:NativeAuthoredTerminalEntry}[];rightEntries?:NativeAuthoredRightEntry[]};
export function validateNativeAuthoredRegions(x:unknown):x is NativeAuthoredRegions{
 if(!object(x)||!exactKeys(x,["basis","documentSha256","groups",...(Object.hasOwn(x,"rightEntries")?["rightEntries"]:[])])||x.basis!=="literal-tex-region"||!sha(x.documentSha256)||!Array.isArray(x.groups)||x.groups.length>8||
   !x.groups.length&&!Array.isArray(x.rightEntries)||Object.hasOwn(x,"rightEntries")&&(!Array.isArray(x.rightEntries)||!x.rightEntries.length||x.rightEntries.length>8))return false;
 const used=new Set<string>();return x.groups.every(g=>{
  if(!object(g)||!exactKeys(g,["segment","anchorId","anchorSha256","rows",...(Object.hasOwn(g,"terminalMarked")?["terminalMarked"]:[]),...(Object.hasOwn(g,"terminalEntry")?["terminalEntry"]:[]),...(Object.hasOwn(g,"region")?["region"]:[])])||!Number.isInteger(g.segment)||(Object.hasOwn(g,"region")?g.region!=="left"||g.segment!==0:!finite(g.segment,1,8))||used.has(g.segment+":"+(g.region??"main"))||!safeId(g.anchorId)||!sha(g.anchorSha256)||!Array.isArray(g.rows)||g.rows.length<2||g.rows.length>48||!validateNativeAuthoredFlow({basis:"literal-tex-flow",rows:g.rows}))return false;
  if(Object.hasOwn(g,"terminalEntry")){
   const entry=g.terminalEntry;
   if(g.region==="left"||Object.hasOwn(g,"terminalMarked")||!object(entry)||!exactKeys(entry,["blockId","blockSha256","sourcePitchPt","basis","sourceLineHeight",...(Object.hasOwn(entry,"naturalPrefix")?["naturalPrefix"]:[])])||
      !safeId(entry.blockId)||!sha(entry.blockSha256)||entry.basis!=="literal-section-exit"||!finite(entry.sourcePitchPt,6,48)||!finite(entry.sourceLineHeight,1.1,1.5)||g.rows.some(r=>r.blockId===entry.blockId))return false;
   if(Object.hasOwn(entry,"naturalPrefix")&&(!object(entry.naturalPrefix)||!exactKeys(entry.naturalPrefix,["end","assetSha256"])||!Number.isInteger(entry.naturalPrefix.end)||!finite(entry.naturalPrefix.end,12,1000)||!sha(entry.naturalPrefix.assetSha256)))return false;
  }
  if(Object.hasOwn(g,"terminalMarked")){
   if(g.region==="left")return false;
   const terminal=g.terminalMarked;
   if(!object(terminal)||!exactKeys(terminal,["row","previewLineCount"])||!(terminal.previewLineCount===2||terminal.previewLineCount===3)||
      !validateNativeAuthoredFlow({basis:"literal-tex-flow",rows:[terminal.row]})||!object(terminal.row)||terminal.row.lineCount!==2||
      terminal.row.basis!=="literal-section-exit"||!finite(terminal.row.sourceLineHeight,1.1,1.5))return false;
   const terminalId=terminal.row.blockId;if(g.rows.some(r=>r.blockId===terminalId))return false;
  }
  used.add(g.segment+":"+(g.region??"main"));return true;
 })&&(!Array.isArray(x.rightEntries)||x.rightEntries.every(e=>{
  if(!object(e)||!exactKeys(e,["segment","headingId","headingSha256","bodyId","bodySha256","inlineId","inlineSha256","sourcePitchPt","bodyLines",...(Object.hasOwn(e,"exit")?["exit"]:[])])||
     !Number.isInteger(e.segment)||!finite(e.segment,0,11)||used.has(e.segment+":right")||!safeId(e.headingId)||!safeId(e.bodyId)||!safeId(e.inlineId)||
     new Set([e.headingId,e.bodyId,e.inlineId]).size!==3||!sha(e.headingSha256)||!sha(e.bodySha256)||!sha(e.inlineSha256)||
     !finite(e.sourcePitchPt,6,48)||!Number.isInteger(e.bodyLines)||!finite(e.bodyLines,3,8))return false;
  if(Object.hasOwn(e,"exit")&&(!object(e.exit)||!exactKeys(e.exit,["roleId","roleSha256","sourcePitchPt"])||!safeId(e.exit.roleId)||
     [e.headingId,e.bodyId,e.inlineId].includes(e.exit.roleId)||!sha(e.exit.roleSha256)||!finite(e.exit.sourcePitchPt,6,48)))return false;
  used.add(e.segment+":right");return true;
 }));
}
export function applicableNativeAuthoredRegions(draft:{children:readonly ResumeNode[];design:Partial<ResumeDesign>;photo?:string|null}):NativeAuthoredRegions|undefined{
 const {children,design,photo}=draft,token=design.nativeAuthoredRegions,plan=applicableEditableFlowPlan(draft);
 if(!validateNativeAuthoredRegions(token)||!plan||design.layout||photo||design.nativeDisplayBaselines||design.nativePitchWitness||design.nativeMixedBaselines||
   design.nativeAdvanceWitnesses&&design.nativeAdvanceWitnesses.basis!=="reviewed-adopted-font"||nativeDisplayDocumentSha256(design,children)!==token.documentSha256)return;
 const segments=resolveEditableFlowPlan(children,plan);if(!segments)return;
 // A hidden empty list still hides every descendant. Flatten only
 // physically visible authored rows so private IDs cannot survive in a
 // public or selected export witness through a skipped list wrapper.
 const physical=(ns:readonly ResumeNode[]):ResumeNode[]=>ns.flatMap(n=>n.hidden?[]:n.type==="list"&&!n.text.trim()?physical(n.children??[]):[n,...physical(n.children??[])]);
 for(const group of token.groups){
  const segment=segments[group.segment];if(!segment)return;
  if(group.region==="left"?(segment.mode!=="columns"||segment.readingOrder!=="left-first"||!segment.leftPanel||!finite(segment.leftPanel.startPt,0,30)):segment.mode!=="single"||!segment.newPage)return;
  const ns=physical(segment.mode==="columns"?segment.left:segment.main),anchor=ns[0];
  if(group.region==="left"){
   const adv=design.nativeAdvanceWitnesses,ids=new Set(ns.map(n=>n.id));
   if(ns.length!==group.rows.length+1||ns.some(n=>!["section","paragraph"].includes(n.type)||n.dates||n.trailingDetail||n.inlineAfter||n.style||richTextForNode(n).some(r=>r.href||r.underline||r.strike||r.italic||r.spacePt!==undefined))||
     [...(adv?.rows??[]),...(adv?.texGlue?.rows??[]),...(adv?.texMarkedGlue?.rows??[]),...(adv?.texLinkedBullets??[])].some(r=>ids.has(r.blockId)))return;
  }
  if(!anchor||anchor.id!==group.anchorId||firstDisplayNodeSha256(anchor)!==group.anchorSha256||anchor.type!=="section"||!anchor.dividerAfter||anchor.hidden||anchor.inlineAfter||anchor.style)return;
  for(const [i,row] of group.rows.entries()){
   const n=ns[i+1],prev=ns[i];if(!n||n.id!==row.blockId||row.blockSha256!==firstDisplayNodeSha256(n)||n.hidden||n.pageBreakBefore||n.inlineAfter||n.trailingDetail||n.style||!n.text.trim()||
     richTextForNode(n).some(r=>r.underline||r.strike||r.sizePt!==undefined&&r.sizePt!==n.typography?.size)||
     (row.sourceLineHeight===undefined?n.type!=="section":n.type==="section"||n.typography?.lineHeight!==row.sourceLineHeight))return;
   const a=prev.type,b=n.type;
   const boundary=row.basis==="literal-paragraph"?["paragraph","role"].includes(a)&&["paragraph","role"].includes(b):
   row.basis==="literal-section-entry"?["paragraph","role"].includes(a)&&b==="section":row.basis==="literal-section-exit"?a==="section"&&["paragraph","role"].includes(b):
   row.basis==="literal-list-section-entry"?a==="bullet"&&b==="section":row.basis==="literal-list-role-entry"?a==="bullet"&&b==="role":row.basis==="literal-role-list-entry"?a==="role"&&b==="bullet":row.basis==="literal-paragraph-list-entry"?a==="paragraph"&&b==="bullet":row.basis==="literal-list-paragraph-entry"?a==="bullet"&&b==="paragraph":row.basis==="literal-item-gap"&&a==="bullet"&&b==="bullet";
   if(!boundary)return;
  }
  if(group.terminalEntry){
   const entry=group.terminalEntry,n=ns[group.rows.length+1],previous=ns[group.rows.length];
   if(ns.length!==group.rows.length+2||!n||!previous||previous.type!=="section"||!previous.dividerAfter||group.rows.at(-1)?.lineCount!==1||
      n.type!=="paragraph"||n.id!==entry.blockId||entry.blockSha256!==firstDisplayNodeSha256(n)||n.typography?.lineHeight!==entry.sourceLineHeight||
      n.hidden||n.pageBreakBefore||n.inlineAfter||n.trailingDetail||n.style||n.dates||n.dividerAfter||n.children?.length||!n.text.trim()||
      design.typography?.underlineLinks!==false||!richTextForNode(n).some(r=>r.href)||!richTextForNode(n).some(r=>r.underline)||
      applicableNativeAdvanceWitnesses(draft)?.texMarkedGlue?.rows.some(r=>r.blockId===n.id))return;
   if(entry.naturalPrefix){
    const runs=richTextForNode(n),first=runs[0],face=n.typography?.font?historicalPortableFamilies[n.typography.font]?.faces.find(f=>f.weight===400&&f.style==="normal"):undefined;
    if(!first||!runs[1]?.href||first.text!==n.text.slice(0,entry.naturalPrefix.end)+" "||first.href||first.underline||first.bold||first.italic||first.strike||first.sizePt!==undefined||first.spacePt!==undefined||face?.sha256!==entry.naturalPrefix.assetSha256)return;
   }

  }
  if(group.terminalMarked){
   const row=group.terminalMarked.row,n=ns[group.rows.length+1],previous=ns[group.rows.length],marked=applicableNativeAdvanceWitnesses(draft)?.texMarkedGlue,glue=marked?.rows.find(r=>r.blockId===row.blockId);
   if(ns.length!==group.rows.length+2||!n||!previous||previous.type!=="section"||!previous.dividerAfter||n.type!=="paragraph"||n.id!==row.blockId||
      !glue||group.terminalMarked.previewLineCount===2&&marked?.preview!==true||glue.blockSha256!==row.blockSha256||row.blockSha256!==firstDisplayNodeSha256(n)||n.typography?.lineHeight!==row.sourceLineHeight||
      n.hidden||n.pageBreakBefore||n.inlineAfter||n.trailingDetail||n.style||!n.text.trim())return;
  }
 }
 for(const entry of token.rightEntries??[]){
  const segment=segments[entry.segment];if(!segment||segment.mode!=="columns"||segment.readingOrder!=="left-first")return;
  const [heading,body,inline,role]=physical(segment.right);
  if(!heading||!body||!inline||heading.id!==entry.headingId||body.id!==entry.bodyId||inline.id!==entry.inlineId||
    firstDisplayNodeSha256(heading)!==entry.headingSha256||firstDisplayNodeSha256(body)!==entry.bodySha256||firstDisplayNodeSha256(inline)!==entry.inlineSha256||
    heading.type!=="section"||body.type!=="paragraph"||inline.type!=="section"||inline.inlineAfter!==body.id||
    heading.children?.find(n=>!n.hidden)?.id!==body.id||!heading.dividerAfter||!inline.dividerAfter||body.dividerAfter||body.children?.length||
    [heading,body,inline].some(n=>n.hidden||n.pageBreakBefore||n.style||n.dates||n.trailingDetail)||heading.inlineAfter||body.inlineAfter||body.typography?.align!=="justify"||
    !finite(body.typography?.spaceBefore,.25,24))return;
  if(entry.exit&&(!role||role.id!==entry.exit.roleId||firstDisplayNodeSha256(role)!==entry.exit.roleSha256||
     role.type!=="role"||!role.dates||role.hidden||role.pageBreakBefore||role.dividerAfter||role.inlineAfter||role.trailingDetail||role.style||
     inline.children?.find(n=>!n.hidden)?.id!==role.id||role.typography?.font!==body.typography?.font||role.typography?.weight!==700||
     role.typography.size!==body.typography?.size||!finite(role.typography.spaceBefore,.25,24)))return;
 }
 return token;
}

/** Independently extracted source PDF baseline endpoints for two complete
 * neighboring editable rows. Unlike a TeX literal pitch, counts describe
 * actual source lines observed and independently corroborated in the editor. */
export type NativePdfAdjacentRow={id:string;sha256:string;sourceLines:number;previewLines:number;firstBaselinePt:number;lastBaselinePt:number;rightCellBasis?:"explicit-adopted-face"};
export type NativePdfAdjacentWitness={basis:"verified-pdf-adjacent-rows";documentSha256:string;pairs:{segment:number;previous:NativePdfAdjacentRow;next:NativePdfAdjacentRow}[]};
export function validateNativePdfAdjacent(x:unknown):x is NativePdfAdjacentWitness{
 if(!object(x)||!exactKeys(x,["basis","documentSha256","pairs"])||x.basis!=="verified-pdf-adjacent-rows"||!sha(x.documentSha256)||!Array.isArray(x.pairs)||!x.pairs.length||x.pairs.length>64)return false;
 const used=new Set<string>(),rows=new Map<string,NativePdfAdjacentRow>();
 const row=(r:unknown):r is NativePdfAdjacentRow=>object(r)&&exactKeys(r,["id","sha256","sourceLines","previewLines","firstBaselinePt","lastBaselinePt",...(Object.hasOwn(r,"rightCellBasis")?["rightCellBasis"]:[])])&&(!Object.hasOwn(r,"rightCellBasis")||r.rightCellBasis==="explicit-adopted-face")&&safeId(r.id)&&sha(r.sha256)&&Number.isInteger(r.sourceLines)&&finite(r.sourceLines,1,12)&&r.sourceLines===r.previewLines&&finite(r.firstBaselinePt,0,900)&&finite(r.lastBaselinePt,0,900)&&(r.sourceLines===1?Math.abs(r.lastBaselinePt-r.firstBaselinePt)<.001:finite((r.lastBaselinePt-r.firstBaselinePt)/(r.sourceLines-1),6,27));
 return x.pairs.every(p=>{
  if(!object(p)||!exactKeys(p,["segment","previous","next"])||!Number.isInteger(p.segment)||!finite(p.segment,1,flowLimits.segments-1)||!row(p.previous)||!row(p.next)||p.next.id===p.previous.id||used.has(p.next.id)||!finite(p.next.firstBaselinePt-p.previous.lastBaselinePt,6,48))return false;
  for(const r of [p.previous,p.next]){const old=rows.get(r.id);if(old&&digest(old)!==digest(r))return false;rows.set(r.id,r);}
  used.add(p.next.id);return true;
 });
}
export function applicableNativePdfAdjacent(draft:{children:readonly ResumeNode[];design:Partial<ResumeDesign>;photo?:string|null}):NativePdfAdjacentWitness|undefined{
 const {design,children,photo}=draft,token=design.nativePdfAdjacent,plan=applicableEditableFlowPlan(draft);
 if(!validateNativePdfAdjacent(token)||!plan||design.layout||photo||design.nativeAuthoredRegions||design.nativeDisplayBaselines||nativeDisplayDocumentSha256(design,children)!==token.documentSha256)return;
 const excluded=new Set<string>();if(validateNativeMixedBaselines(design.nativeMixedBaselines))for(const row of design.nativeMixedBaselines.rows)for(const id of [row.previousId,row.blockId,row.nextId])excluded.add(id);
 const lexical=applicableNativeAdvanceWitnesses(draft),exactRows=new Set(lexical?.basis===undefined?lexical?.rows.map(r=>r.blockId):[]);
 const regions=resolveEditableFlowPlan(children,plan);if(!regions)return;
 // Adjacent source witnesses only describe visible physical rows. A
 // hidden ancestor suppresses its entire subtree, even if a descendant's
 // own hidden flag is absent; do not retain its IDs in public projections.
 const physical=(ns:readonly ResumeNode[]):ResumeNode[]=>ns.flatMap(n=>n.hidden?[]:n.type==="list"&&!n.text.trim()?physical(n.children??[]):[n,...physical(n.children??[])]);
 const lists=new Set<string>();const walk=(ns:readonly ResumeNode[],depth=0,parent?:ResumeNode)=>ns.forEach(n=>{if(n.hidden)return;if(n.type==="bullet"&&depth===1&&parent?.type==="list"&&(parent.listStyle?.marker===undefined||parent.listStyle.marker==="bullet")&&(n.listStyle?.marker===undefined||n.listStyle.marker==="bullet"))lists.add(n.id);walk(n.children??[],depth+(n.type==="list"?1:0),n);});walk(children);
 for(const p of token.pairs){const seg=regions[p.segment];if(!seg||seg.mode!=="single"||!seg.newPage)return;const ns=physical(seg.main),index=ns.findIndex(n=>n.id===p.previous.id),a=ns[index],b=ns[index+1];
  if(!a||!b||b.id!==p.next.id||!finite(b.typography?.spaceBefore,.01,24))return;
  for(const [n,r] of [[a,p.previous],[b,p.next]] as const){const t=n.typography;
   if(excluded.has(n.id)||n.hidden||n.inlineAfter||n.style||n.pageBreakBefore&&n!==ns[0]||!n.text.trim()||!["paragraph","section","role","bullet"].includes(n.type)||n.type==="bullet"&&!lists.has(n.id)||firstDisplayNodeSha256(n)!==r.sha256||!t?.font||!finite(t.size,6,24)||!(t.weight===400||t.weight===700)||t.tabWidth!==undefined||t.underline||t.strike||(t.letterSpacing??0)!==0||
     richTextForNode(n).some(x=>x.underline||x.strike||x.spacePt!==undefined&&!exactRows.has(n.id)||x.sizePt!==undefined&&x.sizePt!==t.size||x.bold&&t.weight!==700||x.italic&&!t.italic)||
     (n.type==="section"||n.type==="role"||!!n.trailingDetail)&&r.sourceLines!==1||
     r.rightCellBasis!==undefined&&!n.dates&&!n.trailingDetail||
     n.trailingDetail&&(n.type!=="paragraph"||n.children?.length||n.dates||n.trailingDetail.href||n.trailingDetail.typography?.font!==t.font||n.trailingDetail.typography?.size!==t.size||n.trailingDetail.typography?.weight!==400||!n.trailingDetail.typography?.italic))return;
  }
 }
 return token;
}

/** Exact independently measured PDF lexical positions for a complete single
 * editable marked row. Native Word may translate only the existing literal
 * blanks, never relocate or restyle a link/underline or force a wrap. */
export type NativeStyledBlankWord={start:number;end:number;sourceWidthPt:number;sourceLeftPt:number};
export type NativeStyledBlankRow={kind?:"linked-bullet";blockId:string;blockSha256:string;font:string;sizePt:number;assetSha256:string;version:string;words:NativeStyledBlankWord[]};
export type NativeStyledBlankWitness={basis:"verified-pdf-styled-blanks";documentSha256:string;rows:NativeStyledBlankRow[]};
export function validateNativeStyledBlanks(x:unknown):x is NativeStyledBlankWitness{
 if(!object(x)||!exactKeys(x,["basis","documentSha256","rows"])||x.basis!=="verified-pdf-styled-blanks"||!sha(x.documentSha256)||!Array.isArray(x.rows)||!x.rows.length||x.rows.length>8)return false;
 const ids=new Set<string>();return x.rows.every(r=>{
 if(!object(r)||!exactKeys(r,["blockId","blockSha256","font","sizePt","assetSha256","version","words",...(Object.hasOwn(r,"kind")?["kind"]:[])])||Object.hasOwn(r,"kind")&&r.kind!=="linked-bullet"||!safeId(r.blockId)||ids.has(r.blockId)||!sha(r.blockSha256)||!sha(r.assetSha256)||typeof r.font!=="string"||!finite(r.sizePt,6,18)||typeof r.version!=="string"||!/^[1-9]\d{0,2}\.\d{1,6}$/u.test(r.version)||!Array.isArray(r.words)||r.words.length<3||r.words.length>80)return false;
 ids.add(r.blockId);let prev:NativeStyledBlankWord|undefined;
 return r.words.every(w=>{if(!object(w)||!exactKeys(w,["start","end","sourceWidthPt","sourceLeftPt"])||!Number.isInteger(w.start)||!Number.isInteger(w.end)||!finite(w.start,0,2000)||!finite(w.end,w.start+1,2000)||!finite(w.sourceWidthPt,.1,500)||!finite(w.sourceLeftPt,0,900)||prev&&(w.start!==prev.end+1||!finite(w.sourceLeftPt-prev.sourceLeftPt-prev.sourceWidthPt,1,16))||!prev&&w.start!==0)return false;prev=w as NativeStyledBlankWord;return true;});
 });
}
/** Native-only lexical view of a source-verified linked standard bullet.
 * Split on existing literal whitespace, preserving each visible word's
 * exact run marks and every source link membership. Never modify the tree. */
export function nativeStyledBulletRuns(block:ResumeNode,row:NativeStyledBlankRow):RichTextRun[]|undefined{
 if(row.kind!=="linked-bullet"||block.type!=="bullet")return;
 const raw=richTextForNode(block),marks=raw.flatMap(r=>Array.from(r.text,c=>({...r,text:c})));
 if(raw.map(r=>r.text).join("")!==block.text||marks.length!==block.text.length||!raw.some(x=>x.href)||
 raw.some(x=>x.bold||x.italic||x.underline||x.strike||x.sizePt!==undefined||x.spacePt!==undefined||x.href&&safeHref(x.href)!==x.href))return;
 const out:RichTextRun[]=[];
 for(const [i,w] of row.words.entries()){
  const word=block.text.slice(w.start,w.end),first=marks[w.start];
  if(!first||!/^[!-~]{1,80}$/u.test(word)||marks.slice(w.start,w.end).some(m=>m.href!==first.href||m.color!==first.color))return;
  out.push({...first,text:word});
  const next=row.words[i+1];if(next){const blank=marks[w.end],gap=next.sourceLeftPt-w.sourceLeftPt-w.sourceWidthPt;
   if(!blank||blank.text!==" "||!finite(gap,row.sizePt*.15,row.sizePt*.65))return;
   const {color:_,...rest}=blank;out.push({...rest,spacePt:gap});}
 }
 if(out.map(r=>r.text).join("")!==block.text)return;
 return out;
}
export function applicableNativeStyledBlanks(draft:{children:readonly ResumeNode[];design:Partial<ResumeDesign>;photo?:string|null}):NativeStyledBlankWitness|undefined{
 const {children,design,photo}=draft,token=design.nativeStyledBlanks,plan=applicableEditableFlowPlan(draft);
 if(!validateNativeStyledBlanks(token)||!plan||design.layout||photo||nativeDisplayDocumentSha256(design,children)!==token.documentSha256)return;
 const resolved=resolveEditableFlowPlan(children,plan);if(!resolved)return;
 const flat=(ns:readonly ResumeNode[]):ResumeNode[]=>ns.flatMap(n=>n.hidden?[]:[n,...flat(n.children??[])]);
 const excluded=new Set<string>();for(const n of [...(design.nativeAdvanceWitnesses?.rows??[]),...(design.nativeAdvanceWitnesses?.titleRows??[])])excluded.add(n.blockId);for(const n of design.nativeAdvanceWitnesses?.texGlue?.rows??[])excluded.add(n.blockId);for(const n of [...(design.nativeAdvanceWitnesses?.texMarkedGlue?.rows??[]),...(design.nativeAdvanceWitnesses?.texLinkedBullets??[])])excluded.add(n.blockId);for(const n of design.nativeMixedBaselines?.rows??[])for(const id of [n.previousId,n.blockId,n.nextId])excluded.add(id);
 for(const r of token.rows){const hits=resolved.filter(s=>s.mode==="single"&&s.newPage&&flat(s.main).some(n=>n.id===r.blockId));if(hits.length!==1)return;
  const block=flat(hits[0].reading).find(n=>n.id===r.blockId),t=block?.typography,runs=block&&(r.kind==="linked-bullet"?nativeStyledBulletRuns(block,r):richTextForNode(block));
  let eligibleBullet=false;
  if(block&&r.kind==="linked-bullet"){
   const visit=(ns:readonly ResumeNode[],depth=0)=>{for(const n of ns){if(n.hidden)continue;const l={...n.listStyle,...block.listStyle};
    if(n.type==="list"&&depth===0&&n.children?.some(c=>c===block)&&n.children.every(c=>c.type==="bullet"&&!c.children?.length)&&l.marker==="bullet"&&finite(l.indent,.3,8)&&finite(l.markerInset,0,30)&&l.indent*r.sizePt>l.markerInset)eligibleBullet=true;
    visit(n.children??[],depth+(n.type==="list"?1:0));}};visit(children);
  }
  if(!block||!t||!runs||firstDisplayNodeSha256(block)!==r.blockSha256||excluded.has(block.id)||block.hidden||(r.kind==="linked-bullet"?!eligibleBullet:block.type!=="paragraph")||block.children?.length||block.pageBreakBefore||block.inlineAfter||block.dates||block.trailingDetail||block.dividerAfter||block.style||block.listStyle&&!eligibleBullet||t.font!==r.font||t.size!==r.sizePt||t.weight!==400||t.italic||t.strike||t.underline||(t.letterSpacing??0)!==0||t.tabWidth!==undefined||t.align&&t.align!=="left"||design.typography?.underlineLinks!==false||runs.length!==r.words.length*2-1||runs.map(x=>x.text).join("")!==block.text||r.words.at(-1)?.end!==block.text.length)return;
  for(const [i,w] of r.words.entries()){const word=runs[i*2],blank=runs[i*2+1];if(word.text!==block.text.slice(w.start,w.end)||!/^[!-~]{1,80}$/u.test(word.text)||word.bold||word.italic||word.strike||word.sizePt!==undefined||word.spacePt!==undefined||word.href&&safeHref(word.href)!==word.href)return;
   if(blank&&(blank.text!==" "||!finite(blank.spacePt,1,16)||blank.bold||blank.italic||blank.strike||blank.underline||blank.color||blank.sizePt!==undefined||blank.href&&safeHref(blank.href)!==blank.href||Math.abs(r.words[i+1].sourceLeftPt-w.sourceLeftPt-w.sourceWidthPt-blank.spacePt!)>.035))return;
  }
 }
 return token;
}
