import test from "node:test";
import assert from "node:assert/strict";
import {stageImport} from "../server/import-evidence.ts";
import type {PdfFontEvidence} from "./pdf-font-review.ts";
import {proposePdfEditableFlow} from "./pdf-region-review.ts";
import {applyRegionSpacing,proposeRegionGaps,proposeRegionPitches,proposeRegionLead,proposeRegionTopInsets,applyRegionTopInsets} from "./pdf-region-spacing.ts";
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

test("only terminal natural two-line wrapping may receive an independently corroborated first-baseline gap",async()=>{
 const {input}=fixture(),source=input.source;
 const page=source.pages[1];
 page.rows=[
  {sourceId:"p",bbox:[40,40,550,50],measuredSizePt:10},
  {sourceId:"q",bbox:[40,52,400,62],measuredSizePt:10},
  {sourceId:"r",bbox:[40,80,530,90],measuredSizePt:10},
  {sourceId:"s",bbox:[40,92,549,102],measuredSizePt:10},
 ];
 source.evidence.rows=source.evidence.rows.filter(r=>r.page!==2).concat([
  {sourceId:"p",page:2,kind:"paragraph",runs:[{text:"Long independent source line extending across the available text width"}]},
  {sourceId:"q",page:2,kind:"paragraph",runs:[{text:"with a verified continuation"}]},
  {sourceId:"r",page:2,kind:"paragraph",runs:[{text:"Independent preceding sentence."}]},
  {sourceId:"s",page:2,kind:"paragraph",runs:[{text:"Final source paragraph that naturally wraps in the candidate."}]},
 ]);
 source.observedFaceNames={...source.observedFaceNames,r:"Inter-Regular",s:"Inter-Regular"};
 const {proposePdfContinuations,attachPdfContinuation}=await import("./pdf-continuation-review.ts");
 const join=proposePdfContinuations(source,source.evidence).find(p=>p.firstSourceId==="p");assert(join);
 const review=attachPdfContinuation(source,source.evidence,join),stage=stageImport(review);
 const plan=proposePdfEditableFlow(source,review,stage.provenance,stage.children,{continuations:[join]});assert(plan);
 const children=stage.children.map(n=>({...n,typography:{font:"Inter",size:10,weight:400 as const,italic:false}}));
 const updated={source,review,provenance:stage.provenance,proofChildren:stage.children,children,plan,dates:[],joins:[join]};
 const metrics:RegionParagraphMetric[]=stage.provenance.filter(p=>p.page===2).map((p,i)=>({
  id:p.blockId,segment:1,region:"main",top:[20,60,80][i],height:[24,12,24][i],baseline:[30,70,90][i],marginBefore:[0,16,8][i],lineHeight:12,size:10,left:40,lines:i===1?1:2,
 }));
 const target=metrics[2].id;
 assert.equal(proposeRegionGaps(updated,metrics).find(g=>g.blockId===target)?.spaceBefore,0);
 assert(!proposeRegionGaps(updated,metrics.slice(1)).some(g=>g.blockId===target));
 const single=metrics.map((m,i)=>i===2?{...m,lines:1,height:12}:m);
 assert.equal(proposeRegionGaps(updated,single).find(g=>g.blockId===target)?.spaceBefore,0);
 assert(!proposeRegionGaps(updated,metrics.map((m,i)=>i===2?{...m,lines:3}:m)).some(g=>g.blockId===target));
});

test("verified mixed-size successor uses measured multiline predecessor's last baseline",async()=>{
 const {input}=fixture(),source=input.source,page=source.pages[0];
 const at=page.rows.findIndex(r=>r.sourceId==="r1");assert(at>=0);
 page.rows.splice(at,3,
  {sourceId:"r1",bbox:[170,100,550,110],measuredSizePt:10},
  {sourceId:"r1b",bbox:[170,112,550,122],measuredSizePt:10},
  {sourceId:"r1c",bbox:[170,124,500,134],measuredSizePt:10},
  {sourceId:"r2",bbox:[170,134,275,146]},
  {sourceId:"r3",bbox:[170,170,550,180],measuredSizePt:10},
  {sourceId:"r4",bbox:[170,182,420,192],measuredSizePt:10});
 const rowIndex=source.evidence.rows.findIndex(r=>r.sourceId==="r1");
 source.evidence.rows.splice(rowIndex,3,
  {sourceId:"r1",page:1,kind:"paragraph",runs:[{text:"First full-width source paragraph with verified uninterrupted introductory text"}]},
  {sourceId:"r1b",page:1,kind:"paragraph",runs:[{text:"continuing the same sentence with additional precise independent evidence"}]},
  {sourceId:"r1c",page:1,kind:"paragraph",runs:[{text:"ending in a naturally shorter source line."}]},
  {sourceId:"r2",page:1,kind:"paragraph",runs:[{text:"ordinary "},{text:"strong"}]},
  {sourceId:"r3",page:1,kind:"paragraph",runs:[{text:"Another body paragraph has an independently corroborated full-width source line"}]},
  {sourceId:"r4",page:1,kind:"paragraph",runs:[{text:"with a verified continuation."}]});
 source.observedFaceNames={...source.observedFaceNames,r1b:"Inter-Regular",r1c:"Inter-Regular",r4:"Inter-Regular"};
 source.warnings.push({page:1,code:"multi_column_reading_order_requires_review"});
 source.evidence.rows.forEach(r=>{r.observedFont="Inter-Regular";});
 source.visualEvidence={rows:{r2:[
  {text:"ordinary ",start:0,end:9,bbox:[170,136,220,146],sizePt:10,faceName:"Inter-Regular",paintIndex:1},
  {text:"strong",start:9,end:15,bbox:[220,134,275,146],sizePt:12,faceName:"Inter-Bold",paintIndex:2}
  ]},pages:[]} as NonNullable<PdfFontEvidence["visualEvidence"]>;
 for(const row of source.evidence.rows.filter(r=>["r1","r1b","r1c","r3","r4"].includes(r.sourceId))){const g=page.rows.find(g=>g.sourceId===row.sourceId)!,text=row.runs[0].text;source.visualEvidence.rows[row.sourceId]=[{text,start:0,end:text.length,bbox:g.bbox,faceName:"Inter-Regular",sizePt:10}];}
 const {proposePdfContinuations,attachPdfContinuation}=await import("./pdf-continuation-review.ts");
 const join=proposePdfContinuations(source,source.evidence).find(p=>p.firstSourceId==="r1");assert(join);
 const review=attachPdfContinuation(source,source.evidence,join),stage=stageImport(review),plan=proposePdfEditableFlow(source,review,stage.provenance,stage.children,{continuations:[join]});assert(plan);
 const id=(s:string)=>stage.provenance.find(p=>p.sourceId===s)!.blockId;
 const children=stage.children.map(n=>({...n,typography:{font:"Inter",size:10,weight:400 as const,italic:false},...(n.id===id("r2")?{richText:[{text:"ordinary ",sizePt:10},{text:"strong",sizePt:12,bold:true}]}:{})}));
 const data={source,review,provenance:stage.provenance,proofChildren:stage.children,children,plan,dates:[],joins:[join]};
 const metrics:RegionParagraphMetric[]=[
  {id:id("r1"),segment:0,region:"right",top:100,height:36,baseline:110,lastBaseline:134,lineHeight:12,lines:3,size:10,left:170,marginBefore:0},
  {id:id("r2"),segment:0,region:"right",top:142.7,height:16.32,baseline:155.56,lineHeight:13.6,lines:1,size:10,left:170,marginBefore:6.7}];
 const mixed=id("r2"),result=proposeRegionLead(data,metrics);
 assert.equal(result.pitch.find(p=>p.blockId===mixed)?.lineHeight,1);
 assert.equal(result.gaps.find(p=>p.blockId===mixed)?.spaceBefore,0);
 assert(!proposeRegionLead(data,metrics.map((m,i)=>i===0?{...m,lastBaseline:130}:m)).pitch.some(p=>p.blockId===mixed));
 assert(!proposeRegionLead(data,metrics.map((m,i)=>i===1?{...m,lines:2}:m)).pitch.some(p=>p.blockId===mixed));
});

import {proposeRegionFirstDisplayBoxes,applyRegionFirstDisplayBoxes} from "./pdf-region-spacing.ts";
test("first display box comes from independently verified source lead baselines, not a page-fit objective",()=>{
 const {input}=fixture(),s=input.source;
 const page=s.pages[0];
 page.rows[0]={sourceId:"h",bbox:[38,36,330,57.408],measuredSizePt:24.7871};
 page.rows.splice(1,0,{sourceId:"sub",bbox:[38,62,305,71.356],measuredSizePt:14.346});
 page.rows[3].bbox[3]=140; // ensure independently valid overlapping column vertical extent
 s.evidence.rows[0].runs=[{text:"Fictional Professional"}];
 s.evidence.rows.splice(1,0,{sourceId:"sub",page:1,kind:"paragraph",runs:[{text:"Specialist"}]});
 s.observedFaceNames={...s.observedFaceNames,h:"Raleway-Bold",sub:"Raleway-Regular"};
 const staged=stageImport(s.evidence),plan=proposePdfEditableFlow(s,s.evidence,staged.provenance,staged.children);assert(plan);
 const nodes=staged.children.map((n,i)=>({...n,typography:i===0?{font:"Raleway",size:24.7871,weight:700,lineHeight:1,italic:false}:i===1?{font:"Raleway",size:14.346,weight:400,lineHeight:1,italic:false}:{font:"Inter",size:10,weight:400,italic:false}}));
 const a=nodes[0],b=nodes[1],metrics:RegionParagraphMetric[]=[
 {id:a.id,segment:0,region:"lead",top:38,baseline:57.437,height:24.7871,lineHeight:24.7871,size:24.7871,left:38,marginBefore:0,lines:1,lineCount:1,inkAscentPt:16,inkDescentPt:2,inkFace:{font:"Raleway",weight:700,italic:false}},
 {id:b.id,segment:0,region:"lead",top:62.7871,baseline:73.508,height:14.346,lineHeight:14.346,size:14.346,left:38,marginBefore:0,lines:1,lineCount:1,inkAscentPt:8,inkDescentPt:2,inkFace:{font:"Raleway",weight:400,italic:false}}];
 const data={...input,source:s,review:s.evidence,proofChildren:staged.children,children:nodes,provenance:staged.provenance,plan},design={paper:"A4" as const,margin:16,flowPlan:plan};
 const p=proposeRegionFirstDisplayBoxes(data,metrics,design);assert.equal(p.length,1);assert(Math.abs(p[0].box.heightPt-20.5411)<.02);
 assert.equal(applyRegionFirstDisplayBoxes(plan,p)[0].mode,"columns");
 assert.deepEqual(proposeRegionFirstDisplayBoxes(data,metrics.map(m=>m.id===b.id?{...m,lines:2,lineCount:2}:m),design),[]);
 assert.deepEqual(proposeRegionFirstDisplayBoxes(data,metrics.map(m=>m.id===a.id?{...m,inkDescentPt:9}:m),design),[]);
 assert.deepEqual(proposeRegionFirstDisplayBoxes(data,metrics.map(m=>m.id===a.id?{...m,baseline:58}:m),design),[]);
});
