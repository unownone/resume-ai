import assert from "node:assert/strict";
import test from "node:test";
import {handle} from "./worker.ts";
import {hostedReviewPolicy} from "./review-usage.ts";
const endpoint="https://synthetic.example/api/reviews/capability";
test("public capability requires production, key, runtime gate and unexpired allowance and never accesses DB or provider",async t=>{
 t.mock.method(Date,"now",()=>hostedReviewPolicy.expiresAt-1);
 const DB={batch(){throw Error("DB batch not permitted")},prepare(){throw Error("DB read not permitted")}};
 for(const local of [true,false]){
  const env={DB, FIREBASE_PROJECT:"jobos-staging", HOSTED_REVIEW_ENABLED:"true", TYPESAFE_API_KEY:"fixture-only-key"};
  const response=await handle(new Request(endpoint,{headers:{Cookie:"synthetic-cookie",Authorization:"Bearer synthetic-token"}}),env,local);
  assert.equal(response.status,200);assert.equal(response.headers.get("Cache-Control"),"private, no-store");
  assert.equal(response.headers.has("Set-Cookie"),false);assert.deepEqual(await response.json(),{account:false});
  const prod={...env,FIREBASE_PROJECT:"jobos-509314"};
  for(const [candidate,account] of [[prod,true],[{...prod,HOSTED_REVIEW_ENABLED:"false"},false],[{...prod,TYPESAFE_API_KEY:undefined},false],[{...prod,DB:{prepare:DB.prepare}},false]]){
    assert.deepEqual(await (await handle(new Request(endpoint),candidate,local)).json(),{account});
  }
  assert.equal((await handle(new Request(endpoint,{method:"POST",body:"{}"}),env,local)).status,405);
  assert.equal((await handle(new Request(endpoint+"?snapshot=forbidden"),env,local)).status,400);
 }
 t.mock.method(Date,"now",()=>hostedReviewPolicy.expiresAt);
 assert.deepEqual(await (await handle(new Request(endpoint),{DB,FIREBASE_PROJECT:"jobos-509314",HOSTED_REVIEW_ENABLED:"true",TYPESAFE_API_KEY:"fixture-only-key"},false)).json(),{account:false});
});

test("legacy guest session, quote and start cannot read DB, issue cookies or dispatch",async()=>{
 const DB={batch(){throw Error("DB batch forbidden")},prepare(){throw Error("DB read forbidden")}};
 const env={DB,HOSTED_REVIEW_ENABLED:"true",TYPESAFE_API_KEY:"fixture-only-key"};
 for(const action of ["session","quote","start","status","cancel","usage"]){
  const response=await handle(new Request(endpoint.replace("capability","guest/"+action),{method:"POST",body:"{}"}),env,false);
  assert.equal(response.status,401);assert.deepEqual(await response.json(),{error:"AUTH_REQUIRED"});
  assert.equal(response.headers.has("Set-Cookie"),false);
 }
});
