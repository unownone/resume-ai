import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { reserveReview, commitReview, getReviewBalance, deleteReviewResult } from "./review-ledger.ts";
import { database } from "./local-db.ts";
import { operations } from "./service.ts";
import { handle } from "./worker.ts";
import { createReviewHandler } from "./review-hosted.ts";
import { prepareReviewRevision } from "./review-source.ts";
import { reviewResume, RUBRIC_VERSION, PARSER_VERSION } from "./review-engine.ts";
import { systemOneJudge, SYSTEM_ONE_PROMPT } from "./review-system-one.ts";
import { createJevTransport, HOSTED_REVIEW_ENDPOINT, HOSTED_REVIEW_MODEL } from "./review-hosted-provider.ts";
const origin = "https://local.test";
const uid = "synthetic-owner";
const owner = "another-owner";
const fixtureKey = "synthetic-only-key";
const headers = { Origin: origin, "Content-Type": "application/json", Authorization: "Bearer dev" };
// Tests are isolated in this file and use an explicit logical clock. The
// production quote bucket remains unchanged; real CI wall-clock rollover
// must not race a replay assertion, and the boundary itself is tested below.
let clockNow;
test.beforeEach(t=>{
  clockNow=Math.floor(Date.now()/300_000)*300_000+10_000;
  t.mock.method(Date,"now",()=>clockNow);
});
const req = (path, body, patch = {}) => new Request(origin + "/api/reviews/" + path, {
  method: "POST", headers, body: JSON.stringify(body), ...patch,
});
async function seed(db) {
  const call = operations(db, uid, origin, true, true);
  const { drafts: [sample] } = await call("workspace", {});
  await call("draft_save", { id: sample.id, revision: sample.revision, folderId: sample.folderId,
    name: "Synthetic", design: sample.design, children: [
      { id: "head", type: "header", text: "Synthetic Person" },
      { id: "one", type: "paragraph", text: "Built SQL reporting pipeline, reducing latency by half. Contact foo@example.test." },
      { id: "private", type: "paragraph", hidden: true, text: "hidden-secret-content" },
  ] });
  return { target: { id: sample.id, revision: sample.revision + 1 }, idempotencyKey: "synthetic-quote-key_0001", consent: true };
}
function mocked(call, mode = "ok") {
  return createJevTransport(fixtureKey, async (url, init) => {
    assert.equal(url, HOSTED_REVIEW_ENDPOINT);
    assert.equal(init.method, "POST");
    assert.equal(init.headers.Authorization, "Bearer " + fixtureKey);
    assert.equal(init.redirect, "manual");
    assert.ok(init.signal);
    const body = JSON.parse(init.body);
    assert.equal(body.model, HOSTED_REVIEW_MODEL);
    assert.ok(!JSON.stringify(body).includes("hidden-secret-content"));
    assert.ok(!JSON.stringify(body).includes("foo@example.test"));
    assert.ok(!JSON.stringify(body).includes("Synthetic Person"));
    call.count++;
    if (mode === "bad-http") return new Response("must not leak", { status: 503 });
    const answers = Object.fromEntries(Object.keys(body.questions).map(q => [q, {
      type: "choice", choice: q.startsWith("rating") ? "r3" : q.startsWith("support") ? (mode === "bad-evidence" ? "b999" : "b0") : Object.keys(body.questions[q].criteria).find(k=>/^r3b/.test(k))??"absent",
      probabilities: {}, confidence: 0.9,
    }]));
    return Response.json({ model: mode === "wrong-model" ? "jev-other" : HOSTED_REVIEW_MODEL, answers,
      usage: { input_tokens: 123, output_tokens: 12 } });
  });
}
async function json(handler, path, body, account = uid, patch) {
  const r = await handler(req(path, body, patch), account);
  return { status: r.status, value: await r.json() };
}
test("Worker nonproduction gate never enables hosted calls even with flag plus synthetic key; guest denied", async () => {
  const DB = database();
  for (const [request, expected] of [
    [req("quote", {}), 503],
    [req("quote", {}, { headers: { Origin: origin } }), 401],
  ]) {
    const r = await handle(request, { DB, TYPESAFE_API_KEY: fixtureKey, HOSTED_REVIEW_ENABLED: "true" }, true);
    assert.equal(r.status, expected);
  }
  assert.equal((await DB.prepare("SELECT count(*) n FROM review_jobs").first()).n, 0);
});
test("authenticated exact revision, combined review, verified scores, atomic settlement, replay and private status", async () => {
  const db = database(), input = await seed(db), calls = { count: 0 };
  const handler = createReviewHandler(db, mocked(calls));
  input.job = { confirmed: true, text: "SQL", criteria: [{ id: "sql", start: 0, end: 3, dimension: "mandatory_requirements" }] };
  assert.equal((await json(handler, "quote", input, owner)).status, 404);
  assert.equal((await json(handler, "quote", { ...input, consent: false })).status, 400);
  const quote = (await json(handler, "quote", input)).value;
  assert.equal(quote.cost, 1); assert.equal(quote.available, 5); assert.equal(calls.count, 0);
  assert.equal((await json(handler, "start", { ...input, quoteDigest: "0".repeat(64), expiresAt: quote.expiresAt })).status, 409);
  const start = { ...input, quoteDigest: quote.quoteDigest, expiresAt: quote.expiresAt };
  const r = await json(handler, "start", start);
  assert.equal(r.status, 200, JSON.stringify(r.value));
  assert.equal(r.value.status, "committed", JSON.stringify(r.value));
  assert.equal(r.value.result.quality.score, 75);
  assert.equal(r.value.result.match.score, 75);
  assert.equal(r.value.result.artifactIntegrity.status, "unverified");
  assert.equal(r.value.result.modelId, HOSTED_REVIEW_MODEL);
  assert.equal(r.value.result.providerUsage.inputTokens, 246);
  assert.equal(r.value.result.providerUsage.outputTokens, 24);
  assert.equal(r.value.result.providerUsage.requests, 2);
  assert.equal(r.value.result.providerUsage.estimatedUsdMicros, 11);
  assert.equal(r.value.result.providerUsage.billedUsdMicros, null);
  assert.equal(calls.count, 2);
  assert.deepEqual(r.value.balance, { available: 4, reserved: 0, committed: 1 });
  const replay = await json(handler, "start", start);
  assert.equal(replay.status,200);
  assert.equal(replay.value.jobId, r.value.jobId);
  assert.equal(calls.count, 2);
  // Crossing the actual five-minute quote boundary invalidates the old
  // start request even if the job already committed. The same idempotency
  // key can safely recover a fresh zero-cost quote and authoritative status.
  clockNow=quote.expiresAt+1;
  const expiredReplay=await json(handler,"start",start);
  assert.equal(expiredReplay.status,409);
  assert.deepEqual(expiredReplay.value,{error:"QUOTE_EXPIRED_OR_CHANGED"});
  const recovered=await json(handler,"quote",input);
  assert.equal(recovered.status,200);
  assert.equal(recovered.value.cost,0);
  assert.equal(recovered.value.status,"replay");
  assert.equal(recovered.value.jobId,r.value.jobId);
  assert.equal(recovered.value.jobStatus,"committed");
  assert.equal(calls.count,2);
  const history = await json(handler, "status", { jobId: r.value.jobId });
  assert.equal(history.value.result.quality.score, 75);
  assert.equal((await json(handler, "status", { jobId: r.value.jobId }, owner)).status, 404);
  assert.equal((await json(handler, "cancel", { jobId: r.value.jobId }, owner)).status, 404);
  const metrics = (await db.prepare("SELECT input_tokens,output_tokens,billed_usd_micros FROM review_attempts").all()).results;
  assert.deepEqual(metrics.map(m => ({...m})), [{ input_tokens:123,output_tokens:12,billed_usd_micros:null }, { input_tokens:123,output_tokens:12,billed_usd_micros:null }]);
  assert.equal((await db.prepare("SELECT count(*) n FROM publications").first()).n, 0);
});
for (const mode of ["bad-http", "wrong-model", "bad-evidence"]) {
  test("failure releases credit and exposes no provider details: " + mode, async () => {
    const db = database(), input = await seed(db), calls = { count: 0 };
    const handler = createReviewHandler(db, mocked(calls, mode));
    const quote = (await json(handler, "quote", input)).value;
    const result = await json(handler, "start", { ...input, quoteDigest: quote.quoteDigest, expiresAt: quote.expiresAt });
    assert.equal(result.value.status, "released", JSON.stringify(result.value));
    assert.deepEqual(result.value.balance, {available:5,reserved:0,committed:0});
    assert.ok(!result.value.result);
    assert.doesNotMatch(JSON.stringify(result.value), /must not leak|synthetic-only-key/);
    assert.equal(calls.count, 1);
  });
}
test("usage and same-origin gate, expired reservation recovery", async () => {
  const db = database(), input = await seed(db), calls = {count:0};
  const handler = createReviewHandler(db, mocked(calls));
  assert.equal((await json(handler, "usage", {}, uid, { headers: {Origin:"https://evil.test"} })).status, 403);
  assert.equal((await json(handler, "usage", {})).value.balance.available, 5);
  // Reserve a genuine durable job, then simulate the worker dying before
  // provider dispatch/settlement (past lease, no result).
  const principalId = createHash("sha256").update("account:" + uid).digest("hex");
  const expired = await reserveReview(db, {
    principalId, principalKind: "account", idempotencyKey: "expired-synthetic-request", requestDigest: "expired-synthetic-digest", canonicalKey: "expired-synthetic-canonical"
  }, { now: Date.now() - 6000, leaseMs: 5000 });
  const recovered = await json(handler, "status", {jobId:expired.jobId});
  assert.equal(recovered.value.status, "released");
  assert.equal(recovered.value.releaseReason, "operator-recovery");
  assert.equal(recovered.value.balance.available, 5);
  assert.equal(calls.count, 0);
});

test("a deleted free cache cannot silently become a charged request", async () => {
  const db = database(), input = await seed(db), calls = { count: 0 };
  const handler = createReviewHandler(db, mocked(calls));
  const q1 = (await json(handler, "quote", input)).value;
  const old = (await json(handler, "start", { ...input, quoteDigest:q1.quoteDigest, expiresAt:q1.expiresAt })).value;
  const next = { ...input, idempotencyKey: "synthetic-quote-key_0002" };
  const q2 = (await json(handler, "quote", next)).value;
  assert.equal(q2.cost, 0);
  const principalId = createHash("sha256").update("account:" + uid).digest("hex");
  await deleteReviewResult(db, {principalId, principalKind:"account"}, old.jobId);
  const rejected = await json(handler, "start", { ...next, quoteDigest:q2.quoteDigest, expiresAt:q2.expiresAt });
  assert.equal(rejected.status, 409);
  assert.equal(calls.count, 1);
  assert.deepEqual(await getReviewBalance(db, principalId, "account"), {available:4,reserved:0,committed:1});
});
test("real Miniflare D1 review route settles once and recovers concurrent duplicate", async () => {
  const mf = new Miniflare(await convertV4MiniflareOptions({
    compatibilityDate: "2026-05-01", modules:true,
    script: 'export default {fetch(){return new Response("offline")}}', d1Databases:["DB"]
  }));
  try {
    const db = await mf.getD1Database("DB");
    for (const path of ["schema.sql","oauth.sql","../migrations/0002_review_ledger.sql","../migrations/0003_review_usage.sql","../migrations/0005_review_job_progress.sql"]) {
      const statements = readFileSync(new URL(path,import.meta.url),"utf8")
        .replace(/^--.*$/gm,"").trim().split(/\n(?=CREATE )/);
      await db.batch(statements.map(sql => db.prepare(sql)));
    }
    const input = await seed(db), calls = {count:0};
    const handler = createReviewHandler(db, mocked(calls));
    const q = (await json(handler, "quote", input)).value;
    const args = {...input, quoteDigest:q.quoteDigest, expiresAt:q.expiresAt};
    const replies = await Promise.all([json(handler,"start",args),json(handler,"start",args)]);
    assert.ok(replies.every(r => r.status===200), JSON.stringify(replies));
    assert.equal(replies[0].value.jobId,replies[1].value.jobId);
    const recovered = (await json(handler,"status",{jobId:replies[0].value.jobId})).value;
    assert.equal(recovered.status,"committed");
    assert.equal(recovered.result.quality.score,75);
    assert.equal(calls.count,1);
    assert.deepEqual(recovered.balance,{available:4,reserved:0,committed:1});
  } finally { await mf.dispose(); }
});
test("in-flight cancel wins against late response; match is not dispatched", async () => {
  const db = database(), input = await seed(db), calls = {count:0};
  input.job={confirmed:true,text:"SQL",criteria:[{id:"sql",start:0,end:3,dimension:"mandatory_requirements"}]};
  let began, resume;
  const entered = new Promise(resolve => { began=resolve; });
  const wait = new Promise(resolve => { resume=resolve; });
  const provider = mocked(calls);
  const handler = createReviewHandler(db, async (...args) => {
    began();
    await wait;
    return provider(...args);
  });
  const q = (await json(handler,"quote",input)).value;
  const running = json(handler,"start",{...input,quoteDigest:q.quoteDigest,expiresAt:q.expiresAt});
  await entered;
  const pending = (await json(handler,"quote",input)).value;
  assert.equal(pending.jobStatus,"reserved");
  const phase=(await json(handler,"status",{jobId:pending.jobId})).value;
  assert.equal(phase.phase,"evaluating_quality");
  assert.ok(phase.phaseUpdatedAt>0);
  assert.equal(phase.result,undefined);
  const cancelled = (await json(handler,"cancel",{jobId:pending.jobId})).value;
  assert.equal(cancelled.status,"released");
  assert.equal(cancelled.releaseReason,"cancelled");
  resume();
  const result = (await running).value;
  assert.equal(result.status,"released");
  assert.equal(calls.count,1);
  assert.equal(result.result,undefined);
  assert.deepEqual(result.balance,{available:5,reserved:0,committed:0});
});

for(const oldPrompt of ["editor-choice-v1","editor-choice-v4"])test("historical result remains byte-identical and readable; v5 has distinct canonical quote: "+oldPrompt, async () => {
  const db=database(),input=await seed(db),calls={count:0};
  const handler=createReviewHandler(db,mocked(calls));
  const revision=await prepareReviewRevision(db,uid,input.target);
  const digest=value=>createHash("sha256").update(value).digest("hex");
  const principalId=digest("account:"+uid);
  const v1Key=digest(JSON.stringify({revisionId:revision.id,revisionHash:revision.hash,lensHash:null,
    rubric:RUBRIC_VERSION,parser:PARSER_VERSION,prompt:oldPrompt,model:HOSTED_REVIEW_MODEL}));
  const v1Job=await reserveReview(db,{principalId,principalKind:"account",idempotencyKey:input.idempotencyKey,
    requestDigest:v1Key,canonicalKey:v1Key,needsMatch:false});
  const historical=await reviewResume({revision},systemOneJudge({mode:"hosted",model:HOSTED_REVIEW_MODEL,
    evaluate:async request=>({model:HOSTED_REVIEW_MODEL,answers:Object.fromEntries(Object.keys(request.questions).map(q=>[q,
      {type:"choice",choice:q.startsWith("rating")?"r2":"b0"}]))})}));
  const old={...historical,verified:true,providerMode:"hosted",promptVersion:oldPrompt};
  const resultJson=JSON.stringify(old),resultDigest="sha256:"+digest(resultJson);
  await commitReview(db,{principalId,jobId:v1Job.jobId,leaseToken:v1Job.leaseToken,resultJson,resultDigest});
  const before=await db.prepare("SELECT * FROM review_results WHERE job_id=?").bind(v1Job.jobId).first();
  assert.equal(old.quality.score,50);
  assert.equal((await json(handler,"status",{jobId:v1Job.jobId})).value.result.promptVersion,oldPrompt);
  const history=(await json(handler,"history",{target:input.target})).value.items;
  assert.equal(history.length,1);assert.equal(history[0].prompt,oldPrompt);assert.equal(history[0].qualityScore,50);
  assert.equal((await json(handler,"status",{jobId:v1Job.jobId},owner)).status,404);
  assert.equal(calls.count,0);
  // Version changed, so a new explicit quote is required and the old result
  // must not masquerade as a cached v5 evaluation or be silently rescored.
  assert.equal(SYSTEM_ONE_PROMPT,"editor-choice-v5");
  assert.equal((await json(handler,"quote",input)).status,409);
  const next={...input,idempotencyKey:"synthetic-versioned-quote_0002"};
  const quote=(await json(handler,"quote",next)).value;assert.equal(quote.cost,1);
  assert.equal(calls.count,0);
  const newResult=(await json(handler,"start",{...next,quoteDigest:quote.quoteDigest,expiresAt:quote.expiresAt})).value;
  assert.equal(newResult.status,"committed");assert.equal(newResult.result.promptVersion,"editor-choice-v5");
  assert.equal(newResult.result.quality.score,75);assert.equal(calls.count,1);
  assert.notEqual(newResult.jobId,v1Job.jobId);
  assert.deepEqual(await db.prepare("SELECT * FROM review_results WHERE job_id=?").bind(v1Job.jobId).first(),before);
  assert.deepEqual((await json(handler,"status",{jobId:v1Job.jobId})).value.result,old);
  const both=(await json(handler,"history",{target:input.target})).value.items;
  assert.equal(both.length,2);assert.deepEqual(new Set(both.map(x=>x.prompt)),new Set([oldPrompt,"editor-choice-v5"]));
  assert.deepEqual(newResult.balance,{available:3,reserved:0,committed:2});
});

for(const fault of ["joint-conflict","final-conflict","budget-third"])test("partitioned review failure "+fault+" refunds one credit and never retries",async()=>{
  const db=database(),input=await seed(db),calls={count:0};
  const call=operations(db,uid,origin,true,true);const {drafts:[sample]}=await call("workspace",{});await call("draft_save",{id:sample.id,revision:sample.revision,folderId:sample.folderId,name:"Long synthetic",design:sample.design,children:Array.from({length:40},(_,i)=>({id:"p"+i,type:"paragraph",text:"Built SQL reporting service "+i}))});input.target.revision=sample.revision+1;
  input.job={confirmed:true,text:"SQL",criteria:[{id:"sql",start:0,end:3,dimension:"mandatory_requirements"}]};
  const provider=async(req,signal)=>{calls.count++;const response={model:HOSTED_REVIEW_MODEL,answers:Object.fromEntries(Object.keys(req.questions).map(k=>[k,{type:"choice",choice:k.startsWith("rating")?"r3":k.startsWith("support")?"b0":Object.keys(req.questions[k].criteria).find(x=>/^r3b/.test(x))??"absent"}])),usage:{input_tokens:123,output_tokens:12}};
    if(fault==="joint-conflict"&&response.answers.joint0_0)response.answers.joint0_0.choice="uncertain";
    if(fault==="final-conflict"&&response.answers.final0)response.answers.final0.choice="absent";
    if(fault==="budget-third"&&response.answers.joint0_0)await db.prepare("UPDATE review_provider_allowances SET reserved_calls=max_calls,reserved_tokens=max_tokens WHERE id=?").bind("three-call-fixture").run();
    return response;};
  const allowance={id:"three-call-fixture",maxCalls:3,maxInputTokens:192000};
  const handler=createReviewHandler(db,provider,allowance);const q=(await json(handler,"quote",input)).value;
  const start={...input,quoteDigest:q.quoteDigest,expiresAt:q.expiresAt};const r=await json(handler,"start",start);
  assert.equal(r.value.status,"released",JSON.stringify(r));assert.deepEqual(r.value.balance,{available:5,reserved:0,committed:0});
  assert.equal(calls.count,fault==="final-conflict"?3:2);assert.equal((await json(handler,"start",start)).value.jobId,r.value.jobId);assert.equal(calls.count,fault==="final-conflict"?3:2);
  assert.equal((await db.prepare("SELECT COUNT(*) n FROM review_results").first()).n,0);
});
test("one-call allowance serves quality-only but refuses a matched quote before accepting credit",async()=>{
  const db=database(),input=await seed(db),calls={count:0},handler=createReviewHandler(db,mocked(calls),{id:"one-call-fixture",maxCalls:1,maxInputTokens:64000});
  const matched={...input,job:{confirmed:true,text:"SQL",criteria:[{id:"sql",start:0,end:3,dimension:"mandatory_requirements"}]}};
  assert.equal((await json(handler,"quote",matched)).status,503);assert.equal(calls.count,0);
  const q=(await json(handler,"quote",input)).value;const r=await json(handler,"start",{...input,quoteDigest:q.quoteDigest,expiresAt:q.expiresAt});
  assert.equal(r.value.status,"committed");assert.equal(r.value.result.match,null);assert.equal(calls.count,1);assert.equal(r.value.balance.committed,1);
});

async function seedLarge(db,n=128,repeats=14) {
 const input=await seed(db);const call=operations(db,uid,origin,true,true);const {drafts:[sample]}=await call("workspace",{});
 await call("draft_save",{id:sample.id,revision:sample.revision,folderId:sample.folderId,name:"Long synthetic",design:sample.design,children:Array.from({length:n},(_,i)=>({id:"p"+i,type:"paragraph",text:"Visible technical task "+i+" "+"界é🚀".repeat(repeats)}))});input.target.revision=sample.revision+1;
 const criteria=Array.from({length:32},(_,i)=>"Synthetic mandatory criterion "+i),text=criteria.join("\n");let start=0;input.job={confirmed:true,text,criteria:criteria.map((x,i)=>{const at=start;start+=x.length+1;return{id:"c"+i,start:at,end:at+x.length,dimension:"mandatory_requirements"};})};return input;
}
test("full eight-call review settles once after >120s simulated wall time, exact lease and metered attempts",async()=>{
 const db=database(),input=await seedLarge(db),calls={count:0};const began=clockNow;
 const provider=async req=>{calls.count++;const row=await db.prepare("SELECT lease_expires_at,status FROM review_jobs WHERE status='reserved'").first();assert.equal(row.lease_expires_at,began+180000);assert.ok(row.lease_expires_at>clockNow);clockNow+=16500;return {model:HOSTED_REVIEW_MODEL,answers:Object.fromEntries(Object.keys(req.questions).map(k=>[k,{type:"choice",choice:k.startsWith("rating")?"r3":k.startsWith("support")?"b0":Object.keys(req.questions[k].criteria).find(x=>/^r3b/.test(x))??"absent"}])),usage:{input_tokens:123,output_tokens:12}};};
 const handler=createReviewHandler(db,provider,{id:"eight-call-fixture",maxCalls:8,maxInputTokens:512000});const q=await json(handler,"quote",input);assert.equal(q.status,200,JSON.stringify(q));
 const r=await json(handler,"start",{...input,quoteDigest:q.value.quoteDigest,expiresAt:q.value.expiresAt});assert.equal(r.value.status,"committed",JSON.stringify(r));assert.equal(calls.count,8);assert.ok(clockNow-began>120000);assert.deepEqual(r.value.balance,{available:4,reserved:0,committed:1});assert.equal(r.value.result.providerUsage.requests,8);assert.equal((await db.prepare("SELECT COUNT(*) n FROM review_attempts").first()).n,8);assert.deepEqual({...await db.prepare("SELECT reserved_calls,reserved_tokens FROM review_provider_allowances").first()},{reserved_calls:8,reserved_tokens:512000});const replay=await json(handler,"quote",input);assert.equal(replay.value.cost,0);assert.equal(replay.value.jobId,r.value.jobId);assert.equal(calls.count,8);
});
test("oversized source prequote explicitly refuses without reserve, charge, or provider",async()=>{
 const db=database(),input=await seedLarge(db,128,80),calls={count:0},handler=createReviewHandler(db,mocked(calls));const q=await json(handler,"quote",input);assert.equal(q.status,413,JSON.stringify(q));assert.deepEqual(q.value,{error:"REVIEW_INPUT_TOO_LARGE"});assert.equal(calls.count,0);assert.equal((await db.prepare("SELECT COUNT(*) n FROM review_jobs").first()).n,0);
});
test("partitioned review cancellation prevents next dispatch and refunds single credit",async()=>{
 const db=database(),input=await seedLarge(db,40,1),calls={count:0};let entered,resume;const wait=new Promise(r=>resume=r),seen=new Promise(r=>entered=r);const base=mocked(calls);const handler=createReviewHandler(db,async(...args)=>{const r=await base(...args);if(calls.count===2){entered();await wait;}return r;});const q=await json(handler,"quote",input);const pending=json(handler,"start",{...input,quoteDigest:q.value.quoteDigest,expiresAt:q.value.expiresAt});await seen;const status=(await json(handler,"quote",input)).value;await json(handler,"cancel",{jobId:status.jobId});resume();const result=(await pending).value;assert.equal(result.status,"released");assert.equal(calls.count,2);assert.deepEqual(result.balance,{available:5,reserved:0,committed:0});
});
test("transport independently rejects oversized provider response",async()=>{
 const transport=createJevTransport(fixtureKey,async()=>new Response("x".repeat(500001)));await assert.rejects(transport({model:HOSTED_REVIEW_MODEL,state:{blocks:[],items:[]},questions:{}},new AbortController().signal),/PROVIDER_UNAVAILABLE/);
});

test("elapsed lease before next partition prevents provider dispatch and refunds",async()=>{
 const db=database(),input=await seedLarge(db,40,1),calls={count:0};const base=mocked(calls);const handler=createReviewHandler(db,async(...args)=>{const r=await base(...args);if(calls.count===2)clockNow+=181000;return r;});const q=await json(handler,"quote",input);const result=(await json(handler,"start",{...input,quoteDigest:q.value.quoteDigest,expiresAt:q.value.expiresAt})).value;assert.equal(result.status,"released");assert.equal(calls.count,2);assert.deepEqual(result.balance,{available:5,reserved:0,committed:0});
});

async function seedNegative(db,text="Kubernetes is listed as a learning goal; no production ownership is claimed.") {
 const input=await seed(db),ops=operations(db,uid,origin,true,true),{drafts:[sample]}=await ops("workspace",{});
 await ops("draft_save",{id:sample.id,revision:sample.revision,folderId:sample.folderId,name:"Negative verification synthetic",design:sample.design,children:[{id:"p",type:"paragraph",text}]});
 input.target.revision=sample.revision+1;const criterion="Own Kubernetes production clusters";input.job={confirmed:true,text:criterion,criteria:[{id:"kube",start:0,end:criterion.length,dimension:"mandatory_requirements"}]};return input;
}
function negativeMock(calls,final="s1b0",provisional="d0b0") {return async req=>{
 calls.count++;return {model:HOSTED_REVIEW_MODEL,answers:Object.fromEntries(Object.keys(req.questions).map(k=>[k,{type:"choice",choice:k.startsWith("rating")?"r3":k.startsWith("support")?"b0":k.startsWith("joint")?provisional:final}])),usage:{input_tokens:123,output_tokens:12}};
};}
test("small mandatory quote reserves optional verifier worst case before dispatch or debit",async()=>{
 const db=database(),input=await seedNegative(db),calls={count:0},handler=createReviewHandler(db,negativeMock(calls),{id:"only-two-fixture",maxCalls:2,maxInputTokens:128000});
 assert.equal((await json(handler,"quote",input)).status,503);assert.equal(calls.count,0);assert.equal((await db.prepare("SELECT COUNT(*) n FROM review_jobs").first()).n,0);
});
for(const [provisional,final,expectedCalls,status,critical] of [["r1b0","s1b0",2,"committed","unresolved"],["d0b0","s1b0",3,"committed","unresolved"],["d0b0","uncertain",3,"released",null],["d0b0","r3b0",3,"released",null],["d0b0","absent",3,"released",null]])test("small mandatory negative verification bounded credit settlement and no replay: "+provisional+"/"+final,async()=>{
 const db=database(),input=await seedNegative(db),calls={count:0},handler=createReviewHandler(db,negativeMock(calls,final,provisional),{id:"negative-three-fixture",maxCalls:3,maxInputTokens:192000});
 const q=await json(handler,"quote",input);assert.equal(q.status,200);assert.equal(q.value.cost,1);assert.equal(calls.count,0);const start={...input,quoteDigest:q.value.quoteDigest,expiresAt:q.value.expiresAt};
 const r=await json(handler,"start",start);assert.equal(r.value.status,status,JSON.stringify(r));assert.equal(calls.count,expectedCalls);
 assert.deepEqual(r.value.balance,status==="committed"?{available:4,reserved:0,committed:1}:{available:5,reserved:0,committed:0});
 if(critical){assert.equal(r.value.result.criticalRequirementStatus,critical);assert.equal(r.value.result.providerUsage.requests,expectedCalls);}else assert.equal((await db.prepare("SELECT COUNT(*) n FROM review_results").first()).n,0);
 assert.equal((await db.prepare("SELECT COUNT(*) n FROM review_attempts").first()).n,expectedCalls);assert.deepEqual({...await db.prepare("SELECT reserved_calls,reserved_tokens FROM review_provider_allowances").first()},{reserved_calls:expectedCalls,reserved_tokens:expectedCalls*64000});
 assert.equal((await json(handler,"start",start)).value.jobId,r.value.jobId);assert.equal(calls.count,expectedCalls);
});
for(const fault of ["cancel","expiry","budget"])test("negative verifier never dispatches after "+fault+" and single credit refunds",async()=>{
 const db=database(),input=await seedNegative(db),calls={count:0},allowance={id:"negative-guard-fixture",maxCalls:3,maxInputTokens:192000};let entered,resume;const seen=new Promise(r=>entered=r),wait=new Promise(r=>resume=r);const base=negativeMock(calls);
 const handler=createReviewHandler(db,async req=>{const o=await base(req);if(calls.count===2){if(fault==="expiry")clockNow+=121000;if(fault==="budget")await db.prepare("UPDATE review_provider_allowances SET reserved_calls=max_calls,reserved_tokens=max_tokens WHERE id=?").bind(allowance.id).run();if(fault==="cancel"){entered();await wait;}}return o;},allowance);
 const q=await json(handler,"quote",input);assert.equal(q.status,200);const pending=json(handler,"start",{...input,quoteDigest:q.value.quoteDigest,expiresAt:q.value.expiresAt});
 if(fault==="cancel"){await Promise.race([seen,pending.then(()=>{throw Error("Provider did not reach the cancellation boundary")})]);const status=(await json(handler,"quote",input)).value;await json(handler,"cancel",{jobId:status.jobId});resume();}
 const r=await pending;assert.equal(r.value.status,"released",JSON.stringify(r));assert.equal(calls.count,2);assert.deepEqual(r.value.balance,{available:5,reserved:0,committed:0});
});
