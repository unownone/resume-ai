import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { database } from "./local-db.ts";
import { operations } from "./service.ts";
import { handle } from "./worker.ts";
import { localReviewRoute } from "./review-local-results.ts";
import { prepareReviewRevision, freezeReviewLens } from "./review-source.ts";
import { reviewResume, QUALITY_DIMENSIONS } from "./review-engine.ts";
import { deleteLocalReview,getLocalReview,listLocalReviews,saveLocalReview } from "../web/local-review-account-api.ts";
const origin="https://resume.test";
const request=(action,body,headers={})=>new Request(origin+"/api/reviews/local/"+action,{method:"POST",headers:{Origin:origin,"Content-Type":"application/json",...headers},body:JSON.stringify(body)});
const call=(db,uid,action,body)=>localReviewRoute(request(action,body),db,uid);
async function fixture(db,uid="owner-a",job=false) {
  const ops=operations(db,uid,origin,true,true);
  const {drafts:[draft]}=await ops("workspace",{});
  const saved=await ops("draft_save",{id:draft.id,revision:draft.revision,folderId:draft.folderId,name:"Synthetic",design:draft.design,
    children:[{id:"visible",type:"paragraph",text:"Built a reporting tool for a small team."},{id:"hidden",type:"paragraph",text:"Hidden text",hidden:true}]});
  const head=saved.drafts.find(d=>d.id===draft.id), target={id:head.id,revision:head.revision};
  const revision=await prepareReviewRevision(db,uid,target),span={blockId:"visible",start:0,end:5,quote:"Built"};
  const confirmedLens={confirmed:true,text:"Build reporting workflows",criteria:[{id:"criterion-1",start:0,end:25,dimension:"core_responsibilities"}]};
  const lens=job?await freezeReviewLens(confirmedLens):undefined;
  const result=await reviewResume({revision,...(lens?{job:lens}:{})},{
    async evaluateQuality(){return {providerId:"local-byok:jev",modelId:"synthetic-local",quality:QUALITY_DIMENSIONS.map(d=>({id:d.id,rating:3,evidence:[span]}))}},
    async evaluateMatch(){return {providerId:"local-byok:jev",modelId:"synthetic-local",match:[{id:"criterion-1",rating:3,evidence:[span]}]}}
  });
  return {ops,head,target,result,confirmedLens,body:{target,confirm:true,result,...(job?{confirmedLens}:{})}};
}
const count=async(db,t)=>(await db.prepare("SELECT count(*) n FROM "+t).first()).n;
async function snapshot(db) {
  const tables=["workspaces","revisions","publications","published_pdf_artifacts","review_credit_grants","review_credit_allocations","review_credit_events","review_jobs","review_results","review_attempts"];
  const stored={};
  for(const table of tables)stored[table]=(await db.prepare("SELECT * FROM "+table).all()).results;
  return stored;
}
test("explicit account import, read and delete are idempotent, isolated and free; offline result remains self-reported",async()=>{
  const db=database(),uid="owner-a",f=await fixture(db,uid),before=await snapshot(db);
  const api=async(path,body)=>{const r=await call(db,uid,path.replace("local/",""),body);assert.equal(r.status,200,await r.clone().text());return r.json()};
  assert.equal((await call(db,"","import",f.body)).status,401);
  assert.equal((await localReviewRoute(request("import",f.body,{Origin:"https://other.test"}),db,uid)).status,403);
  assert.equal((await call(db,uid,"import",{...f.body,confirm:false})).status,400);
  assert.equal((await call(db,"other","import",f.body)).status,404);
  const saved=await saveLocalReview(api,f.target,f.result);
  assert.equal(saved.trust,"self-reported");assert.equal(saved.source,"local-byok");assert.equal(saved.qualityScore,75);
  assert.equal((await saveLocalReview(api,f.target,f.result)).id,saved.id);
  assert.equal(await count(db,"local_review_results"),1);
  assert.deepEqual(await listLocalReviews(api,f.target.id),[saved]);
  assert.deepEqual(await getLocalReview(api,saved),f.result);
  assert.equal((await call(db,"other","get",{draftId:f.target.id,id:saved.id})).status,404);
  assert.equal((await call(db,"other","list",{draftId:f.target.id})).status,404);
  assert.equal((await call(db,"other","delete",{target:f.target,id:saved.id,confirm:true})).status,404);
  assert.deepEqual(await snapshot(db),before);
  await deleteLocalReview(api,f.target,saved.id);
  assert.deepEqual(await listLocalReviews(api,f.target.id),[]);
  assert.deepEqual(await snapshot(db),before);
});
test("local job-match save requires independently frozen exact lens and rejects forged or hidden evidence",async()=>{
  const db=database(),f=await fixture(db,"owner-a",true);
  const noLens={target:f.target,confirm:true,result:f.result};
  assert.equal((await call(db,"owner-a","import",noLens)).status,400);
  assert.equal((await call(db,"owner-a","import",{...f.body,confirmedLens:{...f.confirmedLens,text:"Wrong reporting workflows"}})).status,400);
  const bad=structuredClone(f.body);bad.result.quality.dimensions[0].assessments[0].evidence[0]={blockId:"hidden",start:0,end:6,quote:"Hidden"};
  assert.equal((await call(db,"owner-a","import",bad)).status,400);
  const wrongQuality=structuredClone(f.body);wrongQuality.result.quality.dimensions[0].assessments[0].id="made-up";
  assert.equal((await call(db,"owner-a","import",wrongQuality)).status,400);
  assert.equal((await call(db,"owner-a","import",{...f.body,result:{...f.result,verified:true}})).status,400);
  const wrong=structuredClone(f.body);wrong.result.match.dimensions.find(x=>x.assessments.length).assessments[0].id="other";
  assert.equal((await call(db,"owner-a","import",wrong)).status,400);
  const response=await call(db,"owner-a","import",f.body);assert.equal(response.status,200,await response.clone().text());
  const stored=(await db.prepare("SELECT * FROM local_review_results").first());
  assert.equal(stored.lens_hash,f.result.jdLensHash);
  assert.ok(!JSON.stringify(stored).includes(f.confirmedLens.text),"raw job lens not stored");
});
test("stale and locked writes fail closed; historical reads remain available; draft deletion removes private sidecar",async()=>{
  const db=database(),f=await fixture(db,"owner-a");
  const saved=await (await call(db,"owner-a","import",f.body)).json();
  const locked=await f.ops("draft_lock",{...f.target,mode:"resume"});
  const l=locked.drafts.find(d=>d.id===f.target.id),target={id:l.id,revision:l.revision};
  assert.equal((await call(db,"owner-a","import",f.body)).status,409);
  assert.equal((await call(db,"owner-a","delete",{target,id:saved.record.id,confirm:true})).status,409);
  assert.equal((await call(db,"owner-a","get",{draftId:l.id,id:saved.record.id})).status,200);
  const template=await f.ops("draft_lock",{...target,mode:"template"});
  const t=template.drafts.find(d=>d.id===l.id);
  assert.equal((await call(db,"owner-a","delete",{target:{id:t.id,revision:t.revision},id:saved.record.id,confirm:true})).status,409);
  const unlocked=await f.ops("draft_lock",{id:t.id,revision:t.revision,mode:"unlocked"});
  const u=unlocked.drafts.find(d=>d.id===t.id);
  assert.equal((await call(db,"owner-a","import",f.body)).status,409);
  await f.ops("remove",{collection:"drafts",id:u.id});
  assert.equal(await count(db,"local_review_results"),0);
});
test("unapplied or incomplete migration makes account storage unavailable without accepting writes",async()=>{
  const db=database(),f=await fixture(db,"owner-a");
  let checked=await call(db,"owner-a","availability",{});
  assert.deepEqual(await checked.json(),{available:true});
  // Simulate partially applied D1 migration in a disposable SQLite only.
  db.exec("DROP TRIGGER delete_revision_local_reviews");
  checked=await call(db,"owner-a","availability",{});
  assert.deepEqual(await checked.json(),{available:false});
  for(const [action,body] of [["import",f.body],["list",{draftId:f.target.id}],["get",{draftId:f.target.id,id:"lr_00000000-0000-4000-8000-000000000001"}],["delete",{target:f.target,id:"lr_00000000-0000-4000-8000-000000000001",confirm:true}]]) {
    const response=await call(db,"owner-a",action,body);
    assert.equal(response.status,503);
    assert.deepEqual(await response.json(),{error:"LOCAL_REVIEW_STORAGE_DISABLED"});
  }
  assert.equal(await count(db,"local_review_results"),0);
  db.exec("DROP TABLE local_review_results");
  assert.deepEqual(await (await call(db,"owner-a","availability",{})).json(),{available:false});
  assert.equal((await call(db,"","availability",{})).status,401);
});
test("HTTP worker route is owner-auth only and remains independent of dark hosted gate",async()=>{
  const db=database(),f=await fixture(db,"demo");
  assert.equal((await handle(request("import",f.body),{DB:db},true)).status,401);
  const response=await handle(request("import",f.body,{Authorization:"Bearer dev"}),{DB:db},true);
  assert.equal(response.status,200,await response.clone().text());
  assert.equal(await count(db,"review_jobs"),0);
});
test("real D1 duplicate concurrent imports settle once; current revision/lock guard wins race",async()=>{
  const mf=new Miniflare(await convertV4MiniflareOptions({compatibilityDate:"2026-05-01",modules:true,script:'export default {fetch(){return new Response("offline")}}',d1Databases:["DB"]}));
  try{
    const db=await mf.getD1Database("DB");
    for(const path of ["schema.sql","oauth.sql","../migrations/0002_review_ledger.sql","../migrations/0003_review_usage.sql","../migrations/0004_review_guest_trials.sql","../migrations/0005_review_job_progress.sql","../migrations/0006_local_review_results.sql"]){
      const statements=readFileSync(new URL(path,import.meta.url),"utf8").replace(/^--.*$/gm,"").trim().split(/\n(?=CREATE )/);
      await db.batch(statements.map(sql=>db.prepare(sql)));
    }
    const f=await fixture(db,"owner-d1");
    const replies=await Promise.all(Array.from({length:5},()=>call(db,"owner-d1","import",f.body)));
    for(const r of replies)assert.equal(r.status,200,await r.clone().text());
    const records=await Promise.all(replies.map(r=>r.json()));assert.equal(new Set(records.map(x=>x.record.id)).size,1);
    assert.equal(records.filter(x=>!x.replayed).length,1);
    const changed={...f.body,result:{...f.result,modelId:"synthetic-other"}};
    let raced=false;
    const racedDb={prepare(sql){
      const stmt=db.prepare(sql);
      if(!sql.startsWith("INSERT INTO local_review_results"))return stmt;
      return {bind(...args){const bound=stmt.bind(...args);return {async run(){
        if(!raced){raced=true;await f.ops("draft_lock",{...f.target,mode:"resume"})}
        return bound.run();
      }}}};
    }};
    const rejected=await call(racedDb,"owner-d1","import",changed);
    assert.equal(rejected.status,409,await rejected.clone().text());
    assert.equal(await count(db,"local_review_results"),1);
    assert.equal(await count(db,"review_jobs"),0);
    assert.equal(await count(db,"review_credit_grants"),0);
    const head=(await f.ops("workspace",{})).drafts.find(d=>d.id===f.target.id);
    await f.ops("draft_lock",{id:head.id,revision:head.revision,mode:"unlocked"});
    await f.ops("remove",{collection:"drafts",id:head.id});
    assert.equal(await count(db,"local_review_results"),0);
  }finally{await mf.dispose()}
});
