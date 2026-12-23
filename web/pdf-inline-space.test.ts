import test from "node:test";
import assert from "node:assert/strict";
import {groupFixedSpaceInkLinks} from "./pdf-inline-space.ts";
const href="https://example.test/details";
test("fixed linked space stays inside one measured contiguous annotation, with exact literal text",()=>{
 const line=[{text:"Project",href},{text:" ",href,fixedSpace:true},{text:"portfolio",href},{text:" and text"}];
 assert.deepEqual(groupFixedSpaceInkLinks(line),[{items:line.slice(0,3),href},{items:line.slice(3)}]);
});
test("split or cross-target fixed whitespace never yields a whitespace-only link",()=>{
 const gap={text:" ",href,fixedSpace:true};
 for(const line of [[gap],[gap,{text:"Portfolio",href}],[{text:"Text",href},gap],[{text:"Text",href},gap,{text:"Portfolio",href:"https://another.test"}]]){
  const group=groupFixedSpaceInkLinks(line).find(g=>g.items.includes(gap));assert(group);assert.equal(group.href,undefined);
 }
});
test("line-edge gap stays unlinked while an internal measured gap preserves its label",()=>{
 const gap={text:" ",href,fixedSpace:true},internal={...gap},line=[gap,{text:"A",href},internal,{text:"B",href}];
 assert.deepEqual(groupFixedSpaceInkLinks(line),[{items:[gap]},{items:line.slice(1),href}]);
});
