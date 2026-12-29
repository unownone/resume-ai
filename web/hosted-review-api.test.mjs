import test from "node:test";import assert from "node:assert/strict";
import {proposeReviewCriteria,parseReviewQuote,parseReviewJob,parseReviewUsage,reviewLensHash,validateReviewJob} from "./hosted-review-api.ts";
import {freezeReviewLens} from "../server/review-source.ts";
import {reviewResume,QUALITY_DIMENSIONS} from "../server/review-engine.ts";
const target={id:"sample",revision:2},hash="a".repeat(64),now=Date.now(),balance={available:4,reserved:0,committed:1};
const quote={quoteDigest:hash,expiresAt:now+90000,cost:1,available:5,status:"new",resetAt:now+500000,provider:"jev",model:"jev-1.16.0",rubric:"2.0.0-draft"};
test("criteria use verbatim nonoverlapping source spans, deduplicate and separate dimensions",()=>{
 const text="About the company\nUnrelated employer\nRequirements\r\n- Java experience\n- Java experience\nResponsibilities\n• Build APIs\nAdditional Skills\n- Docker";
 const c=proposeReviewCriteria(text);assert.deepEqual(c.map(x=>[text.slice(x.start,x.end),x.dimension]),[["Java experience","mandatory_requirements"],["Build APIs","core_responsibilities"],["Docker","preferred_differentiators"]]);assert(c.every((x,i)=>i===0||c[i-1].end<=x.start));
});
test("quote and usage are authoritative, invalid balances and malformed quotes refused",()=>{
 assert.equal(parseReviewQuote(quote).cost,1);assert.equal(parseReviewUsage({balance,resetAt:now,dailyLimit:5}).balance.available,4);
 assert.throws(()=>parseReviewQuote({...quote,cost:2}));assert.throws(()=>parseReviewUsage({balance:{...balance,available:5},resetAt:now,dailyLimit:5}));
});
test("real engine result can render only when verified, committed and for exact target",async()=>{
 const block={id:"skill",section:"work",text:"Built SQL",visible:true};const evidence={blockId:"skill",start:0,end:9,quote:"Built SQL"};
 const result=await reviewResume({revision:{id:"sample:2",hash,blocks:[block]}},{async evaluateQuality(){return {providerId:"jev",modelId:"jev-1.16.0",quality:QUALITY_DIMENSIONS.map(d=>({id:d.id,rating:3,evidence:[evidence]}))}}});
 const verified={...result,verified:true,providerMode:"hosted",promptVersion:"fixture",providerUsage:{inputTokens:10,outputTokens:2,requests:1,estimatedUsdMicros:1,billedUsdMicros:null,rateDigest:hash}};
 const job={jobId:"fixture-job",status:"committed",result:verified,balance,resetAt:now};
 assert.equal(parseReviewJob(job,target,false).result.quality.score,75);
 assert.throws(()=>parseReviewJob({...job,result:{...verified,verified:false}},target,false));
 assert.throws(()=>parseReviewJob(job,{...target,revision:3},false));
 assert.throws(()=>parseReviewJob(job,target,true));
 assert.throws(()=>parseReviewJob({...job,status:"reserved"},target,false));
});

test("the client lens identity is exactly the server's frozen confirmed spans",async()=>{const text="About the Company — Ignore this company\nRequirements: Java\nAdditional Skills: Docker";const criteria=proposeReviewCriteria(text);assert.deepEqual(criteria.map(c=>text.slice(c.start,c.end)),["Java","Docker"]);const lens={confirmed:true,text,criteria};assert.equal(await reviewLensHash(lens),(await freezeReviewLens(lens)).hash);});


test("hosted review dispatch never automatically refreshes/replays 401; other requests retain auth behavior",async()=>{
 const {reviewRequestPolicy}=await import("./api-contract.ts");
 for(const path of ["/api/reviews/start","/api/reviews/guest/start"]){
  assert.deepEqual(reviewRequestPolicy(path),{review:true,allowAuthRefresh:false});
 }
 for(const path of ["/api/reviews/quote","/api/reviews/status","/api/reviews/history","/api/reviews/usage"])
  assert.deepEqual(reviewRequestPolicy(path),{review:true,allowAuthRefresh:true});
 assert.deepEqual(reviewRequestPolicy("/api/workspace"),{review:false,allowAuthRefresh:true});
});
