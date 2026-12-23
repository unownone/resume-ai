import test from "node:test";
import assert from "node:assert/strict";
import {stageImport,type ImportEvidence} from "../server/import-evidence.ts";
import {proposeTexTypography,applyTexTypography} from "./tex-typography-review.ts";
import {proposeTexMeasuredDividers,proposeTexMeasuredGaps,applyTexMeasuredGeometry,type TexMeasuredInput} from "./tex-measured-spacing.ts";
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
