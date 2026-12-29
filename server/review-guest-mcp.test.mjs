import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { database } from "./local-db.ts";
import { operations } from "./service.ts";
import { handle } from "./worker.ts";
import { createGuestReviewHandler, createReviewHandler } from "./review-hosted.ts";
import { createJevTransport, HOSTED_REVIEW_MODEL } from "./review-hosted-provider.ts";
import { issueGuestTrial, readGuestTrial, reapGuestPrivacy } from "./review-guest.ts";
import { invokeReviewMcp, hasReviewScope } from "./review-mcp.ts";
import { reserveFreeProviderDispatch } from "./review-usage.ts";
const origin="https://resume.test";
const req=(path,body,cookie="",patch={})=>new Request(origin+"/api/reviews/"+path,{method:"POST",
  headers:{Origin:origin,"Content-Type":"application/json",...(cookie?{Cookie:cookie}:{})},
  body:JSON.stringify(body), ...patch});
const snapshot={children:[
  {id:"h",type:"header",text:"Guest Name"},
  {id:"v",type:"paragraph",text:"Built a SQL service. Contact candidate@example.test."},
  {id:"x",type:"paragraph",text:"hidden-content",hidden:true}
]};
const args={snapshot,consent:true,idempotencyKey:"guest-synthetic-key-01"};
const provider=calls=>createJevTransport("synthetic-key",async (_,init)=>{
  calls.count++;
  const body=JSON.parse(init.body);
  assert.doesNotMatch(JSON.stringify(body),/candidate@example|Guest Name|hidden-content/);
  return Response.json({model:HOSTED_REVIEW_MODEL,answers:Object.fromEntries(Object.keys(body.questions).map(k=>[k,{type:"choice",choice:k.startsWith("rating")?"r3":k.startsWith("support")?"b0":Object.keys(body.questions[k].criteria).find(x=>/^r3b/.test(x))??"absent"}])),
    usage:{input_tokens:100,output_tokens:10}});
});
async function guestCall(handler,path,body,cookie="",ip="203.0.113.42") {
  const r=await handler(req("guest/"+path,body,cookie),ip);
  return {status:r.status,value:await r.json(),cookie:r.headers.get("Set-Cookie")};
}
async function accountArgs(db,uid) {
  const call=operations(db,uid,origin,true,true);
  const {drafts:[sample]}=await call("workspace",{});
  await call("draft_save",{id:sample.id,revision:sample.revision,folderId:sample.folderId,name:"Fixture",design:sample.design,children:snapshot.children});
  return {target:{id:sample.id,revision:sample.revision+1},consent:true,idempotencyKey:"account-mcp-key-01"};
}
test("guest trial is opaque, consented, one credit and owner isolated",async()=>{
  const db=database(),calls={count:0},handler=createGuestReviewHandler(db,provider(calls));
  assert.equal((await guestCall(handler,"session",{consent:false})).status,400);
  assert.equal((await guestCall(handler,"quote",args)).status,401);
  const issued=await guestCall(handler,"session",{consent:true});
  assert.equal(issued.status,200,JSON.stringify(issued.value));
  assert.match(issued.cookie,/^__Host-resume-review-trial=[a-f0-9]{64}; Path=\/; Secure; HttpOnly; SameSite=Strict;/);
  const cookie=issued.cookie.split(";")[0],rawToken=cookie.split("=")[1];
  assert.equal(issued.value.balance.available,1);
  assert.equal(issued.value.resetAt,null);
  assert.equal((await guestCall(handler,"session",{consent:true})).status,429);
  assert.equal((await guestCall(handler,"session",{consent:true},cookie)).cookie,null);
  const quote=(await guestCall(handler,"quote",args,cookie)).value;
  assert.equal(quote.cost,1);
  const start=await guestCall(handler,"start",{...args,quoteDigest:quote.quoteDigest,expiresAt:quote.expiresAt},cookie);
  assert.equal(start.status,200,JSON.stringify(start.value));
  assert.equal(start.value.status,"committed",JSON.stringify(start.value));
  assert.equal(start.value.result.quality.score,75);
  assert.deepEqual(start.value.balance,{available:0,reserved:0,committed:1});
  assert.equal(calls.count,1);
  assert.equal((await guestCall(handler,"status",{jobId:start.value.jobId})).status,401);
  const other=await guestCall(handler,"session",{consent:true},"","203.0.113.43");
  assert.equal((await guestCall(handler,"status",{jobId:start.value.jobId},other.cookie.split(";")[0],"203.0.113.43")).status,404);
  const next={...args,idempotencyKey:"guest-synthetic-key-02",snapshot:{children:[{id:"v2",type:"paragraph",text:"Go developer"}]}};
  const q2=(await guestCall(handler,"quote",next,cookie)).value;
  assert.equal(q2.available,0);
  assert.equal((await guestCall(handler,"start",{...next,quoteDigest:q2.quoteDigest,expiresAt:q2.expiresAt},cookie)).status,429);
  const account=createReviewHandler(db,provider(calls));
  const accountStatus=await account(req("status",{jobId:start.value.jobId}),"synthetic-account");
  assert.equal(accountStatus.status,404);
  const stored=(await Promise.all(["review_guest_sessions","review_guest_networks","review_guest_salts","review_credit_events"].map(t=>db.prepare("SELECT * FROM "+t).all()))).map(x=>x.results);
  assert.ok(!JSON.stringify(stored).includes(rawToken));
  assert.ok(!JSON.stringify(stored).includes("203.0.113"));
  assert.equal((await db.prepare("SELECT COUNT(*) n FROM revisions").first()).n,0);
  // Simulate expiry of the private result, retaining one-time credit tombstone.
  await db.prepare("UPDATE review_results SET created_at=? WHERE job_id=?").bind(Date.now()-86400001,start.value.jobId).run();
  const expired=await guestCall(handler,"status",{jobId:start.value.jobId},cookie);
  assert.equal(expired.value.result,undefined);
  assert.equal(expired.value.resultUnavailable,true);
  assert.equal((await db.prepare("SELECT COUNT(*) n FROM review_results").first()).n,0);
});
test("new IPv6 address in same network cannot mint a second trial; expired session and salt removed",async()=>{
  const db=database();
  const now=Date.UTC(2026,11,28,8);
  const original=await issueGuestTrial(db,req("guest/session",{consent:true}),"2001:db8:42:11::1",now);
  await assert.rejects(issueGuestTrial(db,req("guest/session",{consent:true}),"2001:db8:42:11:ab::2",now),/GUEST_TRIAL_RATE_LIMIT/);
  assert.ok(await readGuestTrial(db,req("guest/usage",{},original.cookie.split(";")[0]),now));
  await reapGuestPrivacy(db,now+31*86400000);
  assert.equal(await readGuestTrial(db,req("guest/usage",{},original.cookie.split(";")[0]),now+31*86400000),null);
  assert.equal((await db.prepare("SELECT count(*) n FROM review_guest_salts").first()).n,0);
  assert.equal((await db.prepare("SELECT count(*) n FROM review_guest_networks").first()).n,0);
});
test("MCP narrow review scope only; same account replay and credits across web/MCP",async()=>{
  const db=database(),calls={count:0},uid="synthetic-mcp-account";
  const args=await accountArgs(db,uid),service=createReviewHandler(db,provider(calls));
  const mcp=(req,uid)=>service(req,uid,"mcp");
  const old={uid,scopes:["read","write"]},auth={uid,scopes:["read","review"]};
  assert.equal(hasReviewScope(old.scopes),false);
  assert.equal((await invokeReviewMcp(old,"review_quote",args,origin,mcp)).status,403);
  assert.equal((await invokeReviewMcp(auth,"review_quote",{...args,consent:false},origin,mcp)).status,400);
  const quote=await (await invokeReviewMcp(auth,"review_quote",args,origin,mcp)).json();
  assert.equal(quote.cost,1);
  const start={...args,quoteDigest:quote.quoteDigest,expiresAt:quote.expiresAt};
  const result=await (await invokeReviewMcp(auth,"review_start",start,origin,mcp)).json();
  assert.equal(result.status,"committed",JSON.stringify(result));
  const web=await (await service(req("start",start),uid)).json();
  assert.equal(web.jobId,result.jobId);
  assert.equal(calls.count,1);
  assert.equal(web.balance.available,4);
  assert.equal((await db.prepare("SELECT channel FROM review_attempts").first()).channel,"mcp");
  const history=await (await invokeReviewMcp(auth,"review_history",{target:args.target},origin,mcp)).json();
  assert.equal(history.items.length,1);
  assert.equal(history.items[0].qualityScore,75);
  assert.equal(history.items[0].jobId,result.jobId);
  assert.doesNotMatch(JSON.stringify(history),/candidate@example|Built a SQL/);
  const foreign=await (await invokeReviewMcp({...auth,uid:"foreign-mcp-account"},"review_history",{},origin,mcp)).json();
  assert.equal(foreign.items.length,0);
  assert.equal((await service(req("delete",{jobId:result.jobId,confirm:false}),uid)).status,400);
  assert.equal((await service(req("delete",{jobId:result.jobId,confirm:true}),uid,"mcp")).status,404);
  assert.equal((await service(req("delete",{jobId:result.jobId,confirm:true}),uid)).status,200);
  const after=await (await service(req("status",{jobId:result.jobId}),uid)).json();
  assert.equal(after.result,undefined);
  assert.equal(after.balance.committed,1);
  assert.equal((await (await invokeReviewMcp(auth,"review_history",{},origin,mcp)).json()).items.length,0);
  // The actual OAuth metadata still omits the dark review scope.
  const meta=await handle(new Request(origin+"/.well-known/oauth-authorization-server"),{DB:db},true);
  assert.ok(!(await meta.json()).scopes_supported.includes("review"));
});
test("finite provider allowance blocks extra dispatch even across different account and guest channels",async()=>{
  const db=database(),calls={count:0},allowance={id:"synthetic-free-budget-v1",maxCalls:1,maxInputTokens:64000};
  const account=createReviewHandler(db,provider(calls),allowance);
  const input=await accountArgs(db,"synthetic-budget-account");
  const quote=await (await account(req("quote",input),"synthetic-budget-account")).json();
  const result=await (await account(req("start",{...input,quoteDigest:quote.quoteDigest,expiresAt:quote.expiresAt}),"synthetic-budget-account")).json();
  assert.equal(result.status,"committed");
  const guest=createGuestReviewHandler(db,provider(calls),allowance);
  const issued=await guestCall(guest,"session",{consent:true});
  const cookie=issued.cookie.split(";")[0];
  const q=(await guestCall(guest,"quote",args,cookie)).value;
  const blocked=await guestCall(guest,"start",{...args,quoteDigest:q.quoteDigest,expiresAt:q.expiresAt},cookie);
  assert.equal(blocked.value.status,"released",JSON.stringify(blocked.value));
  assert.equal(blocked.value.releaseReason,"provider-budget-exhausted");
  assert.equal(blocked.value.balance.available,1);
  assert.equal(calls.count,1);
  await assert.rejects(reserveFreeProviderDispatch(db,{...allowance,maxCalls:100,maxInputTokens:6400000}),/PROVIDER_BUDGET_EXHAUSTED/);
});
test("real D1 finite global dispatch allowance and guest network issuance are atomic under contention",async()=>{
  const mf=new Miniflare(await convertV4MiniflareOptions({compatibilityDate:"2026-05-01",modules:true,script:'export default {fetch(){return new Response("offline")}}',d1Databases:["DB"]}));
  try {
    const db=await mf.getD1Database("DB");
    for(const path of ["../migrations/0002_review_ledger.sql","../migrations/0003_review_usage.sql","../migrations/0004_review_guest_trials.sql","../migrations/0005_review_job_progress.sql"]) {
      const statements=readFileSync(new URL(path,import.meta.url),"utf8").replace(/^--.*$/gm,"").trim().split(/\n(?=CREATE )/);
      await db.batch(statements.map(sql=>db.prepare(sql)));
    }
    const budget={id:"synthetic-d1-provider-budget",maxCalls:3,maxInputTokens:128000};
    const replies=await Promise.allSettled(Array.from({length:4},()=>reserveFreeProviderDispatch(db,budget)));
    assert.equal(replies.filter(x=>x.status==="fulfilled").length,2);
    const guestReps=await Promise.allSettled(Array.from({length:3},()=>issueGuestTrial(db,req("guest/session",{consent:true}),"203.0.113.42")));
    assert.equal(guestReps.filter(x=>x.status==="fulfilled").length,1);
    const calls={count:0}, fullRoute=createGuestReviewHandler(db,provider(calls),{id:"synthetic-d1-guest-budget",maxCalls:1,maxInputTokens:64000});
    const issued=await guestCall(fullRoute,"session",{consent:true},"","203.0.113.44");
    assert.equal(issued.status,200,JSON.stringify(issued.value));
    const cookie=issued.cookie.split(";")[0];
    const q=(await guestCall(fullRoute,"quote",args,cookie,"203.0.113.44")).value;
    const result=await guestCall(fullRoute,"start",{...args,quoteDigest:q.quoteDigest,expiresAt:q.expiresAt},cookie,"203.0.113.44");
    assert.equal(result.value.status,"committed",JSON.stringify(result.value));
    assert.equal(result.value.result.quality.score,75);
    assert.equal(calls.count,1);
    assert.deepEqual(result.value.balance,{available:0,reserved:0,committed:1});
  } finally {await mf.dispose();}
});

test("MCP optional job: omitted means verified quality, blank structured lens rejected, confirmed job yields both for one shared credit",async()=>{
 const db=database(),calls={count:0},uid="synthetic-mcp-optional-job";
 const args=await accountArgs(db,uid),service=createReviewHandler(db,provider(calls));
 const mcp=(request,owner)=>service(request,owner,"mcp"),auth={uid,scopes:["read","review"]};
 const send=async(tool,body)=>{const res=await invokeReviewMcp(auth,tool,body,origin,mcp);return {status:res.status,value:await res.json()}};
 const blank=await send("review_quote",{...args,job:{confirmed:true,text:"   ",criteria:[]}});
 assert.equal(blank.status,400);assert.equal(calls.count,0);
 const quote=await send("review_quote",args);assert.equal(quote.value.cost,1);assert.equal(calls.count,0);
 const qualityArgs={...args,quoteDigest:quote.value.quoteDigest,expiresAt:quote.value.expiresAt};
 const quality=(await send("review_start",qualityArgs)).value;
 assert.equal(quality.status,"committed");assert.equal(quality.result.quality.score,75);
 assert.equal(quality.result.match,null);assert.equal(quality.result.jdLensHash,undefined);
 assert.equal(calls.count,1);assert.equal(quality.balance.available,4);
 assert.equal((await send("review_start",qualityArgs)).value.jobId,quality.jobId);assert.equal(calls.count,1);
 const withJob={...args,idempotencyKey:"optional-match-synthetic-key",job:{confirmed:true,text:"SQL",criteria:[{id:"sql",start:0,end:3,dimension:"mandatory_requirements"}]}};
 const matchQuote=await send("review_quote",withJob);assert.equal(matchQuote.value.cost,1);
 const matchArgs={...withJob,quoteDigest:matchQuote.value.quoteDigest,expiresAt:matchQuote.value.expiresAt};
 const match=(await send("review_start",matchArgs)).value;
 assert.equal(match.status,"committed");assert.equal(match.result.quality.score,75);assert.equal(match.result.match.score,75);
 assert.equal(calls.count,3);assert.equal(match.balance.available,3);
 assert.equal((await send("review_start",matchArgs)).value.jobId,match.jobId);assert.equal(calls.count,3);
 const web=await service(req("usage",{}),uid);assert.equal((await web.json()).balance.available,3);
});

test("guest optional job match uses one trial and exact two mock calls; blank invalid lens spends nothing",async()=>{
 const db=database(),calls={count:0},handler=createGuestReviewHandler(db,provider(calls));
 const trial=await guestCall(handler,"session",{consent:true});const cookie=trial.cookie.split(";")[0];
 assert.equal((await guestCall(handler,"quote",{...args,job:{confirmed:true,text:" ",criteria:[]}},cookie)).status,400);
 assert.equal(calls.count,0);
 const matchArgs={...args,job:{confirmed:true,text:"SQL",criteria:[{id:"sql",start:0,end:3,dimension:"mandatory_requirements"}]}};
 const quote=(await guestCall(handler,"quote",matchArgs,cookie)).value;
 assert.equal(quote.cost,1);assert.equal(calls.count,0);
 const start={...matchArgs,quoteDigest:quote.quoteDigest,expiresAt:quote.expiresAt};
 const result=(await guestCall(handler,"start",start,cookie)).value;
 assert.equal(result.status,"committed");assert.equal(result.result.quality.score,75);assert.equal(result.result.match.score,75);
 assert.equal(result.balance.committed,1);assert.equal(result.balance.available,0);assert.equal(calls.count,2);
 assert.equal((await guestCall(handler,"start",start,cookie)).value.jobId,result.jobId);
 assert.equal(calls.count,2);
});
