import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { database } from "./local-db.ts";
import { calibrationOperator,calibrationPreflight,calibrationStart,calibrationOperatorDigest,CALIBRATION_RUN_ID,CALIBRATION_V1_ID,CALIBRATION_V2_ID,CALIBRATION_V4_ID,CALIBRATION_V5_ID,CALIBRATION_V6_ID,STAGING_D1_BINDING_ID,STAGING_FIREBASE_PROJECT } from "./review-calibration.ts";
const origin="https://synthetic-staging.test",uid="synthetic-operator";
for(const runId of [CALIBRATION_V1_ID,CALIBRATION_V2_ID,CALIBRATION_RUN_ID,CALIBRATION_V4_ID,CALIBRATION_V5_ID,CALIBRATION_V6_ID])test("historical calibration cannot dispatch even if ready: "+runId,async()=>{
  const DB=database();const sql=readFileSync(new URL("../scripts/review-calibration-staging.sql",import.meta.url),"utf8").replace(/^--.*$/gm,"").trim();await DB.prepare(sql).run();
  const expiresAt=Date.now()+840000;
  await DB.prepare("INSERT INTO review_calibration_runs(id,operator_digest,binding_id,expires_at,state,updated_at) VALUES(?,?,?,?,'ready',?)").bind(runId,await calibrationOperatorDigest(uid),STAGING_D1_BINDING_ID,expiresAt,Date.now()).run();
  const env={DB,FIREBASE_PROJECT:STAGING_FIREBASE_PROJECT,REVIEW_CALIBRATION_RUN_ID:runId,REVIEW_CALIBRATION_BINDING_ID:STAGING_D1_BINDING_ID,TYPESAFE_API_KEY:"synthetic-only"};
  let calls=0;const fetcher=async()=>{calls++;throw Error("must never dispatch");};
  const request=(body,src=origin)=>new Request(origin+"/api/__review-calibration",{method:"POST",headers:{Origin:src,"Content-Type":"application/json"},body:JSON.stringify(body)});
  const before=await DB.prepare("SELECT * FROM review_calibration_runs").first();
  const approval=await (await calibrationPreflight(env,uid)).json();assert.equal(approval.appAllowanceReady,false);assert.equal(approval.keyPresent,true);assert.equal(approval.runId,runId);assert.equal(approval.maxCalls,runId===CALIBRATION_V5_ID?13:(runId===CALIBRATION_V4_ID||runId===CALIBRATION_V6_ID)?9:8);assert.equal(approval.maxReservedInputTokens,runId===CALIBRATION_V5_ID?832000:(runId===CALIBRATION_V4_ID||runId===CALIBRATION_V6_ID)?576000:512000);
  assert.doesNotMatch(JSON.stringify(approval),/synthetic-only/);
  assert.equal((await calibrationPreflight(env,"other")).status,404);assert.equal((await calibrationPreflight(env,"")).status,401);
  assert.equal((await calibrationPreflight({...env,FIREBASE_PROJECT:"jobos-509314"},uid)).status,404);
  const action={action:"run",runId,expiresAt,confirm:"RUN_SYNTHETIC_PROMO_ONLY"};
  assert.equal((await calibrationOperator(request(action,"https://evil.test"),env,uid,fetcher)).status,403);
  const refusal=await calibrationOperator(request(action),env,uid,fetcher);assert.equal(refusal.status,runId===CALIBRATION_RUN_ID?403:400);
  assert.equal((await calibrationStart(env,uid,new AbortController().signal,expiresAt,fetcher)).status,403);
  assert.equal((await calibrationStart(env,"other",new AbortController().signal,expiresAt,fetcher)).status,404);
  assert.deepEqual(await DB.prepare("SELECT * FROM review_calibration_runs").first(),before);assert.equal((await DB.prepare("SELECT COUNT(*) AS n FROM review_provider_allowances").first()).n,0);assert.equal(calls,0);
});

test("historical start without staging schema returns only bounded 503",async()=>{const DB=database(),env={DB,FIREBASE_PROJECT:STAGING_FIREBASE_PROJECT,REVIEW_CALIBRATION_RUN_ID:CALIBRATION_RUN_ID,REVIEW_CALIBRATION_BINDING_ID:STAGING_D1_BINDING_ID,TYPESAFE_API_KEY:"synthetic-only"};const response=await calibrationStart(env,uid,new AbortController().signal,Date.now()+600000);assert.equal(response.status,503);assert.deepEqual(await response.json(),{error:"CALIBRATION_CHECK_UNAVAILABLE"});});
