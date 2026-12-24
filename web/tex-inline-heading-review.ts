import {matchesReviewedTexSourceFace} from './historical-font-review.ts';
import type {ResumeDesign,ResumeNode} from '../packages/domain/types.ts';
import {resolveEditableFlowPlan} from '../packages/domain/flow-layout.ts';
import {inlineHeadingPair} from '../packages/domain/inline-heading.ts';
import type {ImportEvidence} from '../server/import-evidence.ts';
import {proposeTexEditableFlow} from './tex-flow-review.ts';
import type {TexTypographySource} from './tex-typography-review.ts';
import type {TexSourceRowTypography} from '../packages/latex/static-typography.ts';

type Ref={sourceId:string;blockId:string;page?:number};
export type TexInlineHeadingProposal={sourceId:string;blockId:string;previousSourceId:string;previousBlockId:string;originalHeading:ResumeNode;originalPrevious:ResumeNode;planKey:string};
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const designKey=({paper,layout,margin,marginTop,marginRight,marginBottom,marginLeft,flowPlan}:Partial<ResumeDesign>)=>JSON.stringify({paper,layout,margin,marginTop,marginRight,marginBottom,marginLeft,flowPlan});
const shape=(nodes:readonly ResumeNode[]):unknown=>nodes.map(n=>({id:n.id,type:n.type,kind:n.kind,text:n.text,richText:n.richText,dates:n.dates,detail:n.trailingDetail,inlineAfter:n.inlineAfter,hidden:!!n.hidden,children:shape(n.children??[])}));
const visible=(nodes:readonly ResumeNode[]):ResumeNode[]=>nodes.flatMap(n=>n.hidden?[]:[...(n.text.trim()?[n]:[]),...visible(n.children??[])]);
function regions(nodes:readonly ResumeNode[],design:Partial<ResumeDesign>):ResumeNode[][]|undefined{
 if(design.layout||!design.flowPlan)return;
 const resolved=resolveEditableFlowPlan(nodes,design.flowPlan);if(!resolved)return;
 return resolved.flatMap(s=>s.mode==='single'?[visible(s.main)]:[visible(s.lead),visible(s.left),visible(s.right)]);
}
function pairInRegion(grouped:ResumeNode[][],previous:string,heading:string){
 const pairs=grouped.flatMap(region=>region.flatMap((node,i)=>node.id===heading&&i>0&&region[i-1].id===previous?[{previous:region[i-1],heading:node}]:[]));
 return pairs.length===1?pairs[0]:undefined;
}

/** Independent source semantics only, after exact accepted authored flow and
 * verified source typography. Region ordering, source row identity, content
 * and provenance must still equal the unedited staged evidence. */
export function proposeTexInlineHeadings(source:TexTypographySource,review:ImportEvidence,refs:readonly Ref[],proofChildren:readonly ResumeNode[],styledChildren:readonly ResumeNode[],design:Partial<ResumeDesign>,approvedHistoricalAlias?:string):TexInlineHeadingProposal[]{
 if(review.format!=='latex'||!same(source.evidence,review)||!same(shape(proofChildren),shape(styledChildren)))return [];
 const plan=proposeTexEditableFlow(source,review,refs,proofChildren,design);if(!plan||!same(plan,design.flowPlan))return [];
 const grouped=regions(styledChildren,design);if(!grouped)return [];
 return review.rows.flatMap((row,i)=>{
  const previous=review.rows[i-1],proof=source.sourceTypography[row.sourceId],prior=previous&&source.sourceTypography[previous.sourceId];
  if(!previous||proof?.inlineAfterSourceId!==previous.sourceId||row.kind!=='heading'&&row.kind!=='experience-heading'||previous.kind!=='paragraph'||row.date||row.detail||previous.date||previous.detail||!proof.divider||!prior)return [];
  const h=refs.filter(r=>r.sourceId===row.sourceId),p=refs.filter(r=>r.sourceId===previous.sourceId);
  if(h.length!==1||p.length!==1)return [];
  const pair=pairInRegion(grouped,p[0].blockId,h[0].blockId);if(!pair)return [];
  const {heading,previous:prev}=pair;
  const verified=(n:ResumeNode,s:TexSourceRowTypography)=>{const t=n.typography;return !!t&&!!s.font&&!!s.size&&!!s.weight&&!!s.color&&
    matchesReviewedTexSourceFace(s.font,t.font,s.weight,!!s.italic,approvedHistoricalAlias)&&t.size===s.size&&t.weight===s.weight&&t.color===s.color&&!!t.italic===!!s.italic;};
  if(!verified(heading,proof)||!verified(prev,prior)||!/^#[0-9a-f]{6}$/iu.test(proof.divider.color)||!Number.isFinite(proof.divider.widthPt)||proof.divider.widthPt<.25||proof.divider.widthPt>3||!Number.isFinite(proof.divider.baselineDistancePt)||proof.divider.baselineDistancePt<0||proof.divider.baselineDistancePt>24||heading.inlineAfter||
    !inlineHeadingPair(prev,{...heading,inlineAfter:prev.id,typography:{...heading.typography,spaceBefore:0}}))return [];
  return [{sourceId:row.sourceId,blockId:heading.id,previousSourceId:previous.sourceId,previousBlockId:prev.id,originalHeading:structuredClone(heading),originalPrevious:structuredClone(prev),planKey:designKey(design)}];
 });
}

/** Apply only to the same visible consecutive pair in the same currently
 * resolved region. Never carry the relation across an edit, omission, move,
 * stale plan, or separate section heading. */
export function applyTexInlineHeadings(nodes:readonly ResumeNode[],proposals:readonly TexInlineHeadingProposal[],design:Partial<ResumeDesign>):ResumeNode[]{
 const grouped=regions(nodes,design);if(!grouped)return [...nodes];
 const accepted=new Map<string,string>();
 for(const p of proposals){
  if(p.planKey!==designKey(design)||proposals.filter(x=>x.blockId===p.blockId||x.previousBlockId===p.previousBlockId).length!==1)continue;
  const pair=pairInRegion(grouped,p.previousBlockId,p.blockId);
  if(!pair||!same(pair.heading,p.originalHeading)||!same(pair.previous,p.originalPrevious)||!inlineHeadingPair(pair.previous,{...pair.heading,inlineAfter:pair.previous.id,typography:{...pair.heading.typography,spaceBefore:0}}))continue;
  accepted.set(p.blockId,p.previousBlockId);
 }
 const walk=(rows:readonly ResumeNode[]):ResumeNode[]=>rows.map(n=>({...n,...(accepted.has(n.id)?{inlineAfter:accepted.get(n.id)!,typography:{...n.typography,spaceBefore:0}}:{}),...(n.children?{children:walk(n.children)}:{})}));
 return walk(nodes);
}
