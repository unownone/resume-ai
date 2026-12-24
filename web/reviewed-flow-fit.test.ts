import { test } from "node:test";
import assert from "node:assert/strict";
import { fitsReviewedFlow, reviewedColumnGridStyle, matchesReviewedColumnGeometry } from "./reviewed-flow-fit.ts";
test("reviewed region only fits complete bounded natural flow", () => {
  assert.equal(fitsReviewedFlow(90,100),true);
  assert.equal(fitsReviewedFlow(100,100),true);
  assert.equal(fitsReviewedFlow(100.1,100),false);
  for (const [used,available] of [[NaN,100],[Infinity,100],[-1,100],[100,NaN],[0,0]]) {
    assert.equal(fitsReviewedFlow(used,available),false);
  }
});

test("physical column end inset changes the right start without shrinking either track or the lead",()=>{
 const plain={leftFraction:.3,gutterPt:24},reviewed={...plain,gutterPt:21.4,rightEndInsetPt:2.6};
 assert.deepEqual(reviewedColumnGridStyle(plain),{"--tracks":"minmax(0,0.3fr) minmax(0,0.7fr)","--reviewed-gutter":"32px"});
 const actual=reviewedColumnGridStyle(reviewed);assert(Math.abs(parseFloat(actual["--reviewed-right-end-inset"]!)*.75-2.6)<1e-9);
 const body={left:35,right:535},lead={...body},left={left:35,right:177.8},right={left:199.2,right:532.4};
 assert(matchesReviewedColumnGeometry(reviewed,body,lead,left,right));
 assert(matchesReviewedColumnGeometry(plain,body,lead,left,{left:201.8,right:535}));
 assert(!matchesReviewedColumnGeometry(reviewed,body,{...lead,right:532.4},left,right));
 assert(!matchesReviewedColumnGeometry(reviewed,body,lead,{...left,right:177},right));
 assert(!matchesReviewedColumnGeometry(reviewed,body,lead,left,{...right,right:535}));
 assert(!matchesReviewedColumnGeometry({...reviewed,rightEndInsetPt:9},body,lead,left,right));
 assert(!matchesReviewedColumnGeometry({...reviewed,rightEndInsetPt:NaN},body,lead,left,right));
});
