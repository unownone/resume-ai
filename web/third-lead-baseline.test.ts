import test from "node:test";
import assert from "node:assert/strict";
import {proveMeasuredThirdLeadBaseline,applyThirdLeadBaselines} from "./third-lead-baseline.ts";
import {applicableEditableFlowPlan,applicableFirstDisplayBox,applicableThirdLeadBaseline,applicableNativeAdvanceWitnesses,nativeDisplayDocumentSha256,firstDisplayGeometrySha256,firstDisplayNodeSha256,validateThirdLeadBaseline,type EditableFlowPlan,type FirstDisplayBox} from "../packages/domain/flow-layout.ts";
import {selectResumeExport} from "../packages/domain/export-selection.ts";
import {createDraft} from "../packages/domain/index.ts";
import {assertResumeEdit} from "../packages/domain/resume-lock.ts";
import type {ResumeNode} from "../packages/domain/types.ts";
import type {RegionParagraphMetric} from "./Preview.tsx";
function fixture(){
 const first:ResumeNode={id:"h",type:"header",text:"Fictional Name",typography:{font:"Raleway",size:24.7871,weight:700,lineHeight:1,italic:false}};
 const previous:ResumeNode={id:"p",type:"paragraph",text:"Financial Lead",typography:{font:"Noto Sans",size:14.3462,weight:400,lineHeight:1,italic:false}};
 const next:ResumeNode={id:"n",type:"paragraph",text:"mail@example.test Portfolio City",typography:{font:"Noto Sans",size:9.9626,weight:400,italic:false,spaceBefore:1.11},richText:[{text:"mail@example.test",href:"mailto:mail@example.test"},{text:" "},{text:"Portfolio",href:"https://example.test/portfolio"},{text:" City"}]};
 const children:ResumeNode[]=[first,previous,next,{id:"l",type:"section",text:"Left"},{id:"r",type:"section",text:"Right"}];
 const base={mode:"columns" as const,lead:["h","p","n"],left:["l"],right:["r"],leftFraction:.3,gutterPt:24,readingOrder:"left-first" as const,newPage:false,topInsetMm:12.84};
 const design={paper:"A4" as const,margin:16,flowPlan:[base]};
 const box:FirstDisplayBox={firstId:first.id,nextId:previous.id,firstSha256:firstDisplayNodeSha256(first),nextSha256:firstDisplayNodeSha256(previous),geometrySha256:firstDisplayGeometrySha256(design,base),normalHeightPt:24.7852,heightPt:20.7033,baseTopInsetMm:12.84,compensatedTopInsetMm:13.6403,sourceFirstBaselinePt:57.408,sourceNextBaselinePt:71.356};
 const segment={...base,firstDisplayBox:box},full={...design,flowPlan:[segment]};
 const metric=(n:ResumeNode,y:number,top:number,height:number,gap:number,ascentPt:number,descentPt:number):RegionParagraphMetric=>({id:n.id,segment:0,region:"lead",lines:1,lineCount:1,height,top,baseline:y,lastBaseline:y,lineHeight:height,size:n.typography!.size!,left:42.52,marginBefore:gap,texRegionLeadInk:{text:n.text,sizePt:n.typography!.size!,ascentPt,descentPt,face:{font:n.typography!.font!,weight:n.typography!.weight!,italic:false}}});
 const metrics=[metric(first,57.410,38.66,20.707,0,18,0),metric(previous,71.367,59.367,14.34375,0,11.25,3.75),metric(next,85.320,59.367+14.34375+1.11,13.55,1.11,7.5,2.25)];
 return {children,first,previous,next,segment,full,box,metrics};
}
test("verified actual linked contact uses unchanged source pitch and independently preserves firstDisplay",()=>{
 const {children,first,previous,next,segment,full,box,metrics}=fixture();
 const token=proveMeasuredThirdLeadBaseline(full,segment,0,previous,next,71.356,85.303,metrics);assert(token);
 assert.equal(token.ordinaryGapPt,1.11);assert(validateThirdLeadBaseline(token));
 const plan=applyThirdLeadBaselines([segment],[{segment:0,token}]),s=plan[0];assert(s.mode==="columns");
 const design={...full,flowPlan:plan};
 assert.deepEqual(applicableFirstDisplayBox(design,s,first,previous),box);
 assert.deepEqual(applicableThirdLeadBaseline(design,s,previous,next),token);
 const edited=structuredClone(children);edited[2].richText![2].href="https://example.test/edited";
 const actual=applicableEditableFlowPlan({children:edited,design})?.[0];assert(actual?.mode==="columns");
 assert.deepEqual(actual.firstDisplayBox,box);assert.equal(actual.thirdLeadBaseline,undefined);
 const changed=structuredClone(children);changed[0].text="Edited title";
 const later=applicableEditableFlowPlan({children:changed,design})?.[0];assert(later?.mode==="columns");
 assert.equal(later.firstDisplayBox,undefined);assert.deepEqual(later.thirdLeadBaseline,token);
 const draft=createDraft({id:"draft",folderId:"folder",name:"Third pitch",children,design});
 const options={format:"docx" as const,includeContact:true,includeLinks:false,includeImages:true};
 const exportView=selectResumeExport(draft,options).draft.design.flowPlan?.[0];assert(exportView?.mode==="columns");assert.equal(exportView.thirdLeadBaseline,undefined);
 draft.lockMode="template";const altered=structuredClone(draft),s2=altered.design.flowPlan![0];assert(s2.mode==="columns");delete s2.thirdLeadBaseline;
 assert.throws(()=>assertResumeEdit(draft,altered),/Template locked/);
});
test("missing source/loaded aggregate ink, overlapping glyphs, wrap, changed gap and nonadjacent placement fail closed",()=>{
 const {previous,next,segment,full,metrics}=fixture();
 for(const rows of [metrics.map((m,i)=>i===2?{...m,texRegionLeadInk:undefined}:m),
  metrics.map((m,i)=>i===2?{...m,texRegionLeadInk:{...m.texRegionLeadInk!,ascentPt:undefined}}:m),
  metrics.map((m,i)=>i===2?{...m,texRegionLeadInk:{...m.texRegionLeadInk!,ascentPt:20}}:m),
  metrics.map((m,i)=>i===2?{...m,lines:2}:m),
  metrics.map((m,i)=>i===2?{...m,marginBefore:5}:m),
  metrics.map((m,i)=>i===2?{...m,region:"right" as const}:m),
 ])assert.equal(proveMeasuredThirdLeadBaseline(full,segment,0,previous,next,71.356,85.303,rows),undefined);
 assert.equal(proveMeasuredThirdLeadBaseline(full,segment,0,previous,next,70,85.303,metrics),undefined);
 assert.equal(proveMeasuredThirdLeadBaseline(full,segment,0,previous,{...next,typography:{...next.typography!,spaceBefore:0}},71.356,85.303,metrics),undefined);
});

test("independently reviewed native lexical witness coexists with display anchors only on disjoint rows without recursive geometry hash",()=>{
 const {children,first,previous,next,segment,full,box,metrics}=fixture();
 const token=proveMeasuredThirdLeadBaseline(full,segment,0,previous,next,71.356,85.303,metrics);assert(token);
 const plan=applyThirdLeadBaselines([segment],[{segment:0,token}]),s=plan[0];assert(s.mode==="columns");
 const n:ResumeNode={id:"r",type:"paragraph",text:"Clear words remain",richText:[{text:"Clear words remain"}],typography:{font:"Noto Sans",size:9.9626,weight:400,italic:false,align:"left"}};
 children[4]=n;const design={...full,flowPlan:plan};
 const witness={documentSha256:nativeDisplayDocumentSha256(design,children),rows:[{blockId:n.id,blockSha256:firstDisplayNodeSha256(n),font:n.typography!.font!,weight:400 as const,italic:false,sizePt:n.typography!.size!,assetSha256:"a".repeat(64),version:"2.004",tokens:[{start:0,end:6,sourceWidthPt:20,sourceAdvancePt:22.5}]}]};
 const both={...design,nativeAdvanceWitnesses:witness};
 assert.deepEqual(applicableFirstDisplayBox(both,s,first,previous),box);assert.deepEqual(applicableThirdLeadBaseline(both,s,previous,next),token);
 assert.deepEqual(applicableNativeAdvanceWitnesses({children,design:both}),witness);
 assert.deepEqual(applicableEditableFlowPlan({children,design:both}),plan);
 assert.equal(firstDisplayGeometrySha256(both,s),firstDisplayGeometrySha256(design,s));
 const changed={...both,marginLeft:18};assert.equal(applicableFirstDisplayBox(changed,s,first,previous),undefined);assert.equal(applicableThirdLeadBaseline(changed,s,previous,next),undefined);
 assert.equal(applicableNativeAdvanceWitnesses({children,design:changed}),undefined);
 const lead={...previous,richText:[{text:previous.text}]},leadNodes=children.map(c=>c.id===lead.id?lead:c);
 const leadBox={...box,nextSha256:firstDisplayNodeSha256(lead)},leadThird={...token,previousSha256:firstDisplayNodeSha256(lead)};
 const leadPlan=[{...segment,firstDisplayBox:leadBox,thirdLeadBaseline:leadThird}],leadDesign={...full,flowPlan:leadPlan};
 const overlap={documentSha256:nativeDisplayDocumentSha256(leadDesign,leadNodes),rows:[{...witness.rows[0],blockId:lead.id,blockSha256:firstDisplayNodeSha256(lead),font:lead.typography!.font!,sizePt:lead.typography!.size!,tokens:[{start:0,end:10,sourceWidthPt:30,sourceAdvancePt:32.5}]}]};
 assert.deepEqual(applicableFirstDisplayBox({...leadDesign,nativeAdvanceWitnesses:overlap},leadPlan[0],first,lead),leadBox);
 assert.equal(applicableNativeAdvanceWitnesses({children:leadNodes,design:{...leadDesign,nativeAdvanceWitnesses:overlap}}),undefined);
});
