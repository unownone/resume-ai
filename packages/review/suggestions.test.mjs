import {test} from "node:test";
import assert from "node:assert/strict";
import {reviewSuggestions} from "./suggestions.ts";
const a={blockId:"demo",start:0,end:4,quote:"Test"};
const b={blockId:"demo",start:5,end:9,quote:"work"};
const dim=(id,rating,span)=>({id,rating,score:25*rating,state:"complete",evidence:[span]});
const make=(...dimensions)=>({status:"complete",quality:{dimensions}});
test("stable, range-specific advice prioritizes weaker anchors without changing the review",()=>{
 const r=make(dim("evidence_and_outcomes",3,a),dim("clarity_and_prioritization",2,b),dim("structure_and_coherence",3,a));
 const before=structuredClone(r);
 const rows=reviewSuggestions(r);
 assert.deepEqual(rows.map(s=>[s.id,s.span]),[["v1-role",b],["v1-impact",a]]);
 assert.deepEqual(reviewSuggestions(r),rows);
 assert.deepEqual(r,before);
});
test("no prompt for unsupported, unanchored, ambiguous or maximal dimensions",()=>{
 const d=dim("evidence_and_outcomes",3,a);
 for(const candidate of [{...d,rating:4,score:100},{...d,state:"ambiguous"},{...d,id:"unknown"},{...d,evidence:[]},{...d,evidence:[{...a,end:10}]},{...d,score:50}])
   assert.deepEqual(reviewSuggestions(make(candidate)),[]);
 assert.deepEqual(reviewSuggestions({...make(d),status:"incomplete"}),[]);
});
