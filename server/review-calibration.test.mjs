import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { database } from "./local-db.ts";
import { handle } from "./worker.ts";
import { calibrationOperator, calibrationOperatorDigest, CALIBRATION_RUN_ID, CALIBRATION_V1_ID, CALIBRATION_V2_ID, CALIBRATION_V3_ID, CALIBRATION_V4_ID, CALIBRATION_V5_ID, CALIBRATION_V6_ID, CALIBRATION_ALLOWANCE, STAGING_D1_BINDING_ID, STAGING_FIREBASE_PROJECT } from "./review-calibration.ts";
import { HOSTED_REVIEW_MODEL, HOSTED_REVIEW_ENDPOINT } from "./review-hosted-provider.ts";

const origin="https://synthetic-staging.test", uid="synthetic-operator";
const envFor=db=>({DB:db,FIREBASE_PROJECT:STAGING_FIREBASE_PROJECT,REVIEW_CALIBRATION_RUN_ID:CALIBRATION_RUN_ID,
  REVIEW_CALIBRATION_BINDING_ID:STAGING_D1_BINDING_ID,TYPESAFE_API_KEY:"fixture-only-key"});
const request=(body,patch={})=>new Request(origin+"/api/__review-calibration",{method:"POST",headers:{Origin:origin,"Content-Type":"application/json"},body:JSON.stringify(body),...patch});
const preflight={action:"preflight",runId:CALIBRATION_RUN_ID};
const fixtureExpiry=Date.now()+15*60_000;
const start={action:"run",runId:CALIBRATION_RUN_ID,expiresAt:fixtureExpiry,confirm:"RUN_SYNTHETIC_PROMO_ONLY"};
async function setUp(db=database(),expiresAt=fixtureExpiry) {
  const sql=readFileSync(new URL("../scripts/review-calibration-staging.sql",import.meta.url),"utf8").replace(/^--.*$/gm,"").trim();
  await db.prepare(sql).run();
  await db.prepare("INSERT INTO review_calibration_runs(id,operator_digest,binding_id,expires_at,state,updated_at) VALUES(?,?,?,?,'ready',?)")
    .bind(CALIBRATION_RUN_ID,await calibrationOperatorDigest(uid),STAGING_D1_BINDING_ID,expiresAt,Date.now()).run();
  return db;
}
function mocked(counter,mode="good") {
  return async (url,init)=>{
    counter.calls++;
    assert.equal(url,HOSTED_REVIEW_ENDPOINT);
    assert.equal(init.headers.Authorization,"Bearer fixture-only-key");
    assert.equal(init.redirect,"manual");
    const input=JSON.parse(init.body);
    assert.equal(input.model,HOSTED_REVIEW_MODEL);
    if(mode==="redirect")return Response.redirect("https://fixture.invalid/",307);
    if(mode==="402")return new Response("private fixture provider body",{status:402});
    if(mode==="429")return new Response("private fixture provider body",{status:429});
    if(mode==="malformed")return Response.json({model:"wrong-model",answers:{},usage:{input_tokens:1,output_tokens:1}});
    const text=input.state.blocks.join("\n");
    const strong=text.includes("reducing query duration"),weak=text.includes("various tasks"),nonmatch=text.includes("event pipeline"),transfer=text.includes("Docker development"),qualityOnly=text.includes("fictional Maple Lab"),shortfall=text.includes("fictional Willow Lab");
    assert.ok(strong||weak||nonmatch||transfer||qualityOnly||shortfall);
    const quality=input.state.items[0]==="evidence_and_outcomes";
    if(qualityOnly)assert.ok(quality,"No match dispatch for quality-only fixture");
    const answers={};
    for(const q of Object.keys(input.questions)) {
      const num=Number(q.match(/^(?:rating|support|joint|final)(\d+)/)?.[1]??0);
      let choice;
      const maxNegative=mode==="max-negative"&&num===0;
      if(q.startsWith("rating"))choice=strong?"r4":weak?"r1":"r3";
      else if(q.startsWith("support"))choice="b2";
      else if(q.startsWith("joint")) {
        if(num===0&&(transfer||shortfall||maxNegative))choice=transfer?"d0b4":shortfall&&mode==="shortfall-wrong-source"?"d0b3":"d0b2";
        else if(nonmatch||transfer&&num===2)choice="absent";
        else if(strong)choice="r4b"+(num+2);
        else if(weak)choice="r1b2";
        else if(transfer)choice="r2b3";
        else if(shortfall)choice="r3b"+(num+2);
        else throw Error("unexpected match fixture");
      } else if(q.startsWith("final")) {
        if(transfer)choice=mode==="transfer-false-gap"?"n0b4":"s1b4";
        else if(shortfall)choice=mode==="shortfall-reclassified"?"s1b2":mode==="shortfall-wrong-source"?"n0b3":"q0b2";
        else if(maxNegative)choice=strong?"s2b2":"s1b2";
        else throw Error("unexpected negative verifier");
        assert.ok(Object.hasOwn(input.questions[q].criteria,choice),JSON.stringify({q,choice,keys:Object.keys(input.questions[q].criteria)}));
      } else throw Error("unexpected question");
      answers[q]={type:"choice",choice};
    }
    if(qualityOnly&&mode==="quality-only-invalid") answers.support0.choice="none";
    if(transfer&&mode==="transfer-conflict"&&answers.joint2_0)answers.joint2_0.choice="uncertain";
    if(weak&&mode==="weak-mention-absent"&&answers.joint1_0)answers.joint1_0.choice="absent";
    if(weak&&quality) {
      if(mode==="weak-r0-none") {answers.rating0.choice="r0";answers.support0.choice="none";}
      if(mode==="weak-r1-none") {answers.rating0.choice="r1";answers.support0.choice="none";}
      if(mode==="weak-uncertain") answers.rating0.choice="uncertain";
      if(mode==="weak-count") delete answers.rating0;
      if(mode==="weak-missing") {delete answers.rating0;answers.untrusted_private_key={type:"choice",choice:"private provider value"};}
      if(mode==="weak-shape") answers.rating0={type:"private provider value",choice:"untrusted"};
      if(mode==="weak-rating") answers.rating0.choice="private provider value";
      if(mode==="weak-support") answers.support0.choice="private provider value";
      if(mode==="weak-block") answers.support0.choice="b999";
    }
    return Response.json({model:HOSTED_REVIEW_MODEL,answers,usage:{input_tokens:100,output_tokens:10}});
  };
}
test("unapproved bindings/auth/consent/preflight make zero calls; key presence boolean only",async()=>{
  const db=await setUp(),env=envFor(db),counter={calls:0},fetcher=mocked(counter);
  for(const altered of [{FIREBASE_PROJECT:"jobos-509314"},{REVIEW_CALIBRATION_RUN_ID:"other"},{REVIEW_CALIBRATION_BINDING_ID:"other"}])
    assert.equal((await calibrationOperator(request(start),{...env,...altered},uid,fetcher)).status,404);
  assert.equal((await calibrationOperator(request(start),env,"other",fetcher)).status,404);
  assert.equal((await calibrationOperator(request(start),env,"",fetcher)).status,401);
  assert.equal((await calibrationOperator(request(start,{headers:{Origin:"https://evil.test"}}),env,uid,fetcher)).status,403);
  assert.equal((await calibrationOperator(request({...start,resume:"private"}),env,uid,fetcher)).status,400);
  assert.equal((await calibrationOperator(request({...start,confirm:"wrong"}),env,uid,fetcher)).status,400);
  const absent=await (await calibrationOperator(request(preflight),{...env,TYPESAFE_API_KEY:undefined},uid,fetcher)).json();
  assert.equal(absent.keyPresent,false);
  assert.equal((await calibrationOperator(request(start),{...env,TYPESAFE_API_KEY:undefined},uid,fetcher)).status,403);
  const ready=await (await calibrationOperator(request(preflight),env,uid,fetcher)).json();
  assert.equal(ready.keyPresent,true);
  assert.equal(ready.appAllowanceReady,true);
  assert.equal(ready.maxCalls,16);
  assert.equal(ready.maxReservedInputTokens,1024000);
  assert.equal(ready.standardMaxUsdMicros,43008);
  assert.doesNotMatch(JSON.stringify(ready),/fixture-only-key/);
  assert.equal(counter.calls,0);
  assert.equal((await handle(request(start),env,true)).status,404); // no local dev token bypass
  assert.equal((await db.prepare("SELECT state FROM review_calibration_runs").first()).state,"ready");
});
test("one-shot calibrated six synthetic cases, bounded 16 calls, no replay and no real spend",async()=>{
  const db=await setUp(),counter={calls:0},env=envFor(db),fetcher=mocked(counter);
  const two=await Promise.all([calibrationOperator(request(start),env,uid,fetcher),calibrationOperator(request(start),env,uid,fetcher)]);
  assert.deepEqual(two.map(r=>r.status).sort(),[200,409]);
  const report=await two.find(r=>r.status===200).json();
  assert.equal(report.status,"completed",JSON.stringify(report));
  assert.equal(report.cases.length,6);
  assert.equal(report.reservedCalls,13);
  assert.equal(report.meteredInputTokens,1300);
  assert.equal(report.meteredOutputTokens,130);
  assert.equal(report.unmeteredCalls,0);
  assert.equal(report.billedUsdMicros,null);
  assert.equal(report.independentHumanCalibration,false);
  assert.equal(report.sanityChecks.length,11);assert.ok(report.sanityChecks.every(c=>c.pass));
  assert.equal(report.cases[0].id,"quality-only");
  assert.equal(report.cases[0].matchScore,null);
  assert.notEqual(report.cases[0].qualityScore,null);
  assert.equal(report.cases[0].calls,1);
  assert.deepEqual(report.cases[4].criterionRatings[0],{itemIndex:0,rating:1,state:"supported",sourceCount:1});
  assert.equal(report.cases[5].explicitTotalSourceVerified,true);assert.equal(report.cases[5].criticalRequirementStatus,"gap");assert.equal(report.cases[5].calls,3);
  assert.deepEqual(report.cases[2].criterionRatings[1],{itemIndex:1,rating:1,state:"supported",sourceCount:1});
  assert.deepEqual(report.cases[4].criterionRatings[2],{itemIndex:2,rating:0,state:"not_evidenced",sourceCount:0});
  assert.equal(counter.calls,13);
  assert.equal((await calibrationOperator(request(start),env,uid,fetcher)).status,409);
  const finished=await (await calibrationOperator(request(preflight),env,uid,fetcher)).json();
  assert.equal(finished.appAllowanceReady,false);
  assert.deepEqual({...await db.prepare("SELECT reserved_calls,reserved_tokens FROM review_provider_allowances").first()},{reserved_calls:13,reserved_tokens:832000});
  assert.doesNotMatch(JSON.stringify(report),/fixture-only-key|Acorn Labs|Cedar Systems/);
});
for(const [mode,failure] of [["redirect","provider-failed"],["402","free-credit-exhausted"],["429","provider-rate-limited"],["malformed","provider-failed"],["quality-only-invalid","invalid-or-incomplete-review"]]){
  test("fail closed, no retry on "+mode,async()=>{
    const db=await setUp(),env=envFor(db),counter={calls:0};
    const report=await (await calibrationOperator(request(start),env,uid,mocked(counter,mode))).json();
    assert.equal(report.status,"failed",JSON.stringify(report));assert.equal(report.failure,failure);
    assert.equal(report.reservedCalls,1);assert.equal(report.unmeteredCalls,mode==="quality-only-invalid"?0:1);assert.equal(counter.calls,1);
    assert.equal(report.cases[0].qualityScore,null);assert.doesNotMatch(JSON.stringify(report),/private fixture provider body|fixture-only-key/);
    assert.equal((await calibrationOperator(request(start),env,uid,mocked(counter))).status,409);
  });
}
// Metered valid envelopes with an invalid weak-case answer reproduce v3's
// exact stop boundary: 1 quality-only + 2 verified strong calls + 1 failed weak quality call.
for(const [mode,code,itemIndex] of [
  ["weak-r0-none","support_none",0],["weak-r1-none","support_none",0],
  ["weak-uncertain","rating_uncertain",0],["weak-count","answer_count"],
  ["weak-missing","answer_missing",0],["weak-shape","response_schema"],
  ["weak-rating","rating_invalid",0],["weak-support","support_invalid",0],
  ["weak-block","support_block_unavailable",0],
]) {
  test("metered weak-case failure is diagnosed without content: "+mode,async()=>{
    const db=await setUp(),counter={calls:0},env=envFor(db);
    const result=await calibrationOperator(request(start),env,uid,mocked(counter,mode));
    assert.equal(result.status,200);
    const report=await result.json();
    assert.equal(report.status,"failed");
    assert.equal(report.failure,"invalid-or-incomplete-review");
    assert.equal(report.cases.length,3);
    assert.equal(report.cases[0].status,"verified");
    assert.equal(report.cases[2].id,"junior-mention-only");
    assert.equal(report.cases[2].qualityScore,null);
    assert.equal(report.cases[2].calls,1);
    assert.deepEqual(report.cases[2].diagnostic,{stage:"quality",code,...(itemIndex!==undefined&&{itemIndex})});
    assert.equal(report.reservedCalls,4);assert.equal(report.meteredInputTokens,400);
    assert.equal(report.meteredOutputTokens,40);assert.equal(report.unmeteredCalls,0);
    assert.equal(counter.calls,4);
    assert.doesNotMatch(JSON.stringify(report),/private provider value|untrusted_private_key|fixture-only-key|Acorn Labs/);
    const durable=await db.prepare("SELECT state,report_json FROM review_calibration_runs WHERE id=?").bind(CALIBRATION_RUN_ID).first();
    assert.equal(durable.state,"failed");assert.deepEqual(JSON.parse(durable.report_json),report);
    assert.deepEqual({...await db.prepare("SELECT reserved_calls,reserved_tokens FROM review_provider_allowances").first()},{reserved_calls:4,reserved_tokens:256000});
    assert.equal((await calibrationOperator(request(start),env,uid,mocked(counter))).status,409);
    assert.equal(counter.calls,4);
  });
}
test("expired approval window and wrong staging DB sentinel never run",async()=>{
  const db=await setUp(database(),Date.now()-1000),counter={calls:0};
  assert.equal((await calibrationOperator(request(start),envFor(db),uid,mocked(counter))).status,403);
  const other=await setUp();
  await other.prepare("UPDATE review_calibration_runs SET binding_id='wrong'").run();
  assert.equal((await calibrationOperator(request(start),envFor(other),uid,mocked(counter))).status,404);
  assert.equal(counter.calls,0);
});
test("actual local D1 one-shot claim + finite allowance under concurrent mock starts",async()=>{
  const mf=new Miniflare(await convertV4MiniflareOptions({compatibilityDate:"2026-05-01",modules:true,script:'export default {fetch(){return new Response("offline")}}',d1Databases:["DB"]}));
  try {
    const db=await mf.getD1Database("DB");
    const path="../migrations/0004_review_guest_trials.sql";
    await db.batch(readFileSync(new URL(path,import.meta.url),"utf8").replace(/^--.*$/gm,"").trim().split(/\n(?=CREATE )/).map(sql=>db.prepare(sql)));
    await setUp(db);
    const counter={calls:0},env=envFor(db),fetcher=mocked(counter);
    const result=await Promise.all([calibrationOperator(request(start),env,uid,fetcher),calibrationOperator(request(start),env,uid,fetcher)]);
    assert.deepEqual(result.map(x=>x.status).sort(),[200,409]);
    const report=await result.find(x=>x.status===200).json();
    assert.equal(report.status,"completed",JSON.stringify(report));
    assert.equal(counter.calls,13);
  }finally{await mf.dispose();}
});

test("preflight fails closed on missing allowance table, and previous/mismatched reserve blocks atomic claim",async()=>{
  const db=await setUp(),counter={calls:0},env=envFor(db),fetcher=mocked(counter);
  await db.prepare("DROP TABLE review_provider_allowances").run();
  assert.equal((await calibrationOperator(request(preflight),env,uid,fetcher)).status,503);
  assert.equal((await calibrationOperator(request(start),env,uid,fetcher)).status,503);
  assert.equal((await db.prepare("SELECT state FROM review_calibration_runs").first()).state,"ready");
  const other=await setUp(),otherEnv=envFor(other);
  await other.prepare("INSERT INTO review_provider_allowances(id,max_calls,max_tokens,reserved_calls,reserved_tokens) VALUES(?,?,?,?,?)")
    .bind(CALIBRATION_ALLOWANCE.id,16,1024000,1,64000).run();
  const report=await (await calibrationOperator(request(preflight),otherEnv,uid,fetcher)).json();
  assert.equal(report.appAllowanceReady,false);
  assert.equal((await calibrationOperator(request(start),otherEnv,uid,fetcher)).status,409);
  assert.equal((await other.prepare("SELECT state FROM review_calibration_runs").first()).state,"ready");
  assert.equal(counter.calls,0);
});

test("claim failure returns only a bounded pre-dispatch code, no retry",async()=>{
  const db=await setUp(),counter={calls:0};
  let batches=0;
  const failing={prepare:db.prepare.bind(db),batch:async()=>{batches++;throw Error("private D1 diagnostic")}};
  const res=await calibrationOperator(request(start),envFor(failing),uid,mocked(counter));
  assert.equal(res.status,503);
  assert.deepEqual(await res.json(),{error:"CALIBRATION_CLAIM_UNCONFIRMED"});
  assert.equal(batches,1);
  assert.equal(counter.calls,0);
});

for(const retiredId of [CALIBRATION_V1_ID,CALIBRATION_V2_ID,CALIBRATION_V3_ID,CALIBRATION_V4_ID,CALIBRATION_V5_ID,CALIBRATION_V6_ID]) {
test(`retired ready row ${retiredId} is permanently read-only; v7 uses independent allowance and exact expiry`,async()=>{
  const db=await setUp(),counter={calls:0},env=envFor(db),fetcher=mocked(counter,"402");
  await db.prepare("INSERT INTO review_calibration_runs(id,operator_digest,binding_id,expires_at,state,updated_at) VALUES(?,?,?,?,'ready',?)")
    .bind(retiredId,await calibrationOperatorDigest(uid),STAGING_D1_BINDING_ID,fixtureExpiry,Date.now()).run();
  await db.prepare("INSERT INTO review_provider_allowances(id,max_calls,max_tokens,reserved_calls,reserved_tokens) VALUES(?,?,?,?,?)")
    .bind(retiredId,retiredId===CALIBRATION_V5_ID?13:(retiredId===CALIBRATION_V4_ID||retiredId===CALIBRATION_V6_ID)?9:8,retiredId===CALIBRATION_V5_ID?832000:(retiredId===CALIBRATION_V4_ID||retiredId===CALIBRATION_V6_ID)?576000:512000,1,64000).run();
  const oldEnv={...env,REVIEW_CALIBRATION_RUN_ID:retiredId};
  const oldRecord=await db.prepare("SELECT * FROM review_calibration_runs WHERE id=?").bind(retiredId).first();
  const oldBudget=await db.prepare("SELECT * FROM review_provider_allowances WHERE id=?").bind(retiredId).first();
  const history=await (await calibrationOperator(request({...preflight,runId:retiredId}),oldEnv,uid,fetcher)).json();
  assert.equal(history.runId,retiredId);assert.equal(history.appAllowanceReady,false);
  assert.equal(history.maxCalls,retiredId===CALIBRATION_V5_ID?13:(retiredId===CALIBRATION_V4_ID||retiredId===CALIBRATION_V6_ID)?9:8);assert.equal(history.maxReservedInputTokens,retiredId===CALIBRATION_V5_ID?832000:(retiredId===CALIBRATION_V4_ID||retiredId===CALIBRATION_V6_ID)?576000:512000);assert.equal(history.standardMaxUsdMicros,retiredId===CALIBRATION_V5_ID?34944:(retiredId===CALIBRATION_V4_ID||retiredId===CALIBRATION_V6_ID)?24192:21504);
  assert.equal((await calibrationOperator(request({...start,runId:retiredId}),oldEnv,uid,fetcher)).status,400);
  assert.equal((await calibrationOperator(request(start),oldEnv,uid,fetcher)).status,404);
  assert.equal((await calibrationOperator(request({...start,expiresAt:fixtureExpiry-1}),env,uid,fetcher)).status,403);
  assert.equal(counter.calls,0);
  const result=await calibrationOperator(request(start),env,uid,fetcher);
  assert.equal(result.status,200);assert.equal((await result.json()).runId,CALIBRATION_RUN_ID);
  assert.equal(counter.calls,1);
  assert.deepEqual(await db.prepare("SELECT * FROM review_calibration_runs WHERE id=?").bind(retiredId).first(),oldRecord);
  assert.deepEqual(await db.prepare("SELECT * FROM review_provider_allowances WHERE id=?").bind(retiredId).first(),oldBudget);
  assert.equal((await calibrationOperator(request(start),env,uid,fetcher)).status,409);
  assert.equal(counter.calls,1);
});

}

test("atomic uncertain on original transferable item is terminal, all 9 attempts metered, no retry",async()=>{const db=await setUp(),counter={calls:0},env=envFor(db),fetcher=mocked(counter,"transfer-conflict");const response=await calibrationOperator(request(start),env,uid,fetcher);const report=await response.json();assert.equal(report.status,"failed");assert.equal(report.reservedCalls,9);assert.equal(report.meteredInputTokens,900);assert.equal(report.unmeteredCalls,0);assert.deepEqual(report.cases[4].diagnostic,{stage:"match",code:"joint_uncertain",itemIndex:2});assert.equal(counter.calls,9);assert.equal((await calibrationOperator(request(start),env,uid,fetcher)).status,409);assert.equal(counter.calls,9);});

test("a coherent but wrongly absent visible SQL mention still fails independent authored sanity, no replay",async()=>{const db=await setUp(),counter={calls:0},env=envFor(db),fetcher=mocked(counter,"weak-mention-absent");const report=await (await calibrationOperator(request(start),env,uid,fetcher)).json();assert.equal(report.status,"failed");assert.equal(report.cases[2].criterionRatings[1].state,"not_evidenced");assert.equal(report.sanityChecks.find(x=>x.name.includes("SQL mention")).pass,false);assert.equal(counter.calls,13);assert.equal((await calibrationOperator(request(start),env,uid,fetcher)).status,409);});

for(const [mode,checkName] of [["transfer-false-gap","adjacent tools"],["shortfall-reclassified","explicit total"],["shortfall-wrong-source","explicit total"]])test("authored sanity rejects coherent but semantically wrong result: "+mode,async()=>{
 const db=await setUp(),counter={calls:0},env=envFor(db),fetcher=mocked(counter,mode);const report=await (await calibrationOperator(request(start),env,uid,fetcher)).json();assert.equal(report.status,"failed",JSON.stringify(report));assert.equal(report.cases.length,6);assert.equal(report.reservedCalls,13);assert.equal(report.sanityChecks.find(x=>x.name.includes(checkName)).pass,false);assert.equal(counter.calls,13);assert.equal((await calibrationOperator(request(start),env,uid,fetcher)).status,409);assert.equal(counter.calls,13);
});
test("all five matched cases can consume the optional third verifier, exact 16-call ceiling, semantically invalid authored controls still fail",async()=>{
 const db=await setUp(),counter={calls:0},env=envFor(db),fetcher=mocked(counter,"max-negative");const report=await (await calibrationOperator(request(start),env,uid,fetcher)).json();assert.equal(report.status,"failed",JSON.stringify(report));assert.equal(report.cases.length,6);assert.equal(report.reservedCalls,16);assert.equal(report.meteredInputTokens,1600);assert.equal(report.unmeteredCalls,0);assert.equal(counter.calls,16);assert.equal(report.sanityChecks.find(c=>c.name.includes("unmentioned clinical")).pass,false);assert.deepEqual({...await db.prepare("SELECT reserved_calls,reserved_tokens FROM review_provider_allowances").first()},{reserved_calls:16,reserved_tokens:1024000});assert.equal((await calibrationOperator(request(start),env,uid,fetcher)).status,409);assert.equal(counter.calls,16);
});
