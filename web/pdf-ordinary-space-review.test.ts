import {test} from "node:test";import assert from "node:assert/strict";
import type {PdfFontEvidence} from "./pdf-font-review.ts";
import {provePdfOrdinarySpaces,type NaturalWordMeasurement} from "./pdf-ordinary-space-review.ts";
const texts=["One two three four five six seven","Eight nine ten eleven twelve thirteen fourteen"];
const face={font:"Noto Sans",weight:400,italic:false};
function data(){
 const rows=texts.map((text,i)=>({sourceId:"r"+i,page:1,kind:"paragraph" as const,runs:[{text}],observedFont:"NotoSans-Regular"}));
 const geo=rows.map((r,i)=>({sourceId:r.sourceId,bbox:[40,30+i*12,138.44,40+i*12] as [number,number,number,number],measuredSizePt:10}));
 const source:PdfFontEvidence={evidence:{format:"pdf",rows},pages:[{page:1,widthPt:595,heightPt:842,rotation:0,rows:geo}],warnings:[],
  observedFaceNames:{r0:"NotoSans-Regular",r1:"NotoSans-Regular"},visualEvidence:{pages:[],rows:Object.fromEntries(rows.map((r,i)=>[r.sourceId,[{text:texts[i],bbox:geo[i].bbox,start:0,end:texts[i].length,sizePt:10,faceName:"NotoSans-Regular",wordAdvances:Array.from(texts[i].matchAll(/ /g),m=>({offset:m.index!,em:.234}))}]]))}};
 const measures:NaturalWordMeasurement[]=rows.map((r,i)=>({sourceId:r.sourceId,text:texts[i],face,sizePt:10,naturalWidthPt:100,naturalSpacePt:2.6}));
 return {source,measures};
}
test("complete uniform spaces and independent whole line width support only bounded corroborated adjustment",()=>{
 const {source,measures}=data();const proof=provePdfOrdinarySpaces(source,source.evidence,measures);assert.equal(proof.length,2);
 assert.equal(proof[0].wordSpacingPt,-.26);assert.equal(proof[0].count,6);
});
test("sentence gap, natural spaces, wrong width/face or edited row never proposes a uniform adjustment",()=>{
 const {source,measures}=data();source.visualEvidence!.rows.r0[0].wordAdvances![2].em=.338;
 assert.deepEqual(provePdfOrdinarySpaces(source,source.evidence,measures),[]);
 const x=data();x.measures[0].naturalWidthPt=101;
 assert.deepEqual(provePdfOrdinarySpaces(x.source,x.source.evidence,x.measures),[]);
 const y=data();for(const row of Object.values(y.source.visualEvidence!.rows))for(const gap of row[0].wordAdvances!)gap.em=.26;
 assert.deepEqual(provePdfOrdinarySpaces(y.source,y.source.evidence,y.measures),[]);
});
