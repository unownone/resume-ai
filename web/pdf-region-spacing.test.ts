import fontVersions from "../packages/fonts/source-font-versions.json" with {type:"json"};
import test from "node:test";
import assert from "node:assert/strict";
import {stageImport} from "../server/import-evidence.ts";
import type {PdfFontEvidence} from "./pdf-font-review.ts";
import {proposePdfEditableFlow} from "./pdf-region-review.ts";
import {applyRegionSpacing,proposeRegionGaps,proposeRegionPitches,proposeRegionLead,proposeRegionTopInsets,applyRegionTopInsets} from "./pdf-region-spacing.ts";
import type {RegionParagraphMetric} from "./Preview.tsx";
import type {ResumeNode} from "../packages/domain/types.ts";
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
 // Historical mixed rows must prove every distinct actual painted resource
 // and corresponding loaded mixed glyph-run baseline before using this pitch.
 const historical=structuredClone(data),alias="Noto Sans (2.004)",visual=historical.source.visualEvidence!;
 for(const row of historical.source.evidence.rows)row.observedFont="NotoSans-Regular";
 historical.source.observedFaceNames=Object.fromEntries(historical.source.evidence.rows.map(r=>[r.sourceId,"NotoSans-Regular"]));
 historical.review=structuredClone(historical.review);for(const row of historical.review.rows)row.observedFont="NotoSans-Regular";
 // Update canonical staged evidence/plan after changing the independently observed family.
 const stage2=stageImport(historical.review),plan2=proposePdfEditableFlow(historical.source,historical.review,stage2.provenance,stage2.children,{continuations:[join]});assert(plan2);
 historical.proofChildren=stage2.children;historical.provenance=stage2.provenance;historical.plan=plan2;
 historical.children.forEach(n=>{if(n.typography?.font)n.typography.font=alias;});
 for(const spans of Object.values(visual.rows))for(const span of spans)span.faceName=span.faceName==="Inter-Bold"?"NotoSans-Bold":"NotoSans-Regular";
 const resources=["Regular","Bold"].map(name=>{
   const face=fontVersions.records.find(f=>f.version==="2.004"&&f.postScript==="NotoSans-"+name)!;
   return {page:1,resourceId:name,faceName:face.postScript,version:{version:face.version,headRevisionFixed:face.headRevisionFixed,evidence:"converted-sfnt-name-head" as const},glyphWidths:[...new Set("ailmnrbcdh")].sort().map(unicode=>({unicode,widthEm:(face.widths as Record<string,number>)[String(unicode.codePointAt(0)!)]!/face.unitsPerEm}))};
 });
 visual.fontResources=Object.fromEntries(resources.map(r=>["1:"+r.resourceId,r]));visual.rowFontResources=Object.fromEntries(["r1","r1b","r1c","r3","r4"].map(id=>[id,"1:Regular"]));
 visual.paintFontResources={"1:1":{sourceId:"r2",resourceKey:"1:Regular"},"1:2":{sourceId:"r2",resourceKey:"1:Bold"}};
 const witness=metrics.map((m,i)=>i===1?{...m,mixedSourceInk:[{text:"ordinary ",face:{font:alias,weight:400,italic:false},sizePt:10,baselinePt:m.baseline},{text:"strong",face:{font:alias,weight:700,italic:false},sizePt:12,baselinePt:m.baseline}]}:m);
 assert.equal(proposeRegionLead(historical,witness).pitch.find(p=>p.blockId===mixed)?.lineHeight,1);
 assert(!proposeRegionLead(historical,metrics).pitch.some(p=>p.blockId===mixed));
 // The native-only witness is offered only after the existing reviewed mixed
 // pitch/zero gap have actually been accepted and measured.
 const {proposeNativeMixedBaselines}=await import("./pdf-region-spacing.ts");
 const current=historical.children.find(n=>n.id===mixed)!;const reviewedTypography={...current.typography,lineHeight:1,spaceBefore:0};current.typography=reviewedTypography;
 const after=[witness[0],{...witness[1],top:136,height:12.7,baseline:146.5,marginBefore:0,
 mixedSourceInk:witness[1].mixedSourceInk?.map(v=>({...v,baselinePt:146.5}))},
 {id:id("r3"),segment:0,region:"right" as const,top:170,height:12,baseline:180.4,lineHeight:12,lines:1,size:10,left:170,marginBefore:21.3}];
 const nativeDesign={paper:"A4" as const,margin:16,flowPlan:historical.plan};
 const sourceNative=proposeNativeMixedBaselines(historical,after,nativeDesign);
 assert(sourceNative);assert.equal(sourceNative.rows[0].sourcePreviousPitchPt,12);
 assert.equal(sourceNative.rows[0].sourceNextPitchPt,34);
 // The review receives the independently rederived source topology, while the
 // final draft may already contain an explicitly accepted physical panel.
 // Its decorated plan must not be substituted as source evidence.
 const decoratedPlan=historical.plan.map(segment=>segment.mode==="columns"?{...segment,gutterPt:segment.gutterPt+.5}:segment);
 const decoratedDesign={...nativeDesign,flowPlan:decoratedPlan};
 assert(proposeNativeMixedBaselines(historical,after,decoratedDesign));
 assert.equal(proposeNativeMixedBaselines({...historical,plan:decoratedPlan},after,decoratedDesign),undefined);

 assert.equal(proposeNativeMixedBaselines(historical,[after[0],{...after[1],mixedSourceInk:undefined},after[2]],nativeDesign),undefined);
 const wrong=structuredClone(witness);wrong[1].mixedSourceInk![1].baselinePt!+=.2;
 assert(!proposeRegionLead(historical,wrong).pitch.some(p=>p.blockId===mixed));
 delete visual.paintFontResources["1:2"];
 assert(!proposeRegionLead(historical,witness).pitch.some(p=>p.blockId===mixed));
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

import {proposeRegionThirdLeadBaselines} from "./pdf-region-spacing.ts";
test("PDF third lead pitch requires exact independently observed source rows and loaded aggregate linked contact face",()=>{
 const {input}=fixture(),source=input.source;
 source.pages[0].rows.splice(1,0,
  {sourceId:"sub",bbox:[38,57,300,71.356],measuredSizePt:14.3462},
  {sourceId:"contact",bbox:[38,75,330,85.303],measuredSizePt:9.9626});
 source.evidence.rows.splice(1,0,
  {sourceId:"sub",page:1,kind:"paragraph",runs:[{text:"Financial Lead"}]},
  {sourceId:"contact",page:1,kind:"paragraph",runs:[{text:"mail@example.test",link:{href:"mailto:mail@example.test",evidence:"exact-annotation-span"}},{text:" "},{text:"Portfolio",link:{href:"https://example.test",evidence:"exact-annotation-span"}}]});
 source.observedFaceNames={...source.observedFaceNames,sub:"NotoSans-Regular",contact:"NotoSans-Regular"};
 const staged=stageImport(source.evidence),plan=proposePdfEditableFlow(source,source.evidence,staged.provenance,staged.children);assert(plan);
 const children=staged.children.map((n,k)=>({...n,typography:k===1?{font:"Noto Sans",size:14.3462,weight:400,italic:false,lineHeight:1}:k===2?{font:"Noto Sans",size:9.9626,weight:400,italic:false,spaceBefore:1.11}:{font:"Inter",size:10,weight:400,italic:false}}));
 const [h,a,b]=children;
 const metrics:RegionParagraphMetric[]=[
  {id:h.id,segment:0,region:"lead",top:40,height:12,baseline:50,marginBefore:0,lines:1,lineCount:1,size:10,lineHeight:12,left:38},
  {id:a.id,segment:0,region:"lead",top:59.367,height:14.34375,baseline:71.367,lastBaseline:71.367,marginBefore:0,lines:1,lineCount:1,size:14.3462,lineHeight:14.3462,left:38,texRegionLeadInk:{text:a.text,sizePt:14.3462,ascentPt:11.25,descentPt:3.75,face:{font:"Noto Sans",weight:400,italic:false}}},
  {id:b.id,segment:0,region:"lead",top:59.367+14.34375+1.11,height:13.55,baseline:85.320,lastBaseline:85.320,marginBefore:1.11,lines:1,lineCount:1,size:9.9626,lineHeight:13.55,left:38,texRegionLeadInk:{text:b.text,sizePt:9.9626,ascentPt:7.5,descentPt:2.25,face:{font:"Noto Sans",weight:400,italic:false}}}
 ];
 const data={...input,source,review:source.evidence,children,proofChildren:staged.children,provenance:staged.provenance,plan},design={paper:"A4" as const,margin:16,flowPlan:plan};
 const result=proposeRegionThirdLeadBaselines(data,metrics,design);assert.equal(result.length,1);assert.equal(result[0].token.sourceNextBaselinePt,85.303);
 const changed=structuredClone(data);changed.children[2].richText![2].href="https://example.test/edited";assert.deepEqual(proposeRegionThirdLeadBaselines(changed,metrics,design),[]);
 assert.deepEqual(proposeRegionThirdLeadBaselines(data,metrics.map((m,i)=>i===2?{...m,texRegionLeadInk:undefined}:m),design),[]);
});

import {proposeNativeSourceDisplayBaselines} from "./pdf-region-spacing.ts";
import {applicableNativeDisplayBaselines} from "../packages/domain/flow-layout.ts";
test("native-only source anchor is offered for complete single-page replay when ordinary editor baselines already match",()=>{
 const source:PdfFontEvidence={evidence:{format:"pdf",rows:[
  {sourceId:"a",page:1,kind:"paragraph",runs:[{text:"MIRA EXAMPLE"}]},
  {sourceId:"b",page:1,kind:"paragraph",runs:[{text:"Platform Engineer"}]},
  {sourceId:"c",page:1,kind:"paragraph",runs:[{text:"Fictional content"}]},
 ]},pages:[{page:1,widthPt:612,heightPt:792,rotation:0,rows:[
  {sourceId:"a",bbox:[44.64,30.687,235.409,55.474],measuredSizePt:24.7871},
  {sourceId:"b",bbox:[44.64,57.467,145.248,69.422],measuredSizePt:11.9552},
  {sourceId:"c",bbox:[44.64,75,145,85],measuredSizePt:10},
 ]}],warnings:[],observedFaceNames:{a:"Inter-Bold",b:"Inter-Regular",c:"Inter-Regular"}};
 const staged=stageImport(source.evidence),plan=proposePdfEditableFlow(source,source.evidence,staged.provenance,staged.children,{allowSinglePage:true});assert(plan);
 assert.equal(proposePdfEditableFlow(source,source.evidence,staged.provenance,staged.children),undefined);
 const children=staged.children.map((n,i)=>({...n,typography:{font:"Inter",size:i===0?24.7871:i===1?11.9552:10,weight:i===0?700:400,italic:false,lineHeight:1.0198,spaceBefore:0}}));
 const [a,b,c]=children,metrics:RegionParagraphMetric[]=[
 {id:a.id,segment:0,region:"main",top:34.46484375,height:25.265625,lineHeight:25.27785,baseline:55.46484375,marginBefore:0,lines:1,lineCount:1,size:24.787125,left:44.63671875,inkAscentPt:18,inkDescentPt:0,inkFace:{font:"Inter",weight:700,italic:false}},
 {id:b.id,segment:0,region:"main",top:59.73046875,height:12.1875,lineHeight:12.191925,baseline:69.48046875,marginBefore:0,lines:1,lineCount:1,size:11.955225,left:44.63671875,inkAscentPt:9,inkDescentPt:2.25,inkFace:{font:"Inter",weight:400,italic:false}},
 {id:c.id,segment:0,region:"main",top:74,height:12,lineHeight:12,baseline:85,marginBefore:0,lines:1,lineCount:1,size:10,left:44.64},
 ];
 const data={source,review:source.evidence,provenance:staged.provenance,proofChildren:staged.children,children,plan,dates:[],joins:[]};
 const design={paper:"Letter" as const,marginTop:12.16,margin:16};
 const witness=proposeNativeSourceDisplayBaselines(data,metrics,design);assert(witness);assert.equal(witness.sourceFirstBaselinePt,55.474);assert.equal(witness.sourceNextBaselinePt,69.422);
 assert.equal(applicableNativeDisplayBaselines({children,design:{...design,nativeDisplayBaselines:witness}}),witness);
 for(const altered of [[{...metrics[0],baseline:56},metrics[1],metrics[2]],[metrics[0],{...metrics[1],lines:2},metrics[2]],[metrics[0],{...metrics[1],inkFace:{font:"Noto Sans",weight:400,italic:false}},metrics[2]]])assert.equal(proposeNativeSourceDisplayBaselines(data,altered,design),undefined);
 const edited=structuredClone(data);edited.children[2].text="Edited other content";
 assert.equal(proposeNativeSourceDisplayBaselines(edited,metrics,design),undefined);
 assert.equal(proposeNativeSourceDisplayBaselines(data,metrics,{...design,paper:"A4"}),undefined);
});

test("optional native-only third source contact baseline requires exact adjacent source and aggregate loaded ink; ordinary preview remains unchanged",()=>{
 const source:PdfFontEvidence={evidence:{format:"pdf",rows:[
  {sourceId:"a",page:1,kind:"paragraph",runs:[{text:"MIRA EXAMPLE"}]},
  {sourceId:"b",page:1,kind:"paragraph",runs:[{text:"Platform Engineer"}]},
  {sourceId:"c",page:1,kind:"paragraph",runs:[{text:"Fictional contact"}]},
  {sourceId:"d",page:1,kind:"paragraph",runs:[{text:"Summary"}]},
 ]},pages:[{page:1,widthPt:612,heightPt:792,rotation:0,rows:[
  {sourceId:"a",bbox:[44.64,30.687,235.409,55.474],measuredSizePt:24.7871},
  {sourceId:"b",bbox:[44.64,57.467,145.248,69.422],measuredSizePt:11.9552},
  {sourceId:"c",bbox:[44.64,73.4064,145,83.369],measuredSizePt:9.9626},
  {sourceId:"d",bbox:[44.64,90.3428,145,102.298],measuredSizePt:11.9552},
 ]}],warnings:[],observedFaceNames:{a:"Inter-Bold",b:"Inter-Regular",c:"Inter-Regular",d:"Inter-Bold"}};
 const staged=stageImport(source.evidence),plan=proposePdfEditableFlow(source,source.evidence,staged.provenance,staged.children,{allowSinglePage:true});assert(plan);
 const sizes=[24.7871,11.9552,9.9626,11.9552],baselines=[55.465,69.480,84.08,102.68],tops=[34.46,59.73,73.68,90.35];
 const children=staged.children.map((n,i)=>({...n,typography:{font:"Inter",size:sizes[i],weight:i===0||i===3?700:400,italic:false,lineHeight:1.0198,spaceBefore:i===2?1.76:i===3?3.14:0}}));
 const metrics:RegionParagraphMetric[]=children.map((n,i)=>{
  const face={font:"Inter",weight:n.typography.weight,italic:false},ascent=i===0?18:9,descent=i===0?0:2.25;
  return {id:n.id,segment:0,region:"main",top:tops[i],height:i===0?25.27:12.2,lineHeight:12.2,baseline:baselines[i],lastBaseline:baselines[i],marginBefore:n.typography.spaceBefore,lines:1,lineCount:1,size:sizes[i],left:44.64,inkAscentPt:ascent,inkDescentPt:descent,inkFace:face,texRegionLeadInk:{text:n.text,sizePt:sizes[i],ascentPt:ascent,descentPt:descent,face}};
 });
 const data={source,review:source.evidence,provenance:staged.provenance,proofChildren:staged.children,children,plan,dates:[],joins:[]};
 const design={paper:"Letter" as const,marginTop:12.16,margin:16};
 const witness=proposeNativeSourceDisplayBaselines(data,metrics,design);assert(witness?.third);assert.equal(witness.third.sourceBaselinePt,83.369);
 assert.equal(applicableNativeDisplayBaselines({children,design:{...design,nativeDisplayBaselines:witness}}),witness);
 assert.equal(proposeNativeSourceDisplayBaselines(data,metrics.map((m,i)=>i===2?{...m,texRegionLeadInk:undefined}:m),design)?.third,undefined);
 assert.equal(proposeNativeSourceDisplayBaselines(data,metrics.map((m,i)=>i===2?{...m,baseline:84.8,lastBaseline:84.8}:m),design)?.third,undefined);
 const stale=structuredClone(children);stale[3].text="Changed";assert.equal(applicableNativeDisplayBaselines({children:stale,design:{...design,nativeDisplayBaselines:witness}}),undefined);
});

test("PDF cumulative native pitch uses only independently corroborated source lines and loaded editor counts",async()=>{
 const {input}=fixture(),source=input.source,page=source.pages[0],size=9.9626,pitch=11.9551,alias="Noto Sans (2.004)";
 const lines=[
  ["r1","First full width source paragraph with independently observed ordinary text",110,550],
  ["r1b","continuing with exact source evidence.",110+pitch,410],
  ["r2","Second full width source paragraph with independently observed ordinary text",110+2*pitch+2,550],
  ["r2b","continuing with exact source evidence.",110+3*pitch+2,415],
 ] as const;
 const first=source.evidence.rows.findIndex(r=>r.sourceId==="r1");
 source.evidence.rows.splice(first,3,...lines.map(([sourceId,text])=>({sourceId,page:1,kind:"paragraph" as const,runs:[{text}],observedFont:"NotoSans-Regular"})));
 const at=page.rows.findIndex(r=>r.sourceId==="r1");
 page.rows.splice(at,3,...lines.map(([sourceId,_text,y,x])=>({sourceId,bbox:[170,y-size,x,y] as [number,number,number,number],measuredSizePt:size})));
 source.observedFaceNames=Object.fromEntries(source.evidence.rows.map(r=>[r.sourceId,"NotoSans-Regular"]));
 source.evidence.rows.forEach(r=>{r.observedFont="NotoSans-Regular";});
 source.warnings.push({page:1,code:"multi_column_reading_order_requires_review"});
 const face=fontVersions.records.find(f=>f.version==="2.004"&&f.postScript==="NotoSans-Regular")!;
 const resource={page:1,resourceId:"Regular",faceName:face.postScript,version:{version:face.version,headRevisionFixed:face.headRevisionFixed,evidence:"converted-sfnt-name-head" as const},glyphWidths:[...new Set("ailmnrbcdh")].sort().map(unicode=>({unicode,widthEm:(face.widths as Record<string,number>)[String(unicode.codePointAt(0)!)]!/face.unitsPerEm}))};
 source.visualEvidence={pages:[],rows:Object.fromEntries(lines.map(([sourceId,text,y,x],j)=>[sourceId,[{text,start:0,end:text.length,bbox:[170,y-size,x,y],sizePt:size,faceName:face.postScript,paintIndex:j}]])),
  fontResources:{"1:Regular":resource},rowFontResources:Object.fromEntries(lines.map(([id])=>[id,"1:Regular"])),
  paintFontResources:Object.fromEntries(lines.map(([id],j)=>["1:"+j,{sourceId:id,resourceKey:"1:Regular"}]))} as NonNullable<PdfFontEvidence["visualEvidence"]>;
 const {proposePdfContinuations,attachPdfContinuation}=await import("./pdf-continuation-review.ts");
 const one=proposePdfContinuations(source,source.evidence).find(p=>p.firstSourceId==="r1");assert(one);
 const review1=attachPdfContinuation(source,source.evidence,one);
 const two=proposePdfContinuations(source,review1).find(p=>p.firstSourceId==="r2");assert(two);
 const review=attachPdfContinuation(source,review1,two),stage=stageImport(review),plan=proposePdfEditableFlow(source,review,stage.provenance,stage.children,{continuations:[one,two]});assert(plan);
 const children=stage.children.map(n=>({...n,typography:{font:alias,size,weight:400 as const,italic:false,lineHeight:1.2,letterSpacing:0}}));
 const id=(s:string)=>stage.provenance.find(p=>p.sourceId===s)!.blockId;
 const metrics:RegionParagraphMetric[]=["r1","r2"].map((s,j)=>{
  const n=children.find(n=>n.id===id(s))!,baseline=110+j*(2*pitch+2);
  return {id:n.id,segment:0,region:"right",top:baseline-size,height:2*pitch,baseline,lastBaseline:baseline+pitch,lineHeight:pitch,lines:2,lineCount:2,size,left:170,marginBefore:j?2:0,
   nativeAuthoredInk:[{part:"body",text:n.text,face:{font:alias,weight:400,italic:false},sizePt:size,ascentPt:7,descentPt:2}]};
 });
 const data={source,review,provenance:stage.provenance,proofChildren:stage.children,children,plan,dates:[],joins:[one,two]};
 const design={paper:"A4" as const,margin:16,flowPlan:plan};
 const {proposeNativePitchWitness}=await import("./pdf-region-spacing.ts");
 const token=proposeNativePitchWitness(data,metrics,design);
 assert(token,"Independent PDF counts/baselines and loaded face must produce a bounded group");
 assert.equal(token.groups.length,1);assert.deepEqual(token.groups[0].rows.map(r=>r.sourceLines),[2,2]);
 assert.equal(proposeNativePitchWitness(data,metrics.map((m,i)=>i?{...m,nativeAuthoredInk:undefined}:m),design),undefined);
 assert.equal(proposeNativePitchWitness(data,metrics.map((m,i)=>i?{...m,lines:3,lineCount:3}:m),design),undefined);
 assert.equal(proposeNativePitchWitness(data,metrics.map((m,i)=>i?{...m,baseline:m.baseline+1,lastBaseline:m.lastBaseline!+1}:m),design),undefined);
 const bad=structuredClone(data);bad.source.visualEvidence!.rows.r1b[0].bbox[3]+=.2;
 assert.equal(proposeNativePitchWitness(bad,metrics,design),undefined);
 const wrong=structuredClone(data);wrong.source.visualEvidence!.paintFontResources!["1:0"].sourceId="r1b";
 assert.equal(proposeNativePitchWitness(wrong,metrics,design),undefined);
});

test('native adjacent PDF interval requires exact independent paint baselines, loaded face and complete neighboring source lines',async()=>{
 const {input}=fixture(),source=input.source,alias='Noto Sans (2.004)',size=9.9626,face=fontVersions.records.find(f=>f.version==='2.004'&&f.postScript==='NotoSans-Regular')!;
 const raw=source.evidence.rows.filter(r=>r.page===2),page=source.pages[1];
 for(const [j,r] of raw.entries()){r.runs=[{text:j?'Second source row':'First source row'}];r.observedFont=face.postScript;source.observedFaceNames![r.sourceId]=face.postScript;page.rows[j].measuredSizePt=size;}
 const resource={page:2,resourceId:'Regular',faceName:face.postScript,version:{version:face.version,headRevisionFixed:face.headRevisionFixed,evidence:'converted-sfnt-name-head' as const},glyphWidths:[...new Set('ailmnrbcdh')].sort().map(unicode=>({unicode,widthEm:(face.widths as Record<string,number>)[String(unicode.codePointAt(0)!)]!/face.unitsPerEm}))};
 source.visualEvidence={pages:[],rows:Object.fromEntries(raw.map((r,j)=>{const text=r.runs[0].text;return [r.sourceId,[{text,start:0,end:text.length,bbox:page.rows[j].bbox,sizePt:size,faceName:face.postScript,paintIndex:j}]];})),fontResources:{'2:Regular':resource},rowFontResources:Object.fromEntries(raw.map(r=>[r.sourceId,'2:Regular'])),paintFontResources:Object.fromEntries(raw.map((r,j)=>['2:'+j,{sourceId:r.sourceId,resourceKey:'2:Regular'}]))} as NonNullable<PdfFontEvidence['visualEvidence']>;
 const stage=stageImport(source.evidence),plan=proposePdfEditableFlow(source,source.evidence,stage.provenance,stage.children);assert(plan);const children=stage.children.map(n=>({...n,typography:{font:alias,size,weight:400,italic:false,lineHeight:1.2,letterSpacing:0,spaceBefore:18.045}}));
 const metrics:RegionParagraphMetric[]=raw.map((r,j)=>{const n=children.find(n=>n.id===stage.provenance.find(x=>x.sourceId===r.sourceId)!.blockId)!;return {id:n.id,segment:1,region:'main',top:40+j*30,height:11.955,baseline:50+j*30,lastBaseline:50+j*30,lines:1,lineCount:1,size,lineHeight:11.955,left:40,marginBefore:j?18.045:0,nativeAuthoredInk:[{part:'body',text:n.text,face:{font:alias,weight:400,italic:false},sizePt:size,ascentPt:7,descentPt:2}]};});
 const data={source,review:source.evidence,provenance:stage.provenance,proofChildren:stage.children,children,plan,dates:[],joins:[]},design={paper:'A4' as const,flowPlan:plan};
 const {proposeNativePdfAdjacent}=await import('./pdf-region-spacing.ts');const token=proposeNativePdfAdjacent(data,metrics,design);assert(token);assert.equal(token.pairs.length,1);
 assert.equal(proposeNativePdfAdjacent(data,metrics.map((m,j)=>j?{...m,lines:2,lineCount:2}:m),design),undefined);
 assert.equal(proposeNativePdfAdjacent(data,metrics.map((m,j)=>j?{...m,nativeAuthoredInk:undefined}:m),design),undefined);
 const bad=structuredClone(data);bad.source.visualEvidence!.rows.q[0].bbox=[...bad.source.visualEvidence!.rows.q[0].bbox] as [number,number,number,number];bad.source.visualEvidence!.rows.q[0].bbox[3]+=.15;assert.equal(proposeNativePdfAdjacent(bad,metrics,design),undefined);
 const wrong=structuredClone(data);wrong.source.visualEvidence!.paintFontResources!['2:0'].sourceId='q';assert.equal(proposeNativePdfAdjacent(wrong,metrics,design),undefined);
});

test('PDF reviewed cumulative pitch binds independent lexical row identity on actual complete subsequent-page source counts',async()=>{
 const {input}=fixture(),source=input.source,page=source.pages[1],size=9.9626,pitch=11.9551,alias='Noto Sans (2.004)';
 const lines=[['p','First full width source paragraph with independently observed ordinary text',50,550],['pb','continuing with exact source evidence.',50+pitch,410],['q','Second full width source paragraph with independently observed ordinary text',50+2*pitch+2,550],['qb','continuing with exact source evidence.',50+3*pitch+2,415]] as const;
 const first=source.evidence.rows.findIndex(r=>r.sourceId==='p');source.evidence.rows.splice(first,2,...lines.map(([sourceId,text])=>({sourceId,page:2,kind:'paragraph' as const,runs:[{text}],observedFont:'NotoSans-Regular'})));page.rows=lines.map(([sourceId,_text,y,x])=>({sourceId,bbox:[40,y-size,x,y],measuredSizePt:size}));
 source.observedFaceNames=Object.fromEntries(source.evidence.rows.map(r=>[r.sourceId,'NotoSans-Regular']));source.evidence.rows.forEach(r=>r.observedFont='NotoSans-Regular');
 const face=fontVersions.records.find(f=>f.version==='2.004'&&f.postScript==='NotoSans-Regular')!,resource={page:2,resourceId:'Regular',faceName:face.postScript,version:{version:face.version,headRevisionFixed:face.headRevisionFixed,evidence:'converted-sfnt-name-head' as const},glyphWidths:[...new Set('ailmnrbcdh')].sort().map(unicode=>({unicode,widthEm:(face.widths as Record<string,number>)[String(unicode.codePointAt(0)!)]!/face.unitsPerEm}))};
 source.visualEvidence={pages:[],rows:Object.fromEntries(lines.map(([sourceId,text,y,x],j)=>[sourceId,[{text,start:0,end:text.length,bbox:[40,y-size,x,y],sizePt:size,faceName:face.postScript,paintIndex:j}]])),fontResources:{'2:Regular':resource},rowFontResources:Object.fromEntries(lines.map(([id])=>[id,'2:Regular'])),paintFontResources:Object.fromEntries(lines.map(([id],j)=>['2:'+j,{sourceId:id,resourceKey:'2:Regular'}]))} as NonNullable<PdfFontEvidence['visualEvidence']>;
 const {proposePdfContinuations,attachPdfContinuation}=await import('./pdf-continuation-review.ts');const one=proposePdfContinuations(source,source.evidence).find(p=>p.firstSourceId==='p');assert(one);const review1=attachPdfContinuation(source,source.evidence,one);const two=proposePdfContinuations(source,review1).find(p=>p.firstSourceId==='q');assert(two);const review=attachPdfContinuation(source,review1,two),stage=stageImport(review),plan=proposePdfEditableFlow(source,review,stage.provenance,stage.children,{continuations:[one,two]});assert(plan);
 const children=stage.children.map(n=>({...n,richText:n.richText??[{text:n.text}],typography:{font:alias,size,weight:400,italic:false,lineHeight:1.2,letterSpacing:0}}));const id=(s:string)=>stage.provenance.find(p=>p.sourceId===s)!.blockId;
 const metrics:RegionParagraphMetric[]=['p','q'].map((s,j)=>{const n=children.find(n=>n.id===id(s))!,baseline=50+j*(2*pitch+2);return {id:n.id,segment:1,region:'main',top:baseline-size,height:2*pitch,baseline,lastBaseline:baseline+pitch,lineHeight:pitch,lines:2,lineCount:2,size,left:40,marginBefore:j?2:0,nativeAuthoredInk:[{part:'body',text:n.text,face:{font:alias,weight:400,italic:false},sizePt:size,ascentPt:7,descentPt:2}]};});
 const {firstDisplayNodeSha256,nativeDisplayDocumentSha256,nativePitchLexicalSha256}=await import('../packages/domain/flow-layout.ts');const design={paper:'A4' as const,flowPlan:plan};const lexical={documentSha256:nativeDisplayDocumentSha256(design,children),rows:['p','q'].map(s=>{const n=children.find(n=>n.id===id(s))!,end=n.text.indexOf(' ')+1;return {blockId:n.id,blockSha256:firstDisplayNodeSha256(n),font:alias,weight:400 as const,italic:false,sizePt:size,assetSha256:'a'.repeat(64),version:'2.004',tokens:[{start:0,end,sourceWidthPt:20,sourceAdvancePt:23}]};})};
 const data={source,review,provenance:stage.provenance,proofChildren:stage.children,children,plan,dates:[],joins:[one,two]},d={...design,nativeAdvanceWitnesses:lexical};const {proposeNativePitchWitness}=await import('./pdf-region-spacing.ts');const token=proposeNativePitchWitness(data,metrics,d);assert(token);assert.deepEqual(token.groups[0].rows.map(r=>r.sourceLexicalSha256),lexical.rows.map(nativePitchLexicalSha256));
 assert.equal(proposeNativePitchWitness(data,metrics,{...d,nativeAdvanceWitnesses:{...lexical,basis:'reviewed-adopted-font'}}),undefined);
 assert.equal(proposeNativePitchWitness(data,metrics.map((m,i)=>i?{...m,lineCount:3,lines:3}:m),d),undefined);
});

test("explicit adopted role date ink is separate from source font-version evidence and rejects stale actual paint",async()=>{
 const {proveAdoptedRoleDateInk}=await import("./pdf-region-spacing.ts"),font="Noto Sans (2.004)";
 const role:ResumeNode={id:"role-adopted",type:"role",text:"Role title",dates:"2022–2026",typography:{font,size:9.9626,weight:700}};
 const selected={font,size:9.9626,italic:true},metric:RegionParagraphMetric={id:role.id,segment:0,region:"right",top:194,height:14,baseline:205,dateBaselinePt:205,lineHeight:13.6,lines:1,size:9.9626,left:200,marginBefore:15,nativeAuthoredInk:[
  {part:"body",text:"Role title",face:{font,weight:700,italic:false},sizePt:9.9626,ascentPt:7,descentPt:1},
  {part:"date",text:"2022–2026",face:{font,weight:400,italic:true},sizePt:9.9626,ascentPt:7,descentPt:1}
 ]};
 assert(proveAdoptedRoleDateInk(metric,role,selected,font));
 assert(!proveAdoptedRoleDateInk(metric,role,selected,"Noto Sans"));
 assert(!proveAdoptedRoleDateInk({...metric,dateBaselinePt:205.2},role,selected,font));
 assert(!proveAdoptedRoleDateInk({...metric,dateBaselinePt:undefined},role,selected,font));
 assert(!proveAdoptedRoleDateInk({...metric,lines:2},role,selected,font));
 assert(!proveAdoptedRoleDateInk({...metric,nativeAuthoredInk:metric.nativeAuthoredInk!.slice(0,1)},role,selected,font));
 const wrong=structuredClone(metric);wrong.nativeAuthoredInk![1].face.font="Noto Sans";
 assert(!proveAdoptedRoleDateInk(wrong,role,selected,font));
 assert(!proveAdoptedRoleDateInk(metric,{...role,dates:"2021–2026"},selected,font));
});

test('complete marked PDF source row lexical review binds exact paint, literal blanks and independent editor line counts',async()=>{
 const {input}=fixture(),source=input.source,raw=source.evidence.rows.find(r=>r.sourceId==='q')!,geometry=source.pages[1].rows.find(r=>r.sourceId==='q')!,alias='Noto Sans (2.004)',size=9.9626,href='https://example.test/notes',text='notebook with illustrative datasets.';
 raw.runs=[{text:'notebook',link:{href,evidence:'exact-annotation-span'}},{text:' with illustrative datasets.'}];raw.observedFont='NotoSans-Regular';source.observedFaceNames!.q='NotoSans-Regular';geometry.measuredSizePt=size;
 const face=fontVersions.records.find(f=>f.version==='2.004'&&f.postScript==='NotoSans-Regular')!,resource={page:2,resourceId:'Regular',faceName:face.postScript,version:{version:face.version,headRevisionFixed:face.headRevisionFixed,evidence:'converted-sfnt-name-head' as const},glyphWidths:[...new Set('ailmnrbcdh')].sort().map(unicode=>({unicode,widthEm:(face.widths as Record<string,number>)[String(unicode.codePointAt(0)!)]!/face.unitsPerEm}))};
 const words=[{start:0,end:8,text:'notebook',widthPt:44.9,leftPt:40,rightPt:84.9,faceName:face.postScript,sizePt:size,paintIndex:0},{start:9,end:13,text:'with',widthPt:20.154,leftPt:87.231,rightPt:107.385,faceName:face.postScript,sizePt:size,paintIndex:1},{start:14,end:26,text:'illustrative',widthPt:48.588,leftPt:109.716,rightPt:158.304,faceName:face.postScript,sizePt:size,paintIndex:1},{start:27,end:36,text:'datasets.',widthPt:42.331,leftPt:160.635,rightPt:202.966,faceName:face.postScript,sizePt:size,paintIndex:1}];
 source.visualEvidence={pages:[],rows:{q:[{text:'notebook',start:0,end:8,bbox:[40,70,84.9,80],sizePt:size,faceName:face.postScript,paintIndex:0},{text:' with illustrative datasets.',start:8,end:36,bbox:[84.9,70,202.966,80],sizePt:size,faceName:face.postScript,paintIndex:1}]},fontResources:{'2:Regular':resource},rowFontResources:{q:'2:Regular'},paintFontResources:{'2:0':{sourceId:'q',resourceKey:'2:Regular'},'2:1':{sourceId:'q',resourceKey:'2:Regular'}},lexicalWords:{q:words}} as NonNullable<PdfFontEvidence['visualEvidence']>;
 const stage=stageImport(source.evidence),plan=proposePdfEditableFlow(source,source.evidence,stage.provenance,stage.children);assert(plan);const blockId=stage.provenance.find(p=>p.sourceId==='q')!.blockId,children=stage.children.map(n=>n.id===blockId?{...n,typography:{font:alias,size,weight:400,italic:false,lineHeight:1.2,letterSpacing:0},richText:[{text:'notebook',href,color:'#175b83'},{text:' ',spacePt:2.331},{text:'with',color:'#000000'},{text:' ',spacePt:2.331},{text:'illustrative',underline:true,color:'#000000'},{text:' ',spacePt:2.331},{text:'datasets.',color:'#000000'}]}:n);
 const metrics:RegionParagraphMetric[]=[{id:blockId,segment:1,region:'main',top:70,height:11.955,baseline:80,lastBaseline:80,lineHeight:11.955,lines:1,lineCount:1,size,left:40,marginBefore:0,nativeAuthoredInk:[{part:'body',text,face:{font:alias,weight:400,italic:false},sizePt:size,ascentPt:7,descentPt:2}]}];const data={source,review:source.evidence,provenance:stage.provenance,proofChildren:stage.children,children,plan,dates:[],joins:[]},design={flowPlan:plan,typography:{underlineLinks:false}};
 const {proposeNativeStyledBlanks}=await import('./pdf-region-spacing.ts');const token=proposeNativeStyledBlanks(data,metrics,design);assert(token);assert.equal(token.rows[0].words.length,4);
 const bad=structuredClone(data);bad.source.visualEvidence!.lexicalWords!.q[1].leftPt+=.1;assert.equal(proposeNativeStyledBlanks(bad,metrics,design),undefined);
 assert.equal(proposeNativeStyledBlanks(data,metrics.map(m=>({...m,lines:2,lineCount:2})),design),undefined);
 const wrong=structuredClone(data);wrong.source.visualEvidence!.paintFontResources!['2:1'].sourceId='p';assert.equal(proposeNativeStyledBlanks(wrong,metrics,design),undefined);
});
