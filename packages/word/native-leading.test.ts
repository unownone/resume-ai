import {test} from "node:test";
import assert from "node:assert/strict";
import {nativeBodyRelativeLeading,nativeDisplayGeometry,nativeDisplayRow,reviewedNativeDisplayLeading} from "./native-leading.ts";
import type {NativeDisplayRow} from "./native-leading.ts";

const first:NativeDisplayRow={text:"JORDAN EXAMPLE",family:"Raleway",weight:700,italic:false,sizePt:24.787050247192383};
const next:NativeDisplayRow={text:"Senior Financial Operations Lead",family:"Noto Sans",weight:400,italic:false,sizePt:14.346199989318848};
const proof={baseTopInsetMm:14,sourceFirstBaselinePt:57.40802001953125,sourceNextBaselinePt:71.35601806640625};

test("native editable relative leading is derived from exact pinned face and source baselines",()=>{
 assert.equal(nativeDisplayGeometry(first)?.ascent,23.5);
 assert.ok(Math.abs(nativeDisplayGeometry(first)!.descent-5.85)<1e-9);
 assert.ok(Math.abs(nativeDisplayGeometry(next)!.ascent-15.5005)<1e-9);
 assert.deepEqual(reviewedNativeDisplayLeading(proof,first,next,510,0),{first:181,next:148});
});

test("unknown face, unsupported glyphs and near wrapping fail closed",()=>{
 assert.equal(reviewedNativeDisplayLeading(proof,{...first,family:"Unknown family"},next,510,0),undefined);
 assert.equal(reviewedNativeDisplayLeading(proof,{...first,text:"JORDAN\nEXAMPLE"},next,510,0),undefined);
 assert.equal(reviewedNativeDisplayLeading(proof,{...first,text:"JORDAN ÉXAMPLE"},next,510,0),undefined);
 assert.equal(reviewedNativeDisplayLeading(proof,first,next,230,0),undefined);
});

test("unsafe glyph overlap and row geometry do not produce compact relative spacing",()=>{
 assert.equal(reviewedNativeDisplayLeading({...proof,sourceNextBaselinePt:66},first,next,510,0),undefined);
 assert.equal(reviewedNativeDisplayLeading({...proof,sourceFirstBaselinePt:42},first,next,510,0),undefined);
 assert.equal(reviewedNativeDisplayLeading(proof,first,{...next,sizePt:23},510,0),undefined);
 assert.equal(reviewedNativeDisplayLeading(proof,first,next,510,NaN),undefined);
});

test("known spacing is included in native prediction instead of silently erased",()=>{
 const spaced=reviewedNativeDisplayLeading({...proof,sourceNextBaselinePt:proof.sourceNextBaselinePt+2},first,next,510,2);
 assert.deepEqual(spaced,{first:181,next:148});
});

test("native row projection accepts only explicit uniform single-face leaves",()=>{
 const node={id:"one",type:"paragraph" as const,text:first.text,typography:{font:first.family,size:first.sizePt,weight:first.weight,lineHeight:1}};
 assert.deepEqual(nativeDisplayRow(node,{}),{...first,trackingPt:undefined});
 assert.equal(nativeDisplayRow({...node,richText:[{text:first.text,href:"https://example.test"}]},{}),undefined);
 assert.equal(nativeDisplayRow({...node,richText:[{text:first.text,sizePt:20}]},{}),undefined);
 assert.equal(nativeDisplayRow({...node,richText:[{text:first.text,bold:true}]},{typography:{emphasisFont:"Inter"}}),undefined);
 assert.equal(nativeDisplayRow({...node,typography:{...node.typography,underline:true}},{}),undefined);
});

test("native reviewed body pitch honors explicit physical leading on homogeneous safe glyphs",()=>{
 const row:NativeDisplayRow={family:"Noto Sans",weight:400,italic:false,sizePt:9.9626,text:"Introduced a budget variance library with clear definitions, source lineage and exception routing for every reported metric. •"};
 assert.equal(nativeBodyRelativeLeading(row,1.2),211);
 assert.equal(nativeBodyRelativeLeading({...row,text:"文字"},1.2),undefined);
 assert.equal(nativeBodyRelativeLeading({...row,family:"Unsupported font"},1.2),undefined);
 assert.equal(nativeBodyRelativeLeading({...row,text:"Týpography"},1.2),undefined);
 assert.equal(nativeBodyRelativeLeading(row,1.4),undefined);
 assert.equal(nativeBodyRelativeLeading(row,1.0),undefined);
});
