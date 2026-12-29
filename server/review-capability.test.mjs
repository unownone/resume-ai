import assert from "node:assert/strict";
import test from "node:test";
import {handle} from "./worker.ts";
const endpoint="https://synthetic.example/api/reviews/capability";
test("public capability never accesses the database, provider or user/cookie data and ignores key + flag alone",async()=>{
 const DB={batch(){throw Error("DB batch not permitted")},prepare(){throw Error("DB read not permitted")}};
 for(const local of [true,false]){
  const env={DB, FIREBASE_PROJECT:"jobos-staging", HOSTED_REVIEW_ENABLED:"true", TYPESAFE_API_KEY:"fixture-only-key"};
  const response=await handle(new Request(endpoint,{headers:{Cookie:"synthetic-cookie",Authorization:"Bearer synthetic-token"}}),env,local);
  assert.equal(response.status,200);assert.equal(response.headers.get("Cache-Control"),"private, no-store");
  assert.equal(response.headers.has("Set-Cookie"),false);assert.deepEqual(await response.json(),{account:false});
  assert.equal((await handle(new Request(endpoint,{method:"POST",body:"{}"}),env,local)).status,405);
  assert.equal((await handle(new Request(endpoint+"?snapshot=forbidden"),env,local)).status,400);
 }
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
