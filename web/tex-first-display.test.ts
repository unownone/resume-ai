import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {prepareTexImport} from "./tex-import-evidence.ts";
import {stageImport} from "../server/import-evidence.ts";
import {proposeTexTypography,applyTexTypography,type TexTypographySource} from "./tex-typography-review.ts";
import {proposeTexEditableFlow} from "./tex-flow-review.ts";
import {proposeTexFirstDisplayBox,applyTexMeasuredGeometry,type TexMeasuredInput} from "./tex-measured-spacing.ts";
import {eligibleFirstDisplayPair,applicableFirstDisplayBox,type EditableFlowPlan} from "../packages/domain/flow-layout.ts";
import type {RegionParagraphMetric} from "./Preview.tsx";
async function sample(){
 const bytes=new Uint8Array(readFileSync(new URL("../test/fixtures/fictional-transfer-corpus/fictional-finops-10y/resume.tex",import.meta.url)));
 const project=await prepareTexImport({name:"resume.tex",size:bytes.length,arrayBuffer:async()=>bytes.buffer});
 assert(project.evidence&&project.sourceTypography&&project.sourceFlow);
 const review=project.evidence,stage=stageImport(review),source:TexTypographySource={...project,evidence:review,sourceTypography:project.sourceTypography};
 const design={paper:"A4" as const,marginTop:14,marginBottom:16,marginLeft:15,marginRight:15};
 const plan=proposeTexEditableFlow(source,review,stage.provenance,stage.children,design);assert(plan&&plan[0].mode==="columns");
 const [first,next]=plan[0].lead,typography=proposeTexTypography(source,review,stage.provenance,stage.children,"A4"),typed=applyTexTypography(stage.children,typography);
 const children=applyTexMeasuredGeometry(typed,[{blockId:first,lineHeight:1},{blockId:next,lineHeight:1}],[{blockId:next,spaceBefore:0,candidatePitch:18,sourcePitch:13.9477}],[]);
 const a=children[0],b=children[1];assert(a.id===first&&b.id===next);
 const physical:EditableFlowPlan=plan.map((s,k)=>k===0?{...s,topInsetMm:12.944}:s);
 const firstY=14*72/25.4+18,firstTop=firstY-21.05;
 const metrics:RegionParagraphMetric[]=[
  {id:first,top:firstTop,height:a.typography!.size!,marginBefore:0,baseline:firstY,lastBaseline:firstY,segment:0,region:"lead",lines:1,lineCount:1,singleLine:true,lineHeight:a.typography!.size!,lineHeightPt:a.typography!.size!,size:a.typography!.size!,sizePt:a.typography!.size!,inkAscentPt:18,inkDescentPt:.5,inkFace:{font:"Raleway",weight:700,italic:false},left:42.52},
  {id:next,top:firstTop+a.typography!.size!,height:b.typography!.size!,marginBefore:0,baseline:firstY+16.07,lastBaseline:firstY+16.07,segment:0,region:"lead",lines:1,lineCount:1,singleLine:true,lineHeight:b.typography!.size!,lineHeightPt:b.typography!.size!,size:b.typography!.size!,sizePt:b.typography!.size!,inkAscentPt:10,inkDescentPt:2,inkFace:{font:"Noto Sans",weight:400,italic:false},left:42.52},
 ];
 const input:TexMeasuredInput={source,review,refs:stage.provenance,proofChildren:stage.children,children,typography,design:{...design,flowPlan:plan}};
 return {input,physical,metrics,a,b,firstY};
}
test("authored first display derives exact relative source pitch from literal standard kernel",async()=>{
 const {input,physical,metrics,a,b,firstY}=await sample();
 assert(eligibleFirstDisplayPair(a,b),"uniform redundant strong mark is not mixed face");
 const proposal=proposeTexFirstDisplayBox(input,metrics,physical);assert(proposal);
 assert(Math.abs(proposal.box.heightPt-20.5424)<.02);
 assert(Math.abs(proposal.box.sourceFirstBaselinePt-firstY)<.001);
 assert(Math.abs(proposal.box.sourceNextBaselinePt-firstY-13.9477)<.001);
 const segment=proposal.plan[0];assert(segment.mode==="columns");
 assert.deepEqual(applicableFirstDisplayBox(input.design,segment,a,b),proposal.box);
});
test("stale source/top, mixed rich marks and incomplete glyph evidence are rejected",async()=>{
 const {input,physical,metrics,a,b}=await sample();
 const sub={...a,richText:[{text:a.text.slice(0,3),bold:true},{text:a.text.slice(3)}]};
 assert(!eligibleFirstDisplayPair(sub,b));
 assert(!eligibleFirstDisplayPair({...a,typography:{...a.typography!,weight:600}},b));
 assert(!eligibleFirstDisplayPair({...a,richText:[{text:a.text,bold:true,href:"https://example.test/"}]},b));
 for(const changed of [metrics.map((m,i)=>i===0?{...m,inkFace:undefined}:m),metrics.map((m,i)=>i===1?{...m,lines:2}:m),metrics.map((m,i)=>i===0?{...m,baseline:m.baseline+1}:m)]){
  assert.equal(proposeTexFirstDisplayBox(input,changed,physical),undefined);
 }
 const stale=structuredClone(input);stale.typography.pitches[0].distancePt+=1;
 assert.equal(proposeTexFirstDisplayBox(stale,metrics,physical),undefined);
});

import {proposeTexThirdLeadBaseline} from "./tex-measured-spacing.ts";
test("literal authored third lead pitch binds the verified first-display source anchor and linked one-face contact",async()=>{
 const {input,physical,metrics,firstY}=await sample(),proposal=proposeTexFirstDisplayBox(input,metrics,physical);assert(proposal);
 const seg=proposal.plan[0];assert(seg.mode==="columns");
 const contact=input.children.find(n=>n.id===seg.lead[2])!,previous=input.children[1];assert(contact.richText?.some(r=>r.href));
 const children=input.children.map(n=>n===contact?{...n,typography:{...n.typography!,spaceBefore:1.11}}:n),c=children.find(n=>n.id===contact.id)!;
 const pitch=input.typography.pitches.find(p=>p.blockId===contact.id&&p.previousBlockId===previous.id);assert(pitch);
 const previousBaseline=proposal.box.sourceNextBaselinePt,nextBaseline=previousBaseline+pitch.distancePt;
 const a={...metrics[0],baseline:firstY,lastBaseline:firstY,height:proposal.box.heightPt,lineHeight:proposal.box.heightPt};
 const b={...metrics[1],top:previousBaseline-12,baseline:previousBaseline,lastBaseline:previousBaseline,texRegionLeadInk:{text:previous.text,sizePt:previous.typography!.size!,ascentPt:10,descentPt:2,face:{font:previous.typography!.font!,weight:previous.typography!.weight!,italic:false}}};
 const m:RegionParagraphMetric={id:c.id,segment:0,region:"lead",lines:1,lineCount:1,top:b.top+b.height+1.11,height:13.5,marginBefore:1.11,baseline:nextBaseline,lastBaseline:nextBaseline,lineHeight:13.5,size:c.typography!.size!,left:b.left,texRegionLeadInk:{text:c.text,sizePt:c.typography!.size!,ascentPt:8,descentPt:2,face:{font:c.typography!.font!,weight:c.typography!.weight!,italic:false}}};
 const result=proposeTexThirdLeadBaseline({...input,children},[a,b,m],proposal.plan);assert(result);
 assert.equal(result.sourcePreviousBaselinePt,previousBaseline);assert.equal(result.sourceNextBaselinePt,nextBaseline);assert.equal(result.ordinaryGapPt,1.11);
 assert.equal(proposeTexThirdLeadBaseline({...input,children},[a,b,{...m,baseline:m.baseline+.5}],proposal.plan),undefined);
 const stale=structuredClone(input);stale.typography.pitches.find(p=>p.blockId===contact.id)!.distancePt+=1;assert.equal(proposeTexThirdLeadBaseline({...stale,children},[a,b,m],proposal.plan),undefined);
});
