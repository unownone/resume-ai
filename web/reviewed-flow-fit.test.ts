import { test } from "node:test";
import assert from "node:assert/strict";
import { fitsReviewedFlow } from "./reviewed-flow-fit.ts";
test("reviewed region only fits complete bounded natural flow", () => {
  assert.equal(fitsReviewedFlow(90,100),true);
  assert.equal(fitsReviewedFlow(100,100),true);
  assert.equal(fitsReviewedFlow(100.1,100),false);
  for (const [used,available] of [[NaN,100],[Infinity,100],[-1,100],[100,NaN],[0,0]]) {
    assert.equal(fitsReviewedFlow(used,available),false);
  }
});
