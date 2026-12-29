import assert from "node:assert/strict";
import test from "node:test";
import { systemOneJudge, SYSTEM_ONE_PROMPT, planSystemOneReviewCalls } from "./review-system-one.ts";
import { reviewResume } from "./review-engine.ts";
import { freezeReviewLens } from "./review-source.ts";

const revision = { id: "fiction:1", hash: "fictional-digest", blocks: [
  { id: "abc", section: "experience", text: "Led the migration of a reporting database.", visible: true },
] };
const model = "synthetic-v1";
const answer = request => ({
  model, answers: Object.fromEntries(Object.keys(request.questions).map(key =>
    [key, { type: "choice", choice: key.startsWith("rating") ? "r3" : key.startsWith("support") ? "b0" : Object.keys(request.questions[key].criteria).find(k=>/^r3b/.test(k))??"absent" }])),
});

test("offline System One choice fixture keeps quality separate, grounded and explicitly labelled", async () => {
  const calls = [];
  const judge = systemOneJudge({ mode: "fixture", model, evaluate: async request => {
    calls.push(request);
    return answer(request);
  } });
  const job = await freezeReviewLens({ text: "Migrate reports", confirmed: true,
    criteria: [{ id: "a", start: 0, end: 15, dimension: "core_responsibilities" }] });
  const result = await reviewResume({ revision, job }, judge);
  assert.equal(result.status, "complete");
  assert.equal(result.providerId, "fixture");
  assert.equal(result.quality.score, 75);
  assert.equal(result.match.score, 75);
  assert.equal(result.artifactIntegrity.status, "unverified");
  assert.equal(calls.length, 2);
  assert.doesNotMatch(JSON.stringify(calls[0]), /Migrate reports|fictional-digest/);
  assert.deepEqual(calls[1].state.items, ["Migrate reports"]);
  assert.equal(result.match.dimensions.find(d => d.id === "core_responsibilities").evidence[0].blockId, "abc");
  await assert.rejects(reviewResume({ revision }, judge));
});

test("missing, ambiguous, invented, late and model-drift answers cannot complete", async () => {
  for (const mutate of [
    r => delete r.answers.rating0, r => r.answers.rating0.choice = "uncertain",
    r => r.answers.support0.choice = "b999", r => r.model = "other",
    r => r.answers.extra = { type: "choice", choice: "r4" },
  ]) {
    const judge = systemOneJudge({ mode: "fixture", model, evaluate: async input => {
      const result = answer(input);
      mutate(result);
      return result;
    } });
    await assert.rejects(reviewResume({ revision }, judge));
  }
  const controller = new AbortController();
  const judge = systemOneJudge({ mode: "fixture", model, signal: controller.signal,
    evaluate: () => new Promise(() => controller.abort()) });
  await assert.rejects(reviewResume({ revision }, judge));
  assert.throws(() => systemOneJudge({ mode: "fixture", model: "jev-latest", evaluate: answer }));
});

test("actual explicit below-minimum proof is distinct from missing evidence and requires independent source verifier", async () => {
  const job=await lens("Hold a current registered nurse license");
  const r={...revision,blocks:fixtureBlocks(1,()=>"I do not hold a current registered nurse license.")};
  for (const [choice, status] of [["d0b0", "gap"], ["absent", "unresolved"]]) {
    const calls=[];
    const judge=systemOneJudge({mode:"fixture",model,evaluate:async request=>{
      calls.push(request);const result=answer(request);
      if(result.answers.joint0_0)result.answers.joint0_0.choice=choice;
      if(result.answers.final0)result.answers.final0.choice="n0b0";
      return result;
    }});
    const result=await reviewResume({revision:r,job},judge);
    assert.equal(result.criticalRequirementStatus,status);assert.equal(calls.length,choice==="absent"?2:3);
    assert.equal(planSystemOneReviewCalls({revision:r,job},model),3);
  }
});

test("negative quality ratings with exact adverse evidence are accepted, unsupported ratings never are", async () => {
  const adverse = {...revision,blocks:[{id:"weak",section:"experience",text:"Responsible for various tasks and other activities.",visible:true}]};
  for(const r of ["r0","r1"]) {
    const diagnostics=[];
    const judge=systemOneJudge({mode:"fixture",model,onDiagnostic:x=>diagnostics.push(x),
      evaluate:async request=>{const result=answer(request);result.answers.rating0.choice=r;return result;}});
    const result=await reviewResume({revision:adverse},judge);
    assert.equal(result.status,"complete");
    const dim=result.quality.dimensions.find(d=>d.id==="evidence_and_outcomes");
    assert.equal(dim.rating,Number(r.slice(1)));
    assert.deepEqual(dim.evidence,[{blockId:"weak",start:0,end:adverse.blocks[0].text.length,quote:adverse.blocks[0].text}]);
    assert.deepEqual(diagnostics,[]);
  }
});
test("a local diagnostic hook cannot convert invalid answers into accepted results or expose selected values", async () => {
  const diagnostics=[];
  const judge=systemOneJudge({mode:"fixture",model,onDiagnostic:x=>{diagnostics.push(x);throw Error("ignored callback failure");},
    evaluate:async request=>{const result=answer(request);result.answers.support0.choice="provider-private-text";return result;}});
  await assert.rejects(reviewResume({revision},judge),{message:"provider_failed"});
  assert.deepEqual(diagnostics,[{stage:"quality",code:"support_invalid",itemIndex:0}]);
});


async function lens(text,dimension="mandatory_requirements") {return freezeReviewLens({text,confirmed:true,criteria:[{id:"c",start:0,end:text.length,dimension}]});}
function fixtureBlocks(n,text=(i)=>"Synthetic visible context "+i) {return Array.from({length:n},(_,i)=>({id:"b"+i,section:"experience",text:text(i),visible:true}));}
test("small atomic joint choice pairs rating and all exact blocks; no separate absence or support votes",async()=>{
  assert.equal(SYSTEM_ONE_PROMPT,"editor-choice-v5");const r={...revision,blocks:fixtureBlocks(3,i=>["Skills: SQL only","Built SQL indexes on reporting database","Kubernetes learning goal"][i])};const job=await lens("Use SQL in reporting workflows");const calls=[];
  const judge=systemOneJudge({mode:"fixture",model,evaluate:async req=>{calls.push(req);const res=answer(req);if(res.answers.joint0_0)res.answers.joint0_0.choice="r1b0";return res;}});
  const result=await reviewResume({revision:r,job},judge);assert.equal(result.status,"complete");assert.equal(result.match.score,25);assert.equal(calls.length,2);assert.equal(planSystemOneReviewCalls({revision:r,job},model),3);
  assert.deepEqual(calls[1].state.blocks,r.blocks.map(b=>b.text));assert.deepEqual(calls[1].state.blockIndices,[0,1,2]);
  const q=calls[1].questions.joint0_0;assert.deepEqual(Object.keys(calls[1].questions),["joint0_0"]);assert.equal(Object.keys(q.criteria).length,26);assert.ok(Object.hasOwn(q.criteria,"r4b2"));assert.ok(Object.hasOwn(q.criteria,"d2b2"));assert.doesNotMatch(JSON.stringify(calls[0]),/Use SQL/);
  const item=result.match.dimensions.find(d=>d.id==="mandatory_requirements").assessments[0];assert.equal(item.rating,1);assert.deepEqual(item.evidence,[{blockId:"b0",start:0,end:r.blocks[0].text.length,quote:r.blocks[0].text}]);
});
// Exact V4/V5 failing cases: topical adjacency may be explicit absence;
// mention alone may rate r1 with exact source, neither can conflict with a
// separately generated support answer because there is none.
for(const [text,choice,expected] of [["Skills: TypeScript, SQL, monitoring.","r1b0",25],["Configured service dashboards and documented troubleshooting steps.","absent",0]])test("atomic choice accepts legitimate mention/absence without false contradiction: "+choice,async()=>{
 const r={...revision,blocks:fixtureBlocks(1,()=>text)};const job=await lens(choice==="absent"?"Maintain operational handoffs":"Use SQL in reporting workflows","core_responsibilities");const judge=systemOneJudge({mode:"fixture",model,evaluate:async req=>{const res=answer(req);if(res.answers.joint0_0)res.answers.joint0_0.choice=choice;return res;}});const out=await reviewResume({revision:r,job},judge);assert.equal(out.match.score,expected);assert.equal(out.match.dimensions.find(d=>d.id==="core_responsibilities").evidence.length,choice==="absent"?0:1);
});
for(const [choice,code] of [["r3b999","joint_invalid"],["d4b0","joint_invalid"],["r5b0","joint_invalid"],["r3_b0","joint_invalid"],["uncertain","joint_uncertain"],["provider-private-value","joint_invalid"]])test("atomic direct fails closed "+choice,async()=>{
 const diagnostics=[],job=await lens("Build services");const judge=systemOneJudge({mode:"fixture",model,onDiagnostic:x=>diagnostics.push(x),evaluate:async req=>{const res=answer(req);if(res.answers.joint0_0)res.answers.joint0_0.choice=choice;return res;}});await assert.rejects(reviewResume({revision,job},judge));assert.deepEqual(diagnostics,[{stage:"match",code,itemIndex:0}]);
});
for(const [mode,code] of [["absent-after-support","joint_partition_conflict"],["invented-final","joint_invalid"],["uncertain","joint_uncertain"],["outside-group","joint_invalid"],["partition-uncertain","joint_uncertain"]])test("partition validation fails closed: "+mode,async()=>{
 const r={...revision,blocks:fixtureBlocks(40)};const job=await lens("Build services"),diagnostics=[];const calls=[];
 const judge=systemOneJudge({mode:"fixture",model,onDiagnostic:x=>diagnostics.push(x),evaluate:async req=>{calls.push(req);const res=answer(req);
 if(mode==="outside-group"&&res.answers.joint0_1)res.answers.joint0_1.choice="r3b31";
 if(mode==="partition-uncertain"&&res.answers.joint0_1)res.answers.joint0_1.choice="uncertain";
 if(res.answers.final0)res.answers.final0.choice=mode==="absent-after-support"?"absent":mode==="invented-final"?"r4b39":"uncertain";
 return res;}});await assert.rejects(reviewResume({revision:r,job},judge));assert.deepEqual(diagnostics,[{stage:"match",code,itemIndex:0}]);assert.equal(calls.length,["outside-group","partition-uncertain"].includes(mode)?2:3);
});
for(const absent of [false,true])test("all partitions covered; final sees exact full source and no manufactured absence: "+absent,async()=>{
 const r={...revision,blocks:fixtureBlocks(40)};const job=await lens("Build services");const calls=[];
 const judge=systemOneJudge({mode:"fixture",model,evaluate:async req=>{calls.push(req);const res=answer(req);for(const k of Object.keys(req.questions)){if(k.startsWith("joint"))res.answers[k].choice=absent||k==="joint0_0"?"absent":"r3b8";if(k.startsWith("final")){assert.equal(Object.hasOwn(req.questions[k].criteria,"absent"),absent);res.answers[k].choice=absent?"absent":"r3b39";}}return res;}});
 const out=await reviewResume({revision:r,job},judge);assert.equal(calls.length,3);assert.deepEqual(calls[2].state.blocks,r.blocks.map(b=>b.text));assert.equal(out.match.score,absent?0:75);assert.equal(out.match.dimensions.find(d=>d.id==="mandatory_requirements").evidence[0]?.blockId,absent?undefined:"b39");
});
function size(v){return Buffer.byteLength(JSON.stringify(v));}
async function largeInput(chars=35){const r={...revision,blocks:fixtureBlocks(128,i=>"Visible "+i+" "+"界é🚀".repeat(chars))};const criteria=Array.from({length:32},(_,i)=>"Synthetic mandatory criterion "+i);let start=0;const text=criteria.join("\n");const job=await freezeReviewLens({text,confirmed:true,criteria:criteria.map((x,i)=>{const at=start;start+=x.length+1;return{id:"c"+i,start:at,end:at+x.length,dimension:"mandatory_requirements"};})});return {revision:r,job};}
test("actual UTF8 planner covers long maximum 128×32 Unicode input with all exact source and bounded requests",async()=>{
 const input=await largeInput(17);const calls=[],seen=new Map();assert.ok(size(input)>33000&&size(input)<35000);const count=planSystemOneReviewCalls(input,model);assert.equal(count,8);
 const judge=systemOneJudge({mode:"fixture",model,evaluate:async req=>{calls.push(req);assert.ok(size(req)<=100000);let options=0;const res=answer(req);for(const [k,q] of Object.entries(req.questions)){const keys=Object.keys(q.criteria);options+=keys.length;assert.ok(keys.length<=255);
  if(k.startsWith("joint")){const i=Number(k.match(/^joint(\d+)/)[1]);const offset=Number(k.split("_")[1])*31;const group=keys.filter(x=>/^r3b/.test(x)).map(x=>offset+Number(x.slice(3)));const set=seen.get(i)??new Set();for(const b of group){assert.ok(!set.has(b));set.add(b);const position=req.state.blockIndices.indexOf(b);assert.equal(req.state.blocks[position],input.revision.blocks[b].text);}seen.set(i,set);res.answers[k].choice=group.includes(127)?"r3b"+(127-offset):"absent";}
  if(k.startsWith("final")){assert.equal(Object.hasOwn(q.criteria,"absent"),false);res.answers[k].choice="r3b127";assert.deepEqual(req.state.blocks,input.revision.blocks.map(b=>b.text));}
 }assert.ok(options<=6000);return res;}});const result=await reviewResume(input,judge);assert.equal(result.status,"complete");assert.equal(calls.length,count);assert.equal(seen.size,32);for(const set of seen.values())assert.equal(set.size,128);assert.ok(result.match.dimensions.find(d=>d.id==="mandatory_requirements").evidence.every(e=>e.blockId==="b127"));
});
test("huge inputs refuse planner without provider invocation, and abort never dispatches later partitions",async()=>{
 const input=await largeInput(1000);assert.throws(()=>planSystemOneReviewCalls(input,model),/REVIEW_INPUT_TOO_LARGE/);
 const r={...revision,blocks:fixtureBlocks(40)};const job=await lens("Build services");const controller=new AbortController(),calls=[];
 const judge=systemOneJudge({mode:"fixture",model,signal:controller.signal,evaluate:async req=>{calls.push(req);if(calls.length===2)controller.abort();return answer(req);}});await assert.rejects(reviewResume({revision:r,job},judge));assert.equal(calls.length,2);
});

test("global adjudication cannot upgrade a partition candidate, even on the same source",async()=>{
 const r={...revision,blocks:fixtureBlocks(40)};const job=await lens("Build services"),diags=[];
 const judge=systemOneJudge({mode:"fixture",model,onDiagnostic:x=>diags.push(x),evaluate:async req=>{const res=answer(req);if(res.answers.joint0_0)res.answers.joint0_0.choice="r1b0";if(res.answers.joint0_1)res.answers.joint0_1.choice="absent";if(res.answers.final0)res.answers.final0.choice="r4b0";return res;}});await assert.rejects(reviewResume({revision:r,job},judge));assert.deepEqual(diags,[{stage:"match",code:"joint_invalid",itemIndex:0}]);
});

test("explicit below-minimum and qualifying source in separate groups fail before any global upgrade",async()=>{
 const r={...revision,blocks:fixtureBlocks(40)};const job=await lens("Current license"),diags=[],calls=[];const judge=systemOneJudge({mode:"fixture",model,onDiagnostic:x=>diags.push(x),evaluate:async req=>{calls.push(req);const res=answer(req);if(res.answers.joint0_0)res.answers.joint0_0.choice="d0b0";if(res.answers.joint0_1)res.answers.joint0_1.choice="r4b0";return res;}});await assert.rejects(reviewResume({revision:r,job},judge));assert.deepEqual(diags,[{stage:"match",code:"joint_partition_conflict",itemIndex:0}]);assert.equal(calls.length,2);
});
test("match call timeout aborts exactly once and never dispatches global adjudication",async t=>{
 const r={...revision,blocks:fixtureBlocks(40)},job=await lens("Build services");const calls=[];let entered;const waiting=new Promise(resolve=>entered=resolve);
 t.mock.timers.enable({apis:["setTimeout"]});
 const judge=systemOneJudge({mode:"fixture",model,evaluate:async req=>{calls.push(req);if(calls.length===2){entered();return new Promise(()=>{});}return answer(req);}});const pending=reviewResume({revision:r,job},judge);const rejected=assert.rejects(pending);await waiting;t.mock.timers.tick(15000);await rejected;assert.equal(calls.length,2);
});

// The first provisional d never establishes a critical gap. Independently
// adjudicate the exact same source with all original context and no upgrade.
for(const fixture of [
 {label:"no claim",text:"Kubernetes is listed as a learning goal; no production ownership is claimed.",req:"Own Kubernetes production clusters",final:"s1b0",rating:1,status:"unresolved"},
 {label:"adjacent actual work",text:"Built a Go service and maintained Docker development environments.",req:"Own Kubernetes production clusters",final:"s2b0",rating:2,status:"unresolved"},
 {label:"actual categorical negative",text:"I have never owned Kubernetes production clusters.",req:"Own Kubernetes production clusters",final:"n0b0",rating:0,status:"gap"},
 {label:"explicit comparable total",text:"Total of 1 year of Java backend production experience.",req:"At least 3 years of Java backend production experience",final:"q0b0",rating:0,status:"gap"},
])test("provisional negative independently verifies exact semantics: "+fixture.label,async()=>{
 const r={...revision,blocks:fixtureBlocks(2,i=>i?"Other visible source, independently available.":fixture.text)},job=await lens(fixture.req),calls=[];
 const judge=systemOneJudge({mode:"fixture",model,evaluate:async req=>{calls.push(req);const out=answer(req);if(out.answers.joint0_0)out.answers.joint0_0.choice="d0b0";if(out.answers.final0){assert.deepEqual(req.state.blocks,r.blocks.map(b=>b.text));assert.ok(Object.hasOwn(req.questions.final0.criteria,fixture.final));assert.ok(!Object.hasOwn(req.questions.final0.criteria,"d0b0"));assert.ok(!Object.hasOwn(req.questions.final0.criteria,"absent"));assert.ok(!Object.hasOwn(req.questions.final0.criteria,"r3b0"));out.answers.final0.choice=fixture.final;}return out;}});
 const out=await reviewResume({revision:r,job},judge);assert.equal(out.criticalRequirementStatus,fixture.status);assert.equal(calls.length,3);assert.equal(planSystemOneReviewCalls({revision:r,job},model),3);const a=out.match.dimensions.find(d=>d.id==="mandatory_requirements").assessments[0];assert.equal(a.rating,fixture.rating);assert.equal(a.state??"supported",fixture.status==="gap"?"demonstrated_below_minimum":"supported");assert.deepEqual(a.evidence,[{blockId:"b0",start:0,end:fixture.text.length,quote:fixture.text}]);
});
for(const [choice,code] of [["uncertain","negative_unverified"],["absent","joint_partition_conflict"],["d0b0","joint_invalid"],["s1b1","joint_invalid"],["r3b0","joint_invalid"],["r4b0","joint_invalid"],["n2b0","joint_invalid"]])test("negative final cannot invent, drop, switch or upgrade provisional source: "+choice,async()=>{
 const r={...revision,blocks:fixtureBlocks(2,i=>i?"Built Kubernetes production clusters.":"Unrelated Java tasks.")},job=await lens("Own Kubernetes production clusters"),calls=[],diags=[];
 const judge=systemOneJudge({mode:"fixture",model,onDiagnostic:x=>diags.push(x),evaluate:async req=>{calls.push(req);const o=answer(req);if(o.answers.joint0_0)o.answers.joint0_0.choice="d0b0";if(o.answers.final0)o.answers.final0.choice=choice;return o;}});await assert.rejects(reviewResume({revision:r,job},judge));assert.equal(calls.length,3);assert.deepEqual(diags,[{stage:"match",code,itemIndex:0}]);
});
for(const [req,text] of [
 ["At least 3 years Java experience","Total of 8 months of Java backend experience."],
 ["At least 3 years Java experience","Total of 3 years Java backend experience."],
 ["At least 3 years Java experience","Total of 4 years Java backend experience."],
 ["At least 3 years Java experience","Spent 1 year on a Java project, other experience unspecified."],
 ["At least 3 years Java experience","Total of 1+ years of Java backend experience."],
 ["At least 3 years Java experience","1 to 2 years total Java experience."],
 ["3 to 5 years Java experience","Total of 4 years Java backend experience."],
 ["At least 3 years Java experience","Total of 1 year Java experience and 2 years in unrelated duties."],
 ["At least 3 years Java experience","Java position from 2024 to 2025."],
])test("numeric negative verifier refuses non-comparable/partial/open quantities: "+text+" vs "+req,async()=>{
 const r={...revision,blocks:fixtureBlocks(1,()=>text)},job=await lens(req),diags=[];
 const judge=systemOneJudge({mode:"fixture",model,onDiagnostic:x=>diags.push(x),evaluate:async req=>{const o=answer(req);if(o.answers.joint0_0)o.answers.joint0_0.choice="d0b0";if(o.answers.final0){assert.equal(Object.hasOwn(req.questions.final0.criteria,"q0b0"),false);if(/years?|months?/.test(text))assert.equal(Object.hasOwn(req.questions.final0.criteria,"n0b0"),false);o.answers.final0.choice="q0b0";}return o;}});await assert.rejects(reviewResume({revision:r,job},judge));assert.deepEqual(diags,[{stage:"match",code:"joint_invalid",itemIndex:0}]);
});
test("partition global verifier reclassifies exact nonclaim source without adding a call",async()=>{
 const r={...revision,blocks:fixtureBlocks(40,i=>i===31?"Kubernetes is listed as a learning goal; no production ownership is claimed.":"Other visible source "+i)},job=await lens("Own Kubernetes production clusters"),calls=[];
 const judge=systemOneJudge({mode:"fixture",model,evaluate:async req=>{calls.push(req);const o=answer(req);if(o.answers.joint0_0)o.answers.joint0_0.choice="absent";if(o.answers.joint0_1)o.answers.joint0_1.choice="d0b0";if(o.answers.final0){assert.deepEqual(req.state.blocks,r.blocks.map(b=>b.text));assert.ok(Object.hasOwn(req.questions.final0.criteria,"s1b31"));assert.equal(Object.hasOwn(req.questions.final0.criteria,"s1b0"),false);o.answers.final0.choice="s1b31";}return o;}});
 const out=await reviewResume({revision:r,job},judge);assert.equal(out.criticalRequirementStatus,"unresolved");assert.equal(calls.length,3);assert.equal(planSystemOneReviewCalls({revision:r,job},model),3);assert.equal(out.match.dimensions.find(d=>d.id==="mandatory_requirements").evidence[0].blockId,"b31");
});
test("max 128×32 expanded negative candidates still bounded to eight exact full-context calls",async()=>{
 const input=await largeInput(17),calls=[];assert.equal(planSystemOneReviewCalls(input,model),8);
 const judge=systemOneJudge({mode:"fixture",model,evaluate:async req=>{calls.push(req);assert.ok(size(req)<=100000);let options=0;const o=answer(req);for(const [k,q] of Object.entries(req.questions)){const keys=Object.keys(q.criteria);options+=keys.length;assert.ok(keys.length<=255);if(k.startsWith("joint"))o.answers[k].choice=keys.filter(x=>/^d0b/.test(x)).at(-1);if(k.startsWith("final")){assert.deepEqual(req.state.blocks,input.revision.blocks.map(b=>b.text));assert.ok(!Object.hasOwn(q.criteria,"absent"));assert.ok(Object.hasOwn(q.criteria,"s1b127"));o.answers[k].choice="s1b127";}}assert.ok(options<=6000);return o;}});
 const out=await reviewResume(input,judge);assert.equal(out.status,"complete");assert.equal(out.criticalRequirementStatus,"unresolved");assert.equal(calls.length,8);
});
test("independent negative verifier timeout is terminal and never retries",async t=>{
 const r={...revision,blocks:fixtureBlocks(1,()=>"Kubernetes is listed as a learning goal; no production ownership is claimed.")},job=await lens("Own Kubernetes production clusters"),calls=[];let entered;const waiting=new Promise(resolve=>entered=resolve);t.mock.timers.enable({apis:["setTimeout"]});
 const judge=systemOneJudge({mode:"fixture",model,evaluate:async req=>{calls.push(req);const o=answer(req);if(o.answers.joint0_0)o.answers.joint0_0.choice="d0b0";if(o.answers.final0){entered();return new Promise(()=>{});}return o;}});const pending=reviewResume({revision:r,job},judge);const rejected=assert.rejects(pending);await waiting;t.mock.timers.tick(15000);await rejected;assert.equal(calls.length,3);
});
for(const [label,criterion,blocks] of [
 ["contradictory direct facts","Own Kubernetes production clusters",["I have never owned Kubernetes production clusters.","Owned Kubernetes production clusters for two teams."]],
 ["project-specific total is not personal overall total","At least 3 years Java experience",["Total of 1 year of Java work on Project A; no other duration is specified.","Worked on other Java backend projects, duration unspecified."]],
])test("full-source negative verification fails closed on "+label,async()=>{
 const r={...revision,blocks:fixtureBlocks(blocks.length,i=>blocks[i])},job=await lens(criterion),diags=[];
 const judge=systemOneJudge({mode:"fixture",model,onDiagnostic:d=>diags.push(d),evaluate:async req=>{const o=answer(req);if(o.answers.joint0_0)o.answers.joint0_0.choice="d0b0";if(o.answers.final0){assert.deepEqual(req.state.blocks,blocks);assert.match(req.state.negativeRules,/Conflicting or insufficient evidence/);assert.match(req.state.negativeRules,/not project-only duration/);o.answers.final0.choice="uncertain";}return o;}});await assert.rejects(reviewResume({revision:r,job},judge));assert.deepEqual(diags,[{stage:"match",code:"negative_unverified",itemIndex:0}]);
});
