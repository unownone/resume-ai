import {test} from "node:test";
import assert from "node:assert/strict";
import {nativeFirstDisplayBox} from "./display-linebox.ts";
const source={baseTopInsetMm:13,sourceFirstBaselinePt:57,sourceNextBaselinePt:71};
const first={height:21,depth:5},next={height:10.5,depth:3.6};
test("native strut reproduces independently reviewed first and next physical baseline minima",()=>{
 const b=nativeFirstDisplayBox(source,first,next,.5);
 assert(b);
 assert(Math.abs(source.baseTopInsetMm*72/25.4+b.height-source.sourceFirstBaselinePt)<1e-8);
 assert(Math.abs(source.sourceFirstBaselinePt+b.depth+.5+next.height-source.sourceNextBaselinePt)<1e-8);
 assert(b.depth>=0);
});
test("no negative dimensions, excessive compression, missing native metrics, or unproven gap",()=>{
 assert.equal(nativeFirstDisplayBox(source,first,next,5),undefined);
 assert.equal(nativeFirstDisplayBox({...source,sourceFirstBaselinePt:39},first,next,.5),undefined);
 assert.equal(nativeFirstDisplayBox({...source,sourceNextBaselinePt:64},first,next,.5),undefined);
 assert.equal(nativeFirstDisplayBox(source,undefined,next,.5),undefined);
 assert.equal(nativeFirstDisplayBox(source,first,next,-.5),undefined);
 assert.equal(nativeFirstDisplayBox(source,first,next,NaN),undefined);
});
