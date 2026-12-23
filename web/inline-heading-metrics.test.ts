import {test} from "node:test";
import assert from "node:assert/strict";
import {verifiedInlineHeadingMetric,sharesInlineHeadingBaseline} from "./inline-heading-metrics.ts";
const body={id:"body",top:80,height:25,marginBefore:0,baseline:90,lastBaseline:99,lineCount:2};
const head={id:"heading",top:88,bottom:105,baseline:99,left:145,bodyRight:142,inkAscentPt:10,inkDescentPt:2,sizePt:12,lineHeightPt:14};
test("same actual terminal baseline gives inline semantic heading physical bottom, not phantom row",()=>{
 const m=verifiedInlineHeadingMetric(body,head);assert(m);
 assert.equal(m.inlineHeadingOf,"body");assert.equal(m.top+m.height,105);assert.equal(m.lastBaseline,99);
 assert(sharesInlineHeadingBaseline(body,m));assert(!sharesInlineHeadingBaseline({...body,id:"other"},m));
});
test("wrapped, overlapping, different or phantom physical endpoints fail closed",()=>{
 for(const change of [{baseline:100},{left:140},{bottom:106},{id:"body"},{top:101}])assert.equal(verifiedInlineHeadingMetric(body,{...head,...change}),undefined);
 assert.equal(verifiedInlineHeadingMetric({...body,lastBaseline:undefined},head),undefined);
 const m=verifiedInlineHeadingMetric(body,head)!;assert(!sharesInlineHeadingBaseline(body,{...m,lineCount:2}));
});
