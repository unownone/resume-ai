import assert from "node:assert/strict";
import test from "node:test";
import { systemOneJudge, SYSTEM_ONE_PROMPT } from "./review-system-one.ts";
import { reviewResume } from "./review-engine.ts";
import { freezeReviewLens } from "./review-source.ts";

const revision = { id: "fiction:1", hash: "fictional-digest", blocks: [
  { id: "abc", section: "experience", text: "Led the migration of a reporting database.", visible: true },
] };
const model = "synthetic-v1";
const answer = request => ({
  model, answers: Object.fromEntries(Object.keys(request.questions).map(key =>
    [key, { type: "choice", choice: key.startsWith("rating") ? "r3" : key.startsWith("decision") ? "r3_b0" : key.startsWith("absence") ? "evidence_exists" : "b0" }])),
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
  assert.equal(calls.length, 3);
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

test("explicit below-minimum proof is distinct from missing evidence", async () => {
  const job = await freezeReviewLens({ text: "Lead ten teams", confirmed: true,
    criteria: [{ id: "lead", start: 0, end: 14, dimension: "mandatory_requirements" }] });
  for (const [choice, status] of [["below2_b0", "gap"], ["absent", "unresolved"]]) {
    const judge = systemOneJudge({ mode: "fixture", model, evaluate: async request => {
      const result = answer(request);
      if (result.answers.decision0) {result.answers.decision0.choice=choice; if(choice==="absent")result.answers.absence0.choice="no_evidence";}
      return result;
    } });
    const result = await reviewResume({ revision, job }, judge);
    assert.equal(result.criticalRequirementStatus, status);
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

test("prompt v3 retains adverse quality evidence while joint match distinguishes missing evidence", async () => {
  assert.equal(SYSTEM_ONE_PROMPT,"editor-choice-v3");
  const adverse={...revision,blocks:[{id:"weak",section:"experience",text:"Responsible for various tasks and other activities.",visible:true}]};
  const calls=[];
  const job=await freezeReviewLens({text:"Lead ten teams",confirmed:true,criteria:[{id:"lead",start:0,end:14,dimension:"mandatory_requirements"}]});
  const judge=systemOneJudge({mode:"fixture",model,evaluate:async request=>{
    calls.push(request);
    const response=answer(request);
    if(response.answers.decision0) {response.answers.decision0.choice="absent";response.answers.absence0.choice="no_evidence";} else if(response.answers.rating0) response.answers.rating0.choice="r1";
    return response;
  }});
  const result=await reviewResume({revision:adverse,job},judge);
  assert.equal(result.status,"complete");assert.equal(result.criticalRequirementStatus,"unresolved");
  assert.equal(result.quality.dimensions[0].rating,1);
  assert.match(calls[0].questions.rating0.instructions,/Weak or adverse evidence.*low anchor/);
  assert.match(calls[0].questions.support0.instructions,/Supporting evidence need not be a positive accomplishment/);
  assert.match(calls[0].questions.support0.instructions,/never choose an unrelated block/);
  assert.match(calls[0].questions.rating0.instructions,/Choose uncertain/);
  assert.match(calls[1].questions.candidate0.instructions,/only retrieval, not a support verdict/);
  assert.match(calls[2].questions.decision0.instructions,/ALL visible blocks/);
  assert.match(calls[2].questions.absence0.instructions,/ALL original visible blocks/);
  assert.doesNotMatch(JSON.stringify(calls[0]),/Lead ten teams/);
  assert.deepEqual(Object.keys(calls[0].questions.rating0.criteria).sort(),["r0","r1","r2","r3","r4","uncertain"]);
  assert.deepEqual(Object.keys(calls[0].questions.support0.criteria).sort(),["b0","none"]);
  assert.deepEqual(Object.keys(calls[2].questions.decision0.criteria).sort(),["absent","below0_b0","below1_b0","below2_b0","other_evidence","r0_b0","r1_b0","r2_b0","r3_b0","r4_b0","uncertain"]);
});

// V4 adjacent-operations case is a retrieval candidate, not evidence of
// handoffs. Absence still requires a full-source independent negative check.
test("joint adjudication can reject merely topical candidate without inventing evidence",async()=>{
  const revision={id:"r",hash:"h",blocks:[
    {id:"go",text:"Built a Go service and maintained Docker environments",section:"experience",visible:true},
    {id:"ops",text:"Configured service dashboards, investigated production alerts and documented troubleshooting steps.",section:"experience",visible:true},
    {id:"learn",text:"Kubernetes is listed as a learning goal; no production ownership is claimed.",section:"experience",visible:true},
  ]};
  const jd="Maintain operational handoffs";
  const job=await freezeReviewLens({text:jd,confirmed:true,criteria:[{id:"c",start:0,end:jd.length,dimension:"level_and_scope_alignment"}]});
  const requests=[];
  const judge=systemOneJudge({mode:"fixture",model,evaluate:async req=>{
    requests.push(req);const res=answer(req);
    if(res.answers.candidate0)res.answers.candidate0.choice="b1";
    if(res.answers.decision0){res.answers.decision0.choice="absent";res.answers.absence0.choice="no_evidence";}
    return res;
  }});
  const result=await reviewResume({revision,job},judge);
  assert.equal(result.match.score,0);assert.equal(requests.length,3);
  assert.deepEqual(requests[1].state.blocks,requests[2].state.blocks);
  assert.deepEqual(result.match.dimensions.find(d=>d.id==="level_and_scope_alignment").evidence,[]);
});
for(const [decision,guard,code] of [["absent","evidence_exists","adjudication_absence_conflict"],["absent","uncertain","adjudication_absence_conflict"],["other_evidence","evidence_exists","adjudication_other_evidence"],["r3_b1","evidence_exists","adjudication_invalid"],["r3_b0","no_evidence","adjudication_absence_conflict"],["uncertain","uncertain","rating_uncertain"]]) {
  test("joint adjudication fails closed: "+decision+"/"+guard,async()=>{
    const r={...revision,blocks:[...revision.blocks,{id:"late",section:"experience",text:"Owned handoffs during production incident operation",visible:true}]};
    const text="Maintain operational handoffs";const job=await freezeReviewLens({text,confirmed:true,criteria:[{id:"c",start:0,end:text.length,dimension:"core_responsibilities"}]});
    const diagnostics=[];const requests=[];
    const judge=systemOneJudge({mode:"fixture",model,onDiagnostic:x=>diagnostics.push(x),evaluate:async req=>{
      requests.push(req);const res=answer(req);
      if(res.answers.decision0){res.answers.decision0.choice=decision;res.answers.absence0.choice=guard;}return res;
    }});
    await assert.rejects(reviewResume({revision:r,job},judge));
    assert.equal(requests.length,3);assert.deepEqual(diagnostics,[{stage:"match",code,itemIndex:0}]);
    assert.deepEqual(requests[2].state.blocks,r.blocks.map(b=>b.text));
  });
}
test("128 blocks and 32 criteria retain all source and choice cardinality with bounded request",async()=>{
  const blocks=Array.from({length:128},(_,i)=>({id:"b"+i,section:"experience",text:"Routine technical synthetic task "+i+" with visible context ".repeat(4),visible:true}));
  const r={...revision,blocks};const criteria=Array.from({length:32},(_,i)=>"Synthetic requirement "+i);const text=criteria.join("\n");let start=0;
  const job=await freezeReviewLens({text,confirmed:true,criteria:criteria.map((x,i)=>{const at=start;start+=x.length+1;return {id:"c"+i,start:at,end:at+x.length,dimension:"mandatory_requirements"};})});
  const requests=[];const judge=systemOneJudge({mode:"fixture",model,evaluate:async req=>{
    requests.push(req);const res=answer(req);
    for(const k of Object.keys(req.questions)){
      assert.ok(Object.keys(req.questions[k].criteria).length<=255);
      if(k.startsWith("candidate"))res.answers[k].choice="b127";
      if(k.startsWith("decision"))res.answers[k].choice="r3_b127";
    }
    assert.ok(Buffer.byteLength(JSON.stringify(req))<=100000);return res;
  }});
  const result=await reviewResume({revision:r,job},judge);
  assert.equal(result.status,"complete");assert.equal(requests.length,3);
  assert.deepEqual(requests[1].state.blocks,blocks.map(b=>b.text));assert.deepEqual(requests[2].state.blocks,requests[1].state.blocks);
  assert.equal(Object.keys(requests[1].questions.candidate0.criteria).length,130);
  assert.equal(requests[2].state.items.length,32);assert.equal(requests[2].state.anchorRubrics.length,1);assert.equal(requests[2].state.rubricForItem.length,32);
  assert.ok(result.match.dimensions.find(d=>d.id==="mandatory_requirements").evidence.every(e=>e.blockId==="b127"));
});
