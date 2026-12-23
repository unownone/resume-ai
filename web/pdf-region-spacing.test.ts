import test from "node:test";
import assert from "node:assert/strict";
import {stageImport} from "../server/import-evidence.ts";
import type {PdfFontEvidence} from "./pdf-font-review.ts";
import {proposePdfEditableFlow} from "./pdf-region-review.ts";
import {applyRegionSpacing,proposeRegionGaps,proposeRegionPitches,proposeRegionTopInsets,applyRegionTopInsets} from "./pdf-region-spacing.ts";
import type {RegionParagraphMetric} from "./Preview.tsx";
function fixture(){
 const raw=[["h",38,40,330,55],["l1",40,100,140,110],["l2",40,112,130,122],["l3",40,124,145,134],["r1",170,100,550,110],["r2",170,140,500,150],["r3",170,180,530,190],["p",40,40,550,50],["q",40,70,400,80]];
 const source:PdfFontEvidence={
  evidence:{format:"pdf",rows:raw.map(([sourceId],i)=>({sourceId:String(sourceId),page:i<7?1:2,kind:"paragraph",runs:[{text:String(sourceId)}]}))},
  pages:[1,2].map(page=>({page,widthPt:595,heightPt:842,rotation:0,rows:raw.slice(page===1?0:7,page===1?7:undefined).map(([sourceId,...box])=>({sourceId:String(sourceId),bbox:box.map(Number) as [number,number,number,number],measuredSizePt:10}))})),
  warnings:[],observedFaceNames:Object.fromEntries(raw.map(([id])=>[id,"Inter-Regular"]))};
 const stage=stageImport(source.evidence),plan=proposePdfEditableFlow(source,source.evidence,stage.provenance,stage.children);
 assert(plan);
 const children=stage.children.map(n=>({...n,typography:{font:"Inter",size:10,weight:400 as const,italic:false}}));
 const metrics:RegionParagraphMetric[]=stage.provenance.map((p,i)=>{
  const region=i===0?"lead":i<4?"left":i<7?"right":"main",k=region==="lead"?0:region==="left"?i-1:region==="right"?i-4:i-7;
  return {id:p.blockId,segment:i<7?0:1,region,top:40+k*20,baseline:50+k*20,height:13,marginBefore:k?7:0,lines:1,lineHeight:13,size:10,left:region==="right"?170:40};
 });
 return {input:{source,review:source.evidence,provenance:stage.provenance,proofChildren:stage.children,children,plan,dates:[],joins:[]},metrics};
}
test("repeated source region pitch and remeasured positive gaps, no across-column joins",()=>{
 const {input,metrics}=fixture(),pitch=proposeRegionPitches(input,metrics);
 assert.equal(pitch.length,3);assert(pitch.every(p=>p.lineHeight===1.2));
 const styled=applyRegionSpacing(input.children,pitch,[]);
 const measured=metrics.map(m=>m.region==="left"?{...m,top:40+(m.top-40)/20*19,baseline:50+(m.baseline-50)/20*19,height:12,lineHeight:12}:m);
 const gaps=proposeRegionGaps({...input,children:styled},measured);
 assert.equal(gaps.filter(g=>pitch.some(p=>p.blockId===g.blockId)).length,2);
 assert(gaps.filter(g=>pitch.some(p=>p.blockId===g.blockId)).every(g=>g.spaceBefore===0));
 assert(gaps.every(g=>g.spaceBefore>=0));
});
test("stale plan, changed text, mismatched layout metrics, missing rows cannot manufacture pitch",()=>{
 const {input,metrics}=fixture();
 const wrong=structuredClone(input);wrong.children[1].text="changed";
 assert.deepEqual(proposeRegionPitches(wrong,metrics),[]);
 const changed=structuredClone(input);const seg=changed.plan[0];assert(seg.mode==="columns");seg.gutterPt+=1;
 assert.deepEqual(proposeRegionPitches(changed,metrics),[]);
 const wrapped=metrics.map((m,i)=>i===2?{...m,lines:2}:m);
 assert.deepEqual(proposeRegionPitches(input,wrapped),[]);
 const moved=metrics.map((m,i)=>i===2?{...m,region:"right" as const}:m);
 assert.deepEqual(proposeRegionPitches(input,moved),[]);
});

test("page top only from exact first baseline on each selected paper page",()=>{
 const {input,metrics}=fixture();
 input.source.pages.forEach(p=>{p.widthPt=595.276;p.heightPt=841.89});
 const staged=stageImport(input.review),plan=proposePdfEditableFlow(input.source,input.review,staged.provenance,staged.children);assert(plan);input.plan=plan;
 const changed=metrics.map(m=>({...m,baseline:m.baseline+3}));
 const top=proposeRegionTopInsets(input,changed,{paper:"A4",margin:16,flowPlan:plan});
 assert(top.length>=1);assert(top.every(p=>p.topInsetMm>=0&&p.topInsetMm<=60));
 assert(applyRegionTopInsets(plan,top).some(p=>p.topInsetMm!==undefined));
 assert.deepEqual(proposeRegionTopInsets(input,changed,{paper:"Letter",flowPlan:plan}),[]);
 const stale=structuredClone(input);stale.children[0].text="different";
 assert.deepEqual(proposeRegionTopInsets(stale,changed,{paper:"A4",flowPlan:plan}),[]);
});
