import {applicableThirdLeadBaseline,eligibleThirdLeadPair,firstDisplayGeometrySha256,firstDisplayNodeSha256,type EditableFlowPlan,type ThirdLeadBaseline} from "../packages/domain/flow-layout.ts";
import type {ResumeDesign,ResumeNode} from "../packages/domain/types.ts";
import type {RegionParagraphMetric} from "./Preview.tsx";
const near=(a:number,b:number,t=.05)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=t;
/** Native renderers may have different glyph-depth/linebox metrics even with
 * the same loaded exact face. Retain only source baselines already proven
 * independently by the importer and by the actual, unchanged browser rows.
 * No native gap, font size or extra display geometry is guessed here. */
export function proveMeasuredThirdLeadBaseline(design:Partial<ResumeDesign>,segment:Extract<EditableFlowPlan[number],{mode:"columns"}>,index:number,previous:ResumeNode,next:ResumeNode,sourcePreviousBaselinePt:number,sourceNextBaselinePt:number,metrics:readonly RegionParagraphMetric[]):ThirdLeadBaseline|undefined{
 if(segment.thirdLeadBaseline||!eligibleThirdLeadPair(previous,next)||previous.id!==segment.lead[1]||next.id!==segment.lead[2]||!Number.isFinite(sourcePreviousBaselinePt)||!Number.isFinite(sourceNextBaselinePt))return;
 const lead=metrics.filter(m=>m.segment===index&&m.region==="lead"),a=lead[1],b=lead[2];
 const gap=next.typography!.spaceBefore!;
 if(!a||!b||a.id!==previous.id||b.id!==next.id||gap<.05||
    metrics.filter(m=>m.id===a.id).length!==1||metrics.filter(m=>m.id===b.id).length!==1||
    ![a,b].every(m=>m.lines===1&&m.lineCount===1&&m.lastBaseline!==undefined&&near(m.lastBaseline,m.baseline)&&m.texRegionLeadInk&&Number.isFinite(m.texRegionLeadInk.ascentPt)&&Number.isFinite(m.texRegionLeadInk.descentPt)))return;
 const fontMatches=(m:RegionParagraphMetric,node:ResumeNode)=>{const ink=m.texRegionLeadInk!;
  return ink.face.font===node.typography!.font&&ink.face.weight===node.typography!.weight&&ink.face.italic===!!node.typography!.italic&&ink.text===node.text&&near(ink.sizePt,node.typography!.size!,.02);};
 if(!fontMatches(a,previous)||!fontMatches(b,next)||!near(a.left,b.left,.75)||!near(b.marginBefore,gap)||!near(b.top-a.top,a.height+b.marginBefore)||
     !near(a.baseline,sourcePreviousBaselinePt,.25)||!near(b.baseline,sourceNextBaselinePt,.25))return;
 const actualPitch=b.baseline-a.baseline,sourcePitch=sourceNextBaselinePt-sourcePreviousBaselinePt,inkGap=a.texRegionLeadInk!.descentPt+b.texRegionLeadInk!.ascentPt!;
 if(!near(actualPitch,sourcePitch,.25)||actualPitch<inkGap+.25||sourcePitch<inkGap+.25)return;
 const token:ThirdLeadBaseline={previousId:previous.id,nextId:next.id,previousSha256:firstDisplayNodeSha256(previous),nextSha256:firstDisplayNodeSha256(next),geometrySha256:firstDisplayGeometrySha256(design,segment),sourcePreviousBaselinePt,sourceNextBaselinePt,ordinaryGapPt:gap};
 return applicableThirdLeadBaseline(design,{...segment,thirdLeadBaseline:token},previous,next);
}
export function applyThirdLeadBaselines(plan:EditableFlowPlan,proposals:readonly {segment:number;token:ThirdLeadBaseline}[]):EditableFlowPlan{
 return plan.map((p,i)=>{const matches=proposals.filter(q=>q.segment===i);return p.mode==="columns"&&matches.length===1?{...p,thirdLeadBaseline:matches[0].token}:p;});
}
