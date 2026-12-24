import assert from "node:assert/strict";
import test from "node:test";
import {sourceTextVector} from "./source-text-vector-model.ts";
import type {MeasuredJoinedWordLines} from "./pdf-joined-blank-review.ts";
const text="ordinary source text";
const measured:MeasuredJoinedWordLines={text,face:{font:"Noto Sans (2.004)",weight:400,italic:false},sizePt:10,lines:[{start:0,end:15,words:[{text:"ordinary",start:0,end:8,leftPt:30,rightPt:65},{text:"source",start:9,end:15,leftPt:68,rightPt:95}]},{start:16,end:20,words:[{text:"text",start:16,end:20,leftPt:30,rightPt:45}]}]};
const metric={baseline:50,lastBaseline:62,lineCount:2},box={left:40,top:55,width:500,height:34},paper={left:0,top:0};
test("project existing exact source lines as actual editable vector text without any target positions",()=>{
 const result=sourceTextVector(text,measured,metric,box,paper,[15,20]);
 assert(result);assert.equal(result.text,text);assert.equal(result.words.length,3);assert.equal(result.words[0].x,0);assert(Math.abs(result.words[2].y-result.words[0].y-16)<1e-9);
});
test("reject stale wrapping, mismatched text, off-paper geometry or invalid baseline",()=>{
 assert.equal(sourceTextVector(text,measured,metric,box,paper,[14,20]),undefined);
 assert.equal(sourceTextVector("edited",measured,metric,box,paper,[15,20]),undefined);
 assert.equal(sourceTextVector(text,measured,{...metric,lineCount:1},box,paper,[15,20]),undefined);
 assert.equal(sourceTextVector(text,measured,metric,{...box,width:20},paper,[15,20]),undefined);
 assert.equal(sourceTextVector(text,measured,{...metric,baseline:NaN},box,paper,[15,20]),undefined);
});
