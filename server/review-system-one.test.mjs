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
    [key, { type: "choice", choice: key.startsWith("rating") ? "r3" : "b0" }])),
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

test("explicit below-minimum proof is distinct from missing evidence", async () => {
  const job = await freezeReviewLens({ text: "Lead ten teams", confirmed: true,
    criteria: [{ id: "lead", start: 0, end: 14, dimension: "mandatory_requirements" }] });
  for (const [choice, status] of [["below2", "gap"], ["absent", "unresolved"]]) {
    const judge = systemOneJudge({ mode: "fixture", model, evaluate: async request => {
      const result = answer(request);
      if (request.state.items.length === 1) {
        result.answers.rating0.choice = choice;
        if (choice === "absent") result.answers.support0.choice = "none";
      }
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

test("prompt v2 aligns separately evaluated quality rating and support on adverse visible evidence, without forcing evidence", async () => {
  assert.equal(SYSTEM_ONE_PROMPT,"editor-choice-v2");
  const adverse={...revision,blocks:[{id:"weak",section:"experience",text:"Responsible for various tasks and other activities.",visible:true}]};
  const calls=[];
  const job=await freezeReviewLens({text:"Lead ten teams",confirmed:true,criteria:[{id:"lead",start:0,end:14,dimension:"mandatory_requirements"}]});
  const judge=systemOneJudge({mode:"fixture",model,evaluate:async request=>{
    calls.push(request);
    const response=answer(request);
    if(request.state.items.length===1) {
      response.answers.rating0.choice="absent";response.answers.support0.choice="none";
    } else response.answers.rating0.choice="r1";
    return response;
  }});
  const result=await reviewResume({revision:adverse,job},judge);
  assert.equal(result.status,"complete");assert.equal(result.criticalRequirementStatus,"unresolved");
  assert.equal(result.quality.dimensions[0].rating,1);
  assert.match(calls[0].questions.rating0.instructions,/Weak or adverse evidence.*low anchor/);
  assert.match(calls[0].questions.support0.instructions,/Supporting evidence need not be a positive accomplishment/);
  assert.match(calls[0].questions.support0.instructions,/never choose an unrelated block/);
  assert.match(calls[0].questions.rating0.instructions,/Choose uncertain/);
  assert.match(calls[1].questions.rating0.instructions,/choose absent/);
  assert.match(calls[1].questions.support0.instructions,/choose none/);
  assert.doesNotMatch(JSON.stringify(calls[0]),/Lead ten teams/);
  assert.deepEqual(Object.keys(calls[0].questions.rating0.criteria).sort(),["r0","r1","r2","r3","r4","uncertain"]);
  assert.deepEqual(Object.keys(calls[0].questions.support0.criteria).sort(),["b0","none"]);
  assert.deepEqual(Object.keys(calls[1].questions.rating0.criteria).sort(),["absent","below0","below1","below2","r0","r1","r2","r3","r4","uncertain"]);
});
