import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
import {loadNativeAdvanceFace} from "./native-advance.ts";
import {modelAdoptedTexFirstpass} from "./tex-firstpass-glue.ts";
const text="Introduced a budget variance library with clear definitions, source lineage and exception routing for every reported metric.";
const fetcher=async (path:string)=>new Response(readFileSync(new URL("../../public"+path,import.meta.url)));
test("unique no-hyphen first-pass model independently reproduces authored class glue and lexical grouping, not desired break",async()=>{
 const face=await loadNativeAdvanceFace({family:"Noto Sans (2.004)",weight:400,italic:false},fetcher);assert(face);
 const width=338.1166133900788,model=modelAdoptedTexFirstpass(text,9.9626,width,face);assert(model);
 assert.deepEqual(model.lineEnds,[10,17]);assert.equal(model.cost,5284);
 assert.equal(model.runs.map(r=>r.text).join(""),text);
 const gaps=model.runs.filter(r=>r.spacePt!==undefined).map(r=>r.spacePt!);assert(gaps.length===9);
 assert(gaps.every((p,i)=>Math.abs(p-(i===7?2.0002:1.8527))<.005));
 for(const bad of [
  "Designed a reconciliation service-level agreement that reduced month-end review delays from four days to two in the fictional pilot.",
  "Oversaw reporting operations across six fictional product groups and established a weekly review rhythm for data completeness, variance explanations and action owners.",
  "Improved evidence quality through formula checks, named data owners and independent peer review before distribution."
 ])assert.equal(modelAdoptedTexFirstpass(bad,9.9626,width,face),undefined);
 assert.equal(modelAdoptedTexFirstpass(text,9.9626,99,face),undefined);
 assert.equal(modelAdoptedTexFirstpass(text.replace("budget","a~budget"),9.9626,width,face),undefined);
 const current=await loadNativeAdvanceFace({family:"Noto Sans",weight:400,italic:false},fetcher);if(current)assert.equal(modelAdoptedTexFirstpass(text,9.9626,width,current),undefined);
});
