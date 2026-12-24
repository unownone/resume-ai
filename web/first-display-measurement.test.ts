import {test} from "node:test";
import assert from "node:assert/strict";
import {refineFirstDisplayBox} from "./first-display-measurement.ts";
import type {RegionParagraphMetric} from "./Preview.tsx";
import type {FirstDisplayBox} from "../packages/domain/flow-layout.ts";
const token:FirstDisplayBox={firstId:"first",nextId:"next",firstSha256:"a".repeat(64),nextSha256:"b".repeat(64),geometrySha256:"c".repeat(64),normalHeightPt:24.7852,heightPt:21.1108,baseTopInsetMm:12.84,compensatedTopInsetMm:13.4881,sourceFirstBaselinePt:57.408,sourceNextBaselinePt:71.356};
const m=(id:string,top:number,height:number,baseline:number,size:number,inkAscentPt:number,inkDescentPt:number,font:string,weight:number):RegionParagraphMetric=>({id,segment:0,region:"lead",lines:1,lineCount:1,height,top,baseline,size,lineHeight:height,marginBefore:0,left:42.515625,inkAscentPt,inkDescentPt,inkFace:{font,weight,italic:false}});
const normal=[m("first",36.38671875,24.78515625,57.38671875,24.7871,18,0,"Raleway",700),m("next",61.171875,14.34375,73.171875,14.3462,11.25,3.75,"Noto Sans",400)];
const provisional=[m("first",38.2265625,21.10546875,56.9765625,24.7871,18,0,"Raleway",700),m("next",59.33203125,14.34375,71.33203125,14.3462,11.25,3.75,"Noto Sans",400)];
test("actual compact baseline quantization corrects only the independently measured source offsets",()=>{
 const out=refineFirstDisplayBox(token,token,normal,provisional);assert(out);
 assert.equal(out.heightPt,20.7033);assert.equal(out.compensatedTopInsetMm,13.6403);
 assert.equal(out.sourceFirstBaselinePt,token.sourceFirstBaselinePt);assert.equal(out.sourceNextBaselinePt,token.sourceNextBaselinePt);
 const final=[{...provisional[0],height:out.heightPt,lineHeight:out.heightPt,top:38.658,baseline:57.408},{...provisional[1],top:38.658+out.heightPt,baseline:71.356}];
 assert.deepEqual(refineFirstDisplayBox(token,out,normal,final),out);
});
test("changed font, overlap, wrap, invalid source and out-of-bound offsets cannot gain correction",()=>{
 for(const changed of [
  [{...provisional[0],lines:2},provisional[1]],
  [{...provisional[0],inkFace:{font:"Inter",weight:700,italic:false}},provisional[1]],
  [{...provisional[0],inkDescentPt:10},provisional[1]],
  [{...provisional[0],baseline:55},provisional[1]],
  [provisional[0],{...provisional[1],top:70}],
  [provisional[1]]
 ])assert.equal(refineFirstDisplayBox(token,token,normal,changed),undefined);
 assert.equal(refineFirstDisplayBox(token,{...token,firstSha256:"d".repeat(64)},normal,provisional),undefined);
 assert.equal(refineFirstDisplayBox(token,{...token,compensatedTopInsetMm:15},normal,provisional),undefined);
});
