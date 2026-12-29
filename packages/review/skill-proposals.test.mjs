import test from "node:test";
import assert from "node:assert/strict";
import {skillProposals} from "./skill-proposals.ts";
const span=(quote,start=4)=>({blockId:"fixture",start,end:start+quote.length,quote});
const dim=(...evidence)=>({state:"complete",rating:3,evidence});
const review=(...dimensions)=>({status:"complete",quality:{dimensions},match:{dimensions:[dim(span("Python"))]}});
test("skill proposals use only exact quoted resume ranges, never a job requirement or a related skill",()=>{
 const source=span("Built a shared library of accessible forms");
 const r=review(dim(source,span("Accessibility"),span("TypeScript and JavaScript")));
 const before=structuredClone(r);
 assert.deepEqual(skillProposals(r).map(p=>p.label),["Accessibility","TypeScript","JavaScript"]);
 assert.deepEqual(skillProposals(r)[0].span,source);
 assert.deepEqual(r,before);
 assert.deepEqual(skillProposals(review(dim(span("MySQL and Java")))),[]);
});
test("unknown, unsupported, incomplete, malformed and negative mentions fail closed",()=>{
 const d=dim(span("TypeScript"));
 for(const x of [{...d,state:"ambiguous"},{...d,rating:0},dim(span("No Python required")),dim({...span("SQL"),end:99}),dim(span("FigmaPro"))])
   assert.deepEqual(skillProposals(review(x)),[]);
 assert.deepEqual(skillProposals({...review(d),status:"incomplete"}),[]);
});
