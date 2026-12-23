import test from "node:test";
import assert from "node:assert/strict";
import type {PdfFontEvidence} from "./pdf-font-review.ts";
import {stageImport} from "../server/import-evidence.ts";
import {attachPdfContinuation,proposePdfContinuations} from "./pdf-continuation-review.ts";
import {exactPdfWordAdvances,proposePdfJustification,applyPdfJustification} from "./pdf-word-spacing-review.ts";
const fields=["First source line with adjusted visible word spaces","next source line with natural spacing.","Another source line with independent widened word spaces","last source line with natural spacing."];
function source(widen=true):PdfFontEvidence{
 const rows=fields.map((text,i)=>({sourceId:"r"+i,page:1,kind:"paragraph" as const,runs:[{text}],observedFont:"NotoSans-Regular"}));
 const geometry=rows.map((r,i)=>({sourceId:r.sourceId,bbox:[40,30+i*12,i%2?260:550,40+i*12] as [number,number,number,number],measuredSizePt:10}));
 return {evidence:{format:"pdf",rows},pages:[{page:1,widthPt:595,heightPt:842,rotation:0,rows:geometry}],warnings:[],
   observedFaceNames:Object.fromEntries(rows.map(r=>[r.sourceId,"NotoSans-Regular"])),visualEvidence:{pages:[],rows:Object.fromEntries(rows.map((r,i)=>[r.sourceId,[{text:fields[i],bbox:geometry[i].bbox,start:0,end:fields[i].length,sizePt:10,faceName:"NotoSans-Regular",wordAdvances:Array.from(fields[i].matchAll(/ /g),m=>({offset:m.index!,em:widen&&i%2===0?.45:.26}))}]]))}};
}
function check(s:PdfFontEvidence){
 let review=s.evidence;const pairs=proposePdfContinuations(s,review);for(const p of pairs)review=attachPdfContinuation(s,review,p) as typeof review;
 const stage=stageImport(review);for(const n of stage.children)n.typography={font:"Noto Sans",size:10,weight:400,italic:false};
 return {stage,pairs,review,proposal:proposePdfJustification(s,review,stage.provenance,stage.children,pairs)};
}
test("exact adjusted word advances + shorter natural final line and repeated full region edge prove reviewed justification",()=>{
 const s=source();assert.equal(exactPdfWordAdvances(s,"r0")?.medianEm,.45);
 const {stage,proposal}=check(s);
 assert.equal(proposal.length,2);assert.equal(proposal[0].firstSpaceEm,.45);assert.equal(proposal[0].lastSpaceEm,.26);
 assert.equal(applyPdfJustification(stage.children,proposal)[0].typography?.align,"justify");
 assert.equal(stage.children[0].typography?.align,undefined);
});
test("ragged natural text, missing whitespace witness, altered source edges and unverified staged typography suppress justification",()=>{
 assert.equal(check(source(false)).proposal.length,0);
 const missing=source();missing.visualEvidence!.rows.r0[0].wordAdvances!.pop();assert.equal(exactPdfWordAdvances(missing,"r0"),undefined);assert.equal(check(missing).proposal.length,0);
 const bad=source();bad.pages[0].rows[2].bbox[2]=535;assert.equal(check(bad).proposal.length,0);
 const s=source(),{stage,review,pairs}=check(s);stage.children[0].typography!.font="Inter";
 assert.equal(proposePdfJustification(s,review,stage.provenance,stage.children,pairs).length,1);
});

test("concentrated majority adjustment accepts one independently measured sentence-space outlier without inferring a single-gap pattern",()=>{
 const s=source(),r0=s.visualEvidence!.rows.r0[0].wordAdvances!,r2=s.visualEvidence!.rows.r2[0].wordAdvances!;
 r0[2].em=.57;r2[3].em=.56;
 const proof=exactPdfWordAdvances(s,"r0");assert.ok(proof);
 assert.deepEqual(proof.valuesEm,r0.map(g=>g.em));
 assert.equal(check(s).proposal.length,2);
 // Both compressed and expanded full lines are possible under justification.
 const compressed=source();for(const key of ["r0","r2"]){const gaps=compressed.visualEvidence!.rows[key][0].wordAdvances!;for(const g of gaps)g.em=.20;gaps[2].em=.29;}
 assert.equal(check(compressed).proposal.length,2);
});

test("robust concentrated-gap proof rejects single outlier, half-shifted, dispersed, nonuniform final and missing independent corroboration",()=>{
 const variants=[
  (s:PdfFontEvidence)=>{for(const key of ["r0","r2"]){const gaps=s.visualEvidence!.rows[key][0].wordAdvances!;for(const g of gaps)g.em=.26;gaps[0].em=.57;}},
  (s:PdfFontEvidence)=>{for(const key of ["r0","r2"]){const gaps=s.visualEvidence!.rows[key][0].wordAdvances!;gaps.forEach((g,i)=>g.em=i<Math.ceil(gaps.length/2)?.45:.26);}},
  (s:PdfFontEvidence)=>{for(const key of ["r0","r2"]){const gaps=s.visualEvidence!.rows[key][0].wordAdvances!;gaps.forEach((g,i)=>g.em=.33+i*.035);}},
  (s:PdfFontEvidence)=>{for(const key of ["r1","r3"])s.visualEvidence!.rows[key][0].wordAdvances![0].em=.29;},
  (s:PdfFontEvidence)=>{s.visualEvidence!.rows.r2[0].wordAdvances!.pop();},
  (s:PdfFontEvidence)=>{for(const g of s.visualEvidence!.rows.r2[0].wordAdvances!)g.em=.26;},
 ];
 for(const change of variants){const s=source();change(s);assert.deepEqual(check(s).proposal,[]);}
});
