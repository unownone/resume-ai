import assert from "node:assert/strict";
import test from "node:test";
import { systemOneJudge } from "./review-system-one.ts";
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
