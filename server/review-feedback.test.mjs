import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { database } from "./local-db.ts";
import { operations } from "./service.ts";
import { handle } from "./worker.ts";
import { localReviewRoute } from "./review-local-results.ts";
import { reviewFeedbackRoute } from "./review-feedback.ts";
import { prepareReviewRevision } from "./review-source.ts";
import { reviewResume, QUALITY_DIMENSIONS } from "./review-engine.ts";
import { createReviewHandler } from "./review-hosted.ts";
import { createJevTransport, HOSTED_REVIEW_MODEL } from "./review-hosted-provider.ts";
import { fetchReviewFeedback,writeReviewFeedback } from "../web/review-feedback-api.ts";
import { evidenceKey } from "../packages/review/evidence-identity.ts";
import { reviewSuggestions } from "../packages/review/suggestions.ts";
const origin="https://resume.test";
const request=(path,body,headers={})=>new Request(origin+"/api/reviews/"+path,{method:"POST",headers:{Origin:origin,"Content-Type":"application/json",...headers},body:JSON.stringify(body)});
const route=(db,uid,action,body)=>reviewFeedbackRoute(request("feedback/"+action,body),db,uid);
const spanA={blockId:"visible",start:0,end:5,quote:"Built"},spanB={blockId:"visible",start:8,end:17,quote:"reporting"};
const loc=({blockId,start,end})=>({blockId,start,end});
const count=async(db,t)=>(await db.prepare("SELECT count(*) n FROM "+t).first()).n;
async function snapshot(db) {
  const tables=["workspaces","revisions","publications","published_pdf_artifacts","review_credit_grants","review_credit_allocations","review_credit_events","review_jobs","review_results","review_attempts","local_review_results"];
  return Object.fromEntries(await Promise.all(tables.map(async t=>[t,(await db.prepare("SELECT * FROM "+t).all()).results])));
}
async function fixture(db,uid="owner-a",source="local",text="Built a reporting tool for a small team."){
  const ops=operations(db,uid,origin,true,true);
  const {drafts:[draft]}=await ops("workspace",{});
  const saved=await ops("draft_save",{id:draft.id,revision:draft.revision,folderId:draft.folderId,name:"Fictional",design:draft.design,children:[{id:"visible",type:"paragraph",text}]});
  const head=saved.drafts.find(d=>d.id===draft.id),target={id:head.id,revision:head.revision};
  let result,review;
  if(source==="local"){
    const revision=await prepareReviewRevision(db,uid,target);
    result=await reviewResume({revision},{async evaluateQuality(){return {providerId:"local-byok:jev",modelId:"fixture",quality:QUALITY_DIMENSIONS.map((d,i)=>({id:d.id,rating:3,evidence:[i%2===0?spanA:spanB]}))}}});
    const resp=await localReviewRoute(request("local/import",{target,result,confirm:true}),db,uid);
    assert.equal(resp.status,200,await resp.clone().text());review={source,id:(await resp.json()).record.id};
  }else{
    const mock=createJevTransport("synthetic-fixture-only",async (_,init)=>{
      const questions=JSON.parse(init.body).questions;
      return Response.json({model:HOSTED_REVIEW_MODEL,answers:Object.fromEntries(Object.keys(questions).map(k=>[k,{type:"choice",choice:k.startsWith("rating")?"r3":"b0"}])),usage:{input_tokens:100,output_tokens:10}});
    });
    const handler=createReviewHandler(db,mock);
    const input={target,consent:true,idempotencyKey:"feedback-synthetic-key-"+crypto.randomUUID()};
    const quoted=await handler(request("quote",input),uid);assert.equal(quoted.status,200);
    const {quoteDigest,expiresAt}=await quoted.json();
    const started=await handler(request("start",{...input,quoteDigest,expiresAt}),uid);assert.equal(started.status,200);
    const data=await started.json();assert.equal(data.status,"committed");result=data.result;review={source,id:data.jobId};
  }
  const evidence=[...new Map([...result.quality.dimensions,...(result.match?.dimensions??[])].flatMap(d=>d.evidence).map(s=>[evidenceKey(s),s])).values()];
  return {ops,head,target,result,review,evidence};
}
const action=(f,span,action="ignore",previous=null,requestId=crypto.randomUUID())=>({review:f.review,target:f.target,span:loc(span),action,expectedEventId:previous,requestId});
async function json200(response){assert.equal(response.status,200,await response.clone().text());return response.json()}
test("exact evidence dismissal/restoration persists append-only without changing content, scores or credits",async()=>{
  const db=database(),f=await fixture(db),before=await snapshot(db);
  assert.equal(f.evidence.length,2);
  const api=async(path,body)=>json200(await route(db,"owner-a",path.slice("feedback/".length),body));
  const keys=new Set(f.evidence.map(evidenceKey));
  assert.deepEqual(await fetchReviewFeedback(api,f.review,f.target,keys),{available:true,items:[]});
  const requestId=crypto.randomUUID();
  const ignored=await writeReviewFeedback(api,f.review,f.target,spanA,true,null,requestId);
  assert.equal(ignored.ignored,true);assert.deepEqual(ignored.span,loc(spanA));
  const replay=await writeReviewFeedback(api,f.review,f.target,spanA,true,null,requestId);
  assert.equal(replay.eventId,ignored.eventId);assert.equal(await count(db,"review_feedback_events"),1);
  const state=await fetchReviewFeedback(api,f.review,f.target,keys);assert.deepEqual(state.items,[ignored]);
  assert.equal(state.items.some(x=>evidenceKey(x.span)===evidenceKey(spanB)),false);
  const conflict=await route(db,"owner-a","action",action(f,spanA,"restore",null));
  assert.equal(conflict.status,409);
  const restored=await writeReviewFeedback(api,f.review,f.target,spanA,false,ignored.eventId);
  assert.equal(restored.ignored,false);assert.notEqual(restored.eventId,ignored.eventId);
  assert.equal(await count(db,"review_feedback_events"),2);
  const rows=(await db.prepare("SELECT * FROM review_feedback_events ORDER BY event_order").all()).results;
  assert.deepEqual(rows.map(r=>r.action),["ignore","restore"]);assert.equal(rows[1].previous_event_id,rows[0].event_id);
  assert.ok(!JSON.stringify(rows).includes("Built"));assert.ok(!JSON.stringify(rows).includes("reporting"));
  assert.deepEqual(await snapshot(db),before);
  const deleteResp=await localReviewRoute(request("local/delete",{target:f.target,id:f.review.id,confirm:true}),db,"owner-a");
  assert.equal(deleteResp.status,200);assert.equal(await count(db,"review_feedback_events"),0);
});
test("owner auth, exact spans, idempotency conflicts, stale/lock use, missing migration and historical reads fail safely",async()=>{
  const db=database(),f=await fixture(db),body=action(f,spanA);
  assert.equal((await route(db,"","action",body)).status,401);
  assert.equal((await route(db,"other","action",body)).status,404);
  assert.equal((await reviewFeedbackRoute(request("feedback/action",body,{Origin:"https://other.test"}),db,"owner-a")).status,403);
  assert.equal((await route(db,"owner-a","action",{...body,span:{...body.span,start:1}})).status,400);
  assert.equal((await route(db,"owner-a","action",{...body,span:loc({blockId:"fake",start:0,end:5})})).status,400);
  const accepted=await json200(await route(db,"owner-a","action",body));
  assert.equal((await route(db,"owner-a","action",{...body,span:loc(spanB)})).status,409);
  const locked=await f.ops("draft_lock",{...f.target,mode:"resume"}),r=locked.drafts.find(x=>x.id===f.target.id);
  assert.equal((await route(db,"owner-a","action",action(f,spanA,"restore",accepted.state.eventId))).status,409);
  const list=await json200(await route(db,"owner-a","list",{review:f.review,target:f.target}));assert.equal(list.items[0].ignored,true);
  const templ=await f.ops("draft_lock",{id:r.id,revision:r.revision,mode:"template"}),t=templ.drafts.find(x=>x.id===r.id);
  assert.equal((await route(db,"owner-a","action",action(f,spanA,"restore",accepted.state.eventId))).status,409);
  await f.ops("draft_lock",{id:t.id,revision:t.revision,mode:"unlocked"});
  assert.equal((await route(db,"owner-a","action",action(f,spanA,"restore",accepted.state.eventId))).status,409);
  db.exec("DROP TRIGGER delete_local_review_feedback");
  assert.deepEqual(await json200(await route(db,"owner-a","list",{review:f.review,target:f.target})),{available:false});
  assert.equal((await route(db,"owner-a","action",body)).status,503);
  assert.equal(await count(db,"review_feedback_events"),1);
});
test("hosted saved result owner feedback does not call provider/debit and deletion cascades",async()=>{
  const db=database(),f=await fixture(db,"owner-a","hosted"),before=await snapshot(db),span=f.evidence[0];
  const response=await json200(await route(db,"owner-a","action",action(f,span)));
  assert.equal(response.state.ignored,true);
  assert.deepEqual(await snapshot(db),before);
  const hosted=new Request(origin+"/api/reviews/delete",{method:"POST",headers:{Origin:origin,"Content-Type":"application/json"},body:JSON.stringify({jobId:f.review.id,confirm:true})});
  const handler=createReviewHandler(db,()=>{throw Error("Provider must not run")});
  assert.equal((await handler(hosted,"owner-a")).status,200);
  assert.equal(await count(db,"review_feedback_events"),0);
});
test("suggestion feedback is independently hashed, replayable and scoped to the exact suggestion in both review domains",async()=>{
  for(const source of ["local","hosted"]){
    const db=database(),f=await fixture(db,"suggestion-owner",source),suggestions=reviewSuggestions(f.result);
    assert.ok(suggestions.length>=1);
    const first=suggestions[0],legacy=action(f,first.span),suggestionAction={...legacy,suggestionId:first.id};
    const initially=await json200(await route(db,"suggestion-owner","list",{review:f.review,target:f.target,suggestions:true}));
    assert.deepEqual(initially.items,[]);
    assert.deepEqual(initially.suggestions.map(s=>({suggestionId:s.suggestionId,span:s.span,ignored:s.ignored,eventId:s.eventId})),suggestions.map(s=>({suggestionId:s.id,span:loc(s.span),ignored:false,eventId:null})));
    const before=await snapshot(db);
    assert.equal((await route(db,"foreign-owner","action",suggestionAction)).status,404);
    const ignored=await json200(await route(db,"suggestion-owner","action",suggestionAction));
    assert.equal(ignored.state.suggestionId,first.id);assert.equal(ignored.state.ignored,true);
    const replay=await json200(await route(db,"suggestion-owner","action",suggestionAction));
    assert.equal(replay.replayed,true);assert.equal(replay.state.eventId,ignored.state.eventId);
    const legacyState=await json200(await route(db,"suggestion-owner","action",{...legacy,requestId:crypto.randomUUID()}));
    assert.equal(legacyState.state.ignored,true);assert.notEqual(legacyState.state.eventId,ignored.state.eventId);
    const listed=await json200(await route(db,"suggestion-owner","list",{review:f.review,target:f.target,suggestions:true}));
    assert.equal(listed.suggestions[0].ignored,true);assert.equal(listed.suggestions[0].eventId,ignored.state.eventId);
    assert.equal((await route(db,"suggestion-owner","action",{...suggestionAction,suggestionId:"v1-unknown"})).status,400);
    const wrongSpan={...suggestionAction,span:{...loc(first.span),start:first.span.start+1}};
    assert.equal((await route(db,"suggestion-owner","action",wrongSpan)).status,400);
    const restored=await json200(await route(db,"suggestion-owner","action",{...suggestionAction,action:"restore",expectedEventId:ignored.state.eventId,requestId:crypto.randomUUID()}));
    assert.equal(restored.state.ignored,false);assert.equal(restored.state.suggestionId,first.id);
    const legacyList=await json200(await route(db,"suggestion-owner","list",{review:f.review,target:f.target}));
    assert.equal(Object.hasOwn(legacyList,"suggestions"),false);
    assert.equal(await count(db,"review_feedback_events"),3);
    assert.deepEqual(await snapshot(db),before);
  }
});
test("result deletion racing an evidence action wins without orphaned events",async()=>{
  const db=database(),f=await fixture(db),body=action(f,spanA);
  let raced=false;
  const wrapper={prepare(sql){const stmt=db.prepare(sql);if(!sql.startsWith("INSERT INTO review_feedback_events"))return stmt;
    return {bind(...args){const bound=stmt.bind(...args);return {async run(){
      if(!raced){raced=true;const deleted=await localReviewRoute(request("local/delete",{target:f.target,id:f.review.id,confirm:true}),db,"owner-a");assert.equal(deleted.status,200)}
      return bound.run();
    }}}}}};
  const response=await route(wrapper,"owner-a","action",body);
  assert.equal(response.status,404);
  assert.equal(await count(db,"review_feedback_events"),0);
  assert.equal(await count(db,"local_review_results"),0);
});
test("worker endpoint requires account auth and does not rely on hosted availability",async()=>{
  const db=database(),f=await fixture(db,"demo"),body=action(f,spanA);
  assert.equal((await handle(request("feedback/action",body),{DB:db},true)).status,401);
  const response=await handle(request("feedback/action",body,{Authorization:"Bearer dev"}),{DB:db},true);
  assert.equal(response.status,200,await response.clone().text());assert.equal(await count(db,"review_jobs"),0);
});
test("real D1 duplicate writes, competing versions, lock race and cleanup",async()=>{
  const mf=new Miniflare(await convertV4MiniflareOptions({compatibilityDate:"2026-05-01",modules:true,script:'export default {fetch(){return new Response("offline")}}',d1Databases:["DB"]}));
  try {
    const db=await mf.getD1Database("DB");
    for(const path of ["schema.sql","oauth.sql","../migrations/0002_review_ledger.sql","../migrations/0003_review_usage.sql","../migrations/0004_review_guest_trials.sql","../migrations/0005_review_job_progress.sql","../migrations/0006_local_review_results.sql","../migrations/0007_review_feedback_events.sql"]){
      const statements=readFileSync(new URL(path,import.meta.url),"utf8").replace(/^--.*$/gm,"").trim().split(/\n(?=CREATE )/);
      await db.batch(statements.map(sql=>db.prepare(sql)));
    }
    const f=await fixture(db,"d1-owner");
    const body=action(f,spanA),responses=await Promise.all(Array.from({length:5},()=>route(db,"d1-owner","action",body)));
    const saved=await Promise.all(responses.map(json200));assert.equal(new Set(saved.map(r=>r.state.eventId)).size,1);assert.equal(await count(db,"review_feedback_events"),1);
    const restore=action(f,spanA,"restore",saved[0].state.eventId);
    const competing=await Promise.all([route(db,"d1-owner","action",restore),route(db,"d1-owner","action",{...restore,requestId:crypto.randomUUID()})]);
    assert.deepEqual(competing.map(r=>r.status).sort(),[200,409]);assert.equal(await count(db,"review_feedback_events"),2);
    const [prompt]=reviewSuggestions(f.result);
    const dismiss={...action(f,prompt.span),suggestionId:prompt.id};
    const receipt=await json200(await route(db,"d1-owner","action",dismiss));
    assert.equal(receipt.state.ignored,true);
    assert.equal((await route(db,"d1-owner","action",{...dismiss,action:"restore",requestId:crypto.randomUUID()})).status,409);
    let raced=false;
    const wrapper={prepare(sql){const stmt=db.prepare(sql);if(!sql.startsWith("INSERT INTO review_feedback_events"))return stmt;
      return {bind(...args){const bound=stmt.bind(...args);return {async run(){if(!raced){raced=true;await f.ops("draft_lock",{...f.target,mode:"resume"})}return bound.run()}}}}}};
    const race=await route(wrapper,"d1-owner","action",action(f,spanB));assert.equal(race.status,409);assert.equal(await count(db,"review_feedback_events"),3);
    assert.equal((await route(db,"d1-owner","action",{...dismiss,action:"restore",requestId:crypto.randomUUID(),expectedEventId:receipt.state.eventId})).status,409);
    const locked=(await f.ops("workspace",{})).drafts.find(x=>x.id===f.target.id);
    await f.ops("draft_lock",{id:locked.id,revision:locked.revision,mode:"unlocked"});
    await f.ops("remove",{collection:"drafts",id:locked.id});
    assert.equal(await count(db,"review_feedback_events"),0);assert.equal(await count(db,"local_review_results"),0);assert.equal(await count(db,"review_jobs"),0);
  }finally{await mf.dispose()}
});

test("deleting hosted evidence removes its approval and preserves independently declared targets",async()=>{
  const db=database(),uid="hosted-tags-owner";
  const {review,target,evidence}=await fixture(db,uid,"hosted","Built a reporting tool with TypeScript.");
  const before=await snapshot(db);
  const post=body=>route(db,uid,"tags",{target,...body});
  const approval={action:"approve",review,proposalId:"skill-v1-typescript",span:loc(evidence[0]),expectedEventId:null,requestId:crypto.randomUUID()};
  const approved=await json200(await post(approval));
  assert.equal(approved.decisions[0].state,"approved");
  const intent=await json200(await post({action:"targets",targets:["TypeScript","Senior"],expectedEventId:null,requestId:crypto.randomUUID()}));
  assert.deepEqual(intent.targets,["TypeScript","Senior"]);
  assert.deepEqual(await snapshot(db),before);
  const handler=createReviewHandler(db,()=>{throw Error("No provider request allowed")});
  assert.equal((await handler(request("delete",{jobId:review.id,confirm:true}),uid)).status,200);
  assert.equal(await count(db,"review_tag_decisions"),0);
  assert.equal((await post(approval)).status,404);
  const remaining=await json200(await post({action:"list"}));
  assert.deepEqual(remaining.targets,intent.targets);
  assert.deepEqual(remaining.decisions,[]);
});
