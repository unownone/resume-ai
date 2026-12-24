import test from "node:test";
import assert from "node:assert/strict";
import {stageImport,type ImportEvidence} from "../server/import-evidence.ts";
import {proposeTexTypography,applyTexTypography} from "./tex-typography-review.ts";
import {proposeTexMeasuredDividers,proposeTexMeasuredGaps,proposeTexInlineLeading,validateTexInlineLeading,applyTexMeasuredGeometry,type TexMeasuredInput} from "./tex-measured-spacing.ts";
import type {ParagraphMetric} from "./Preview.tsx";
function fixture(){
 const review:ImportEvidence={format:"latex",rows:[
  {sourceId:"one",kind:"paragraph",runs:[{text:"Previous two lines"}]},
  {sourceId:"two",kind:"heading",runs:[{text:"Title"}]},
  {sourceId:"three",kind:"paragraph",runs:[{text:"Body"}]},
 ]};
 const stage=stageImport(review),source={evidence:review,sourceTypography:{
  one:{font:"Inter",size:10,weight:400,italic:false,lineHeight:1.2},
  two:{font:"Inter",size:12,weight:700,italic:false,baselinePitch:{previousSourceId:"one",distancePt:19,basis:"literal-section-entry" as const},divider:{color:"#175b83",widthPt:.55,baselineDistancePt:11.7}},
  three:{font:"Inter",size:10,weight:400,italic:false,lineHeight:1.2,baselinePitch:{previousSourceId:"two",distancePt:27,basis:"literal-section-exit" as const}},
 },declaredPaper:"A4" as const,sourceDesign:{font:"Inter",size:10,marginTop:15,marginBottom:15,marginLeft:15,marginRight:15}};
 const typography=proposeTexTypography(source,review,stage.provenance,stage.children,"A4"),children=applyTexTypography(stage.children,typography);
 const input:TexMeasuredInput={source,review,refs:stage.provenance,proofChildren:stage.children,children,typography,design:{paper:"A4",marginTop:15,marginBottom:15,marginLeft:15,marginRight:15}};
 const id=stage.provenance.map(p=>p.blockId);
 const metrics:ParagraphMetric[]=[
  {id:id[0],top:20,height:24,marginBefore:0,baseline:30,lastBaseline:42,lineCount:2},
  {id:id[1],top:54,height:14,marginBefore:10,baseline:65,lastBaseline:65,lineCount:1},
  {id:id[2],top:77,height:12,marginBefore:9,baseline:87,lastBaseline:87,lineCount:1},
 ];
 return {input,metrics,id};
}
test("measures authored relative section rule and preceding last-baseline gap without absolute placement",()=>{
 const {input,metrics,id}=fixture();
 const dividers=proposeTexMeasuredDividers(input,metrics);
 assert.equal(dividers.length,1);assert.equal(dividers[0].blockId,id[1]);assert.equal(dividers[0].divider.gapPt,8.425);
 const gaps=proposeTexMeasuredGaps(input,metrics);
 assert.equal(gaps.find(p=>p.blockId===id[1])?.spaceBefore,6);
 assert.equal(gaps.find(p=>p.blockId===id[2])?.spaceBefore,14);
 const out=applyTexMeasuredGeometry(input.children,[],gaps,dividers);
 assert(out[1].dividerAfter);assert.equal(out[0].text,input.children[0].text);
});
test("changed text, missing previous baseline, or another source region invalidates measurements",()=>{
 const {input,metrics,id}=fixture();
 const tampered=structuredClone(input);tampered.children[0].text="Changed";
 assert.deepEqual(proposeTexMeasuredGaps(tampered,metrics),[]);
 const noBaseline=metrics.map(m=>m.id===id[0]?{...m,lastBaseline:undefined}:m);
 assert(!proposeTexMeasuredGaps(input,noBaseline).some(p=>p.blockId===id[1]));
 const crossed=metrics.map((m,i)=>({...m,segment:i===0?0:1,region:"main" as const}));
 assert(!proposeTexMeasuredGaps(input,crossed).some(p=>p.blockId===id[1]));
});

test("verified inline heading uses shared physical bottom for its authored divider and next role pitch",()=>{
 const {input,id}=fixture();
 input.children=input.children.map((node,index)=>index===1?{...node,inlineAfter:id[0],typography:{...node.typography,spaceBefore:0}}:node);
 const metrics:ParagraphMetric[]=[
  {id:id[0],top:20,height:24,marginBefore:0,baseline:30,lastBaseline:42,lineCount:2},
  {id:id[1],inlineHeadingOf:id[0],top:31,height:13,marginBefore:0,baseline:42,lastBaseline:42,lineCount:1},
  {id:id[2],top:53,height:12,marginBefore:9,baseline:63,lastBaseline:63,lineCount:1},
 ];
 const rule=proposeTexMeasuredDividers(input,metrics);
 assert.equal(rule.length,1);assert.equal(rule[0].divider.gapPt,9.425);
 const gaps=proposeTexMeasuredGaps(input,metrics);
 assert(!gaps.some(g=>g.blockId===id[1]));assert.equal(gaps.find(g=>g.blockId===id[2])?.spaceBefore,15);
 const wrong=metrics.map(m=>m.id===id[1]?{...m,inlineHeadingOf:"other"}:m);
 assert.deepEqual(proposeTexMeasuredDividers(input,wrong),[]);
 assert.deepEqual(proposeTexMeasuredGaps(input,wrong),[]);
});

test('authored ordinary prose to first item and last item to title measure preceding final baseline, not first baseline',()=>{
 const review:ImportEvidence={format:'latex',rows:[{sourceId:'p',kind:'paragraph',runs:[{text:'Two line body'}]},{sourceId:'a',kind:'bullet',runs:[{text:'First item'}]},{sourceId:'b',kind:'bullet',runs:[{text:'Last item'}]},{sourceId:'t',kind:'paragraph',runs:[{text:'Direct title',bold:true}]}]};
 const stage=stageImport(review),base={font:'Inter',size:10,lineHeight:1.2,weight:400,italic:false},source={evidence:review,declaredPaper:'A4' as const,sourceTypography:{p:base,a:{...base,baselinePitch:{previousSourceId:'p',distancePt:16.9365,basis:'literal-paragraph-list-entry' as const}},b:base,t:{...base,weight:700,baselinePitch:{previousSourceId:'b',distancePt:16.9365,basis:'literal-list-paragraph-entry' as const}}}};
 const typography=proposeTexTypography(source,review,stage.provenance,stage.children,'A4'),children=applyTexTypography(stage.children,typography);
 assert.equal(typography.pitches.length,2);assert.equal(typography.gaps.length,0);
 const input:TexMeasuredInput={source,review,refs:stage.provenance,proofChildren:stage.children,children,typography,design:{paper:'A4'}};
 const [p,a,b,t]=stage.provenance.map(r=>r.blockId),metrics:ParagraphMetric[]=[{id:p,top:20,height:24,marginBefore:0,baseline:30,lastBaseline:42,lineCount:2},{id:a,top:53,height:12,marginBefore:9,baseline:61,lastBaseline:61,lineCount:1},{id:b,top:67,height:24,marginBefore:2,baseline:75,lastBaseline:87,lineCount:2},{id:t,top:102,height:12,marginBefore:11,baseline:106,lastBaseline:106,lineCount:1}];
 const gaps=proposeTexMeasuredGaps(input,metrics);assert.equal(gaps.find(g=>g.blockId===a)?.spaceBefore,6.94);assert.equal(gaps.find(g=>g.blockId===t)?.spaceBefore,8.94);
 const absent=metrics.map(m=>m.id===p?{...m,lastBaseline:undefined}:m);assert(!proposeTexMeasuredGaps(input,absent).some(g=>g.blockId===a));
 const cross=metrics.map(m=>({...m,segment:m.id===p?0:1,region:'main' as const}));assert(!proposeTexMeasuredGaps(input,cross).some(g=>g.blockId===a));
 const changed=structuredClone(input);changed.children[0].text='Changed';assert.deepEqual(proposeTexMeasuredGaps(changed,metrics),[]);
 const wrong=structuredClone(source);wrong.sourceTypography.t.weight=400;assert.equal(proposeTexTypography(wrong,review,stage.provenance,stage.children,'A4').pitches.some(p=>p.sourceId==='t'),false);
});

import {proposeTexNativeDisplayBaselines} from "./tex-measured-spacing.ts";
import type {RegionParagraphMetric} from "./Preview.tsx";
import {applicableNativeDisplayBaselines} from "../packages/domain/flow-layout.ts";
test("native-only authored TeX title baseline witness requires exact pinned outline, literal paragraph pitch and unchanged reviewed one-page plan",()=>{
 const review:ImportEvidence={format:"latex",rows:[
 {sourceId:"one",kind:"paragraph",runs:[{text:"MIRA EXAMPLE",bold:true}]},
 {sourceId:"two",kind:"paragraph",runs:[{text:"Platform Engineer"}]},
 {sourceId:"three",kind:"paragraph",runs:[{text:"Fictional body"}]},
 ]};
 const staged=stageImport(review),source={evidence:review,sourceTypography:{
  one:{font:"Inter",size:24.787,weight:700,italic:false,lineHeight:1.0198,topSkip:{distancePt:9.9626,basis:"literal-article-first-display" as const}},
  two:{font:"Inter",size:11.9552,weight:400,italic:false,lineHeight:1.0198,baselinePitch:{previousSourceId:"one",distancePt:13.948,basis:"literal-paragraph" as const}},
  three:{font:"Inter",size:9.9626,weight:400,italic:false,lineHeight:1.2}
 },declaredPaper:"Letter" as const,sourceDesign:{font:"Inter",size:9.9626,marginTop:13.208,marginBottom:13.462,marginLeft:15.748,marginRight:15.748}};
 const typography=proposeTexTypography(source,review,staged.provenance,staged.children,"Letter"),children=applyTexTypography(staged.children,typography,true);
 const [a,b,c]=children;const design={paper:"Letter" as const,marginTop:13.208,margin:16,flowPlan:[{mode:"single" as const,blocks:children.map(n=>n.id),newPage:false,topInsetMm:12.165}]};
 const firstOutline={text:a.text,sizePt:24.787,face:{font:"Inter",weight:700,italic:false},ascentPt:18.034,descentPt:0,assetSha256:"7c5ed5655730de337704d3fc94628515cd7e3d8d32368871709bf56ac0397e7a"};
 const metrics:RegionParagraphMetric[]=[
 {id:a.id,segment:0,region:"main",top:34.47656,height:25.265625,baseline:55.47656,marginBefore:0,lines:1,lineCount:1,size:24.787,lineHeight:25.2778,sizePt:24.787,singleLine:true,inkAscentPt:18,inkDescentPt:0,inkFace:firstOutline.face,left:44.64},
 {id:b.id,segment:0,region:"main",top:59.74218,height:12.1875,baseline:69.49218,marginBefore:0,lines:1,lineCount:1,size:11.9552,lineHeight:12.1919,sizePt:11.9552,singleLine:true,inkAscentPt:9,inkDescentPt:2.25,inkFace:{font:"Inter",weight:400,italic:false},left:44.64},
 {id:c.id,segment:0,region:"main",top:74,height:12,baseline:85,marginBefore:0,lines:1,lineCount:1,size:9.9626,lineHeight:12,left:44.64},
 ];
 const input:TexMeasuredInput={source,review,refs:staged.provenance,proofChildren:staged.children,children,typography,design,firstOutline};
 const witness=proposeTexNativeDisplayBaselines(input,metrics);assert(witness);assert(Math.abs(witness.sourceFirstBaselinePt-55.474)<.002);assert(Math.abs(witness.sourceNextBaselinePt-69.422)<.002);
 assert.equal(applicableNativeDisplayBaselines({children,design:{...design,nativeDisplayBaselines:witness}}),witness);
 assert.equal(proposeTexNativeDisplayBaselines({...input,firstOutline:undefined},metrics),undefined);
 assert.equal(proposeTexNativeDisplayBaselines({...input,firstOutline:{...firstOutline,ascentPt:22}},metrics),undefined);
 assert.equal(proposeTexNativeDisplayBaselines(input,[metrics[0],{...metrics[1],baseline:70},metrics[2]]),undefined);
 const altered=structuredClone(input);altered.children[2].text="Edited";
 assert.equal(proposeTexNativeDisplayBaselines(altered,metrics),undefined);
});

test("literal authored inline heading compacts only extra terminal leading with loaded same-line ink and earlier source pitch intact",()=>{
 const {input,id}=fixture();
 input.source.sourceTypography.two.inlineAfterSourceId="one";delete input.source.sourceTypography.two.baselinePitch;
 input.children=input.children.map((n,k)=>k===1?{...n,inlineAfter:id[0],typography:{...n.typography,spaceBefore:0}}:n);
 const bodyFace={font:"Inter",weight:400,italic:false},headingFace={font:"Inter",weight:700,italic:false};
 const before:ParagraphMetric[]=[
  {id:id[0],top:20,height:41,marginBefore:0,baseline:30,lastBaseline:56.2,lineCount:3,inlineBodyInk:{text:input.children[0].text,face:bodyFace,sizePt:10,baselines:[30,42,56.2],lineMembership:["Previous","two","lines"],ascentPt:8,descentPt:2.8}},
  {id:id[1],top:45,height:16,marginBefore:0,baseline:56.2,lastBaseline:56.2,lineCount:1,inlineHeadingOf:id[0],inkFace:headingFace,sizePt:12,lineHeightPt:14.16,inkAscentPt:9,inkDescentPt:2},
  {id:id[2],top:70,height:12,marginBefore:9,baseline:80,lastBaseline:80,lineCount:1},
 ];
 const p=proposeTexInlineLeading(input,before);assert.equal(p.length,1);assert.equal(p[0].lineHeight,1);assert.equal(p[0].sourcePitch,12);
 const after:ParagraphMetric[]=[
  {...before[0],height:39.5,lastBaseline:54.7,inlineBodyInk:{...before[0].inlineBodyInk!,baselines:[30,42,54.7]}},
  {...before[1],top:43.5,baseline:54.7,lastBaseline:54.7,lineHeightPt:12},
  {...before[2],top:68.5,baseline:78.5,lastBaseline:78.5},
 ];
 assert(validateTexInlineLeading(p,before,after));
 assert(!validateTexInlineLeading(p,before,before));
 const moved=structuredClone(after);moved[0].inlineBodyInk!.baselines[0]+=.2;assert(!validateTexInlineLeading(p,before,moved));
 const rewrap=structuredClone(after);rewrap[0].inlineBodyInk!.lineMembership=["Previoustwo","line","s"];assert(!validateTexInlineLeading(p,before,rewrap));
 const badFace=structuredClone(after);badFace[1].inkFace!.font="Noto Sans";assert(!validateTexInlineLeading(p,before,badFace));
 const noActual=structuredClone(before);delete noActual[0].inlineBodyInk;assert.deepEqual(proposeTexInlineLeading(input,noActual),[]);
 const wrong=structuredClone(before);wrong[0].inlineBodyInk!.baselines[1]=43;assert.deepEqual(proposeTexInlineLeading(input,wrong),[]);
 const noLiteral=structuredClone(input);delete noLiteral.source.sourceTypography.two.inlineAfterSourceId;assert.deepEqual(proposeTexInlineLeading(noLiteral,before),[]);
});

test("complete authored native-flow witness requires every literal row, exact measured loaded ink and adjacency; missing evidence preserves title-only fallback",()=>{
 const review:ImportEvidence={format:"latex",rows:[
  {sourceId:"one",kind:"paragraph",runs:[{text:"MIRA EXAMPLE",bold:true}]},
  {sourceId:"two",kind:"paragraph",runs:[{text:"Platform Engineer"}]},
  {sourceId:"three",kind:"paragraph",runs:[{text:"Fictional contact"}]},
  {sourceId:"four",kind:"heading",runs:[{text:"Summary",bold:true}]},
  {sourceId:"five",kind:"paragraph",runs:[{text:"Fictional body paragraph"}]},
 ]};
 const staged=stageImport(review),source={evidence:review,sourceTypography:{
  one:{font:"Inter",size:24.787,weight:700,italic:false,letterSpacing:0,topSkip:{distancePt:9.9626,basis:"literal-article-first-display" as const}},
  two:{font:"Inter",size:11.9552,weight:400,italic:false,letterSpacing:0,baselinePitch:{previousSourceId:"one",distancePt:13.9477,basis:"literal-paragraph" as const}},
  three:{font:"Inter",size:9.9626,weight:400,italic:false,letterSpacing:0,lineHeight:1.2,baselinePitch:{previousSourceId:"two",distancePt:13.9477,basis:"literal-paragraph" as const}},
  four:{font:"Inter",size:11.9552,weight:700,italic:false,letterSpacing:0,baselinePitch:{previousSourceId:"three",distancePt:18.929,basis:"literal-section-entry" as const},divider:{color:"#175b83",widthPt:.5479,baselineDistancePt:11.6813}},
  five:{font:"Inter",size:9.9626,weight:400,italic:false,letterSpacing:0,lineHeight:1.2,baselinePitch:{previousSourceId:"four",distancePt:26.8992,basis:"literal-section-exit" as const}},
 },declaredPaper:"Letter" as const,sourceDesign:{font:"Inter",size:9.9626,marginTop:13.208,marginBottom:13.462,marginLeft:15.748,marginRight:15.748}};
 const typography=proposeTexTypography(source,review,staged.provenance,staged.children,"Letter");
 const root=applyTexTypography(staged.children,typography,true),first=root[0],next=root[1],third=root[2],fourth=root[3],fifth=fourth.children![0];
 first.typography={...first.typography,lineHeight:1.0198};next.typography={...next.typography,lineHeight:1.0198,spaceBefore:0};
 third.typography={...third.typography,spaceBefore:3.27};fourth.typography={...fourth.typography,spaceBefore:4.73};fourth.dividerAfter={color:"#175b83",widthPt:.5479,gapPt:7.81};
 const design={paper:"Letter" as const,marginTop:13.208,margin:16,flowPlan:[{mode:"single" as const,blocks:root.map(n=>n.id),newPage:false,topInsetMm:12.165}]};
 const firstOutline={text:first.text,sizePt:24.787,face:{font:"Inter",weight:700,italic:false},ascentPt:18.034,descentPt:0,assetSha256:"7c5ed5655730de337704d3fc94628515cd7e3d8d32368871709bf56ac0397e7a"};
 const nodes=[first,next,third,fourth,fifth],baseline=[55.474,69.422,83.369,102.298,129.197],tops=[34.48,59.75,73.68,90.35,119.1],heights=[25.27,12.18,11.94,22.75,11.955],gaps=[0,0,1.75,4.73,6];
 const metrics:RegionParagraphMetric[]=nodes.map((n,k)=>{
  const t=n.typography!,face={font:t.font!,weight:t.weight!,italic:!!t.italic},ascent=k===0?18:8,descent=k===0?0:2;
  return {id:n.id,segment:0,region:"main",top:tops[k],height:heights[k],baseline:baseline[k],lastBaseline:baseline[k],marginBefore:gaps[k],lines:1,lineCount:1,size:t.size!,lineHeight:t.size!*(t.lineHeight??1.18),sizePt:t.size!,singleLine:true,inkAscentPt:ascent,inkDescentPt:descent,inkFace:face,left:44.64,nativeAuthoredInk:[{part:"body",text:n.text,face,sizePt:t.size!,ascentPt:ascent,descentPt:descent}]};
 });
 const input:TexMeasuredInput={source,review,refs:staged.provenance,proofChildren:staged.children,children:root,typography,design,firstOutline};
 const witness=proposeTexNativeDisplayBaselines(input,metrics);assert(witness?.authoredFlow);assert.equal(witness.authoredFlow.rows.length,3);
 assert.equal(witness.authoredFlow.rows[2].sourcePitchPt,26.8992);
 assert.equal(applicableNativeDisplayBaselines({children:root,design:{...design,nativeDisplayBaselines:witness}}),witness);
 const wrong=structuredClone(metrics);wrong[2].nativeAuthoredInk![0].face.font="Noto Sans";
 assert.equal(proposeTexNativeDisplayBaselines(input,wrong)?.authoredFlow,undefined);
 const changed=structuredClone(metrics);changed[4].baseline+=2;
 assert.equal(proposeTexNativeDisplayBaselines(input,changed)?.authoredFlow,undefined);
 const stale=structuredClone(root);stale[3].children![0].text="Changed";
 assert.equal(applicableNativeDisplayBaselines({children:stale,design:{...design,nativeDisplayBaselines:witness}}),undefined);
});

test('literal subsequent-page contiguous source boundary review uses actual loaded ink and stops on unsupported row',async()=>{
 const {proposeNativeAuthoredRegions}=await import('./tex-measured-spacing.ts');
 const {applicableNativeAuthoredRegions}=await import('../packages/domain/flow-layout.ts');
 const font='Noto Sans',alias='Noto Sans (2.004)',size=9.9626;
 const review:ImportEvidence={format:'latex',rows:[{sourceId:'first',kind:'paragraph',runs:[{text:'First page'}]},{sourceId:'heading',kind:'heading',runs:[{text:'Experience',bold:true}]},{sourceId:'a',kind:'paragraph',runs:[{text:'Fictional evidence'}]},{sourceId:'b',kind:'paragraph',runs:[{text:'Second evidence'}]},{sourceId:'c',kind:'paragraph',runs:[{text:'Decorated',underline:true}]}]};
 const staged=stageImport(review),source={evidence:review,declaredPaper:'A4' as const,sourceTypography:{first:{font,size,weight:400,letterSpacing:0,lineHeight:1.2},heading:{font,size:11.9552,weight:700,letterSpacing:0,divider:{color:'#175b83',widthPt:.5479,baselineDistancePt:11.6813}},a:{font,size,weight:400,letterSpacing:0,lineHeight:1.2,baselinePitch:{previousSourceId:'heading',distancePt:26.8992,basis:'literal-section-exit' as const}},b:{font,size,weight:400,letterSpacing:0,lineHeight:1.2,baselinePitch:{previousSourceId:'a',distancePt:13.9477,basis:'literal-paragraph' as const}},c:{font,size,weight:400,letterSpacing:0,lineHeight:1.2,baselinePitch:{previousSourceId:'b',distancePt:13.9477,basis:'literal-paragraph' as const}}}};
 const {applyExplicitTexHistoricalVersion}=await import('./historical-font-review.ts');const typography=applyExplicitTexHistoricalVersion(proposeTexTypography(source,review,staged.provenance,staged.children,'A4'),alias);const nodes=applyTexTypography(staged.children,typography,true);const heading=nodes[1];heading.dividerAfter={color:'#175b83',widthPt:.5479,gapPt:8.56}; const [a,b,c]=heading.children!;a.typography={...a.typography,spaceBefore:5.96};b.typography={...b.typography,spaceBefore:2};
 const design={paper:'A4' as const,flowPlan:[{mode:'single' as const,blocks:[nodes[0].id],newPage:false},{mode:'single' as const,blocks:[heading.id],newPage:true}]};
 const ordered=[nodes[0],heading,a,b,c],baselines=[50,50,76.8992,90.8469,104.7946],tops=[40,40,72,85.95512,99.91024],heights=[11.95512,26.04,11.95512,11.95512,11.95512],gaps=[0,0,5.96,2,2];
 const metrics:import('./Preview.tsx').RegionParagraphMetric[]=ordered.map((n,k)=>{const t=n.typography!,face={font:t.font!,weight:t.weight!,italic:false};return {id:n.id,segment:k?1:0,region:'main',lines:1,lineCount:1,top:tops[k],height:heights[k],marginBefore:gaps[k],baseline:baselines[k],lastBaseline:baselines[k],size:t.size!,sizePt:t.size!,lineHeight:t.size!*(t.lineHeight??1.18),singleLine:true,left:45,nativeAuthoredInk:[{part:'body',text:n.text,face,sizePt:t.size!,ascentPt:7.5,descentPt:2.2}]};});
 const i:TexMeasuredInput={source,review,refs:staged.provenance,proofChildren:staged.children,children:nodes,typography,design,approvedHistoricalAlias:alias};
 assert.equal(proposeNativeAuthoredRegions({...i,approvedHistoricalAlias:undefined},metrics),undefined);
 const witness=proposeNativeAuthoredRegions(i,metrics);assert(witness);assert.deepEqual(witness.groups[0].rows.map(r=>r.blockId),[a.id,b.id]);
 const reviewed={children:nodes,design:{...design,nativeAuthoredRegions:witness}};assert(applicableNativeAuthoredRegions(reviewed));
 const stale=structuredClone(reviewed);stale.children[1].children![0].text+=' changed';assert.equal(applicableNativeAuthoredRegions(stale),undefined);
 const wrong=structuredClone(metrics);wrong[1].nativeAuthoredInk![0].face.font='Inter';assert.equal(proposeNativeAuthoredRegions(i,wrong),undefined);
 const gap=structuredClone(metrics);gap[3].baseline+=2;assert.equal(proposeNativeAuthoredRegions(i,gap),undefined);
});
