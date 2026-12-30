import assert from "node:assert/strict";
import test from "node:test";
import { database } from "./local-db.ts";
import { operations } from "./service.ts";
import {
  ESTIMATED_NEURONS_PER_CALL,
  GLOBAL_DAILY_NEURON_CAP,
  USER_DAILY_CALL_CAP,
  classifyClaimWithOptionalAi,
  knowledgeAiQuotaStatus,
  reserveKnowledgeAiBudget,
} from "./knowledge-ai.ts";

test("fail-closed guard never calls AI.run when disabled, missing binding, or allowAi is false", async () => {
  const db = database();
  let calls = 0;
  const mockAi = {
    async run() {
      calls++;
      return { response: JSON.stringify({ category: "Metrics", tags: ["latency"] }) };
    },
  };

  // allowAi false (default)
  const r1 = await classifyClaimWithOptionalAi({
    env: { AI: mockAi, KNOWLEDGE_AI_ENABLED: "true" },
    db,
    uid: "u1",
    text: "Reduced build times across CI pipelines",
    facts: [],
    allowAi: false,
  });
  assert.equal(r1.tier, "deterministic");
  assert.equal(calls, 0);

  // KNOWLEDGE_AI_ENABLED not "true"
  const r2 = await classifyClaimWithOptionalAi({
    env: { AI: mockAi, KNOWLEDGE_AI_ENABLED: "false" },
    db,
    uid: "u1",
    text: "Reduced build times across CI pipelines",
    facts: [],
    allowAi: true,
  });
  assert.equal(r2.tier, "deterministic");
  assert.equal(r2.fallbackReason, "not_configured");
  assert.equal(calls, 0);

  // Missing AI binding
  const r3 = await classifyClaimWithOptionalAi({
    env: { KNOWLEDGE_AI_ENABLED: "true" },
    db,
    uid: "u1",
    text: "Reduced build times across CI pipelines",
    facts: [],
    allowAi: true,
  });
  assert.equal(r3.tier, "deterministic");
  assert.equal(r3.fallbackReason, "not_configured");
  assert.equal(calls, 0);
});

test("missing knowledge_ai_usage table fails closed to deterministic tier without throwing", async () => {
  const db = database();
  await db.prepare("DROP TABLE knowledge_ai_usage").run();
  let calls = 0;
  const res = await classifyClaimWithOptionalAi({
    env: {
      KNOWLEDGE_AI_ENABLED: "true",
      AI: {
        async run() {
          calls++;
          return { response: JSON.stringify({ category: "Metrics" }) };
        },
      },
    },
    db,
    uid: "u1",
    text: "Cut latency in half",
    facts: [],
    allowAi: true,
  });
  assert.equal(res.tier, "deterministic");
  assert.equal(res.fallbackReason, "quota_unavailable");
  assert.equal(calls, 0);
});

test("opt-in useAi refines category/tags via operations() and tracks quota ledger", async () => {
  const db = database();
  let calls = 0;
  const env = {
    KNOWLEDGE_AI_ENABLED: "true",
    AI: {
      async run() {
        calls++;
        return {
          response: JSON.stringify({
            category: "Stories",
            tags: ["mentorship", "staff-level"],
            entities: ["Platform Team"],
          }),
        };
      },
    },
  };
  const op = operations(db, "ai-owner", "https://example.test", false, true, undefined, env);
  const res = await op("knowledge_match", {
    text: "Guided three engineers through an architecture review cycle",
    useAi: true,
  });
  assert.equal(calls, 1);
  assert.equal(res.tier, "workers_ai");
  assert.equal(res.suggestedCategory, "Stories");
  assert.ok(res.suggestedTags.includes("mentorship"));
  assert.ok(res.suggestedEntities.includes("Platform Team"));

  const status = await knowledgeAiQuotaStatus(env, db, "ai-owner");
  assert.equal(status.remainingUserCalls, USER_DAILY_CALL_CAP - 1);
  assert.equal(status.remainingGlobalNeurons, GLOBAL_DAILY_NEURON_CAP - ESTIMATED_NEURONS_PER_CALL);
});

test("concurrency: 40 parallel reservations for one user cap strictly at 25 and refund global slots", async () => {
  const db = database();
  const nowMs = Date.UTC(2026, 11, 29, 12, 0, 0);
  const results = await Promise.all(
    Array.from({ length: 40 }, () => reserveKnowledgeAiBudget(db, "heavy-user", nowMs)),
  );
  const allowed = results.filter((r) => r.allowed);
  const denied = results.filter((r) => !r.allowed && r.reason === "user_daily_cap");
  assert.equal(allowed.length, USER_DAILY_CALL_CAP);
  assert.equal(denied.length, 15);

  const globalRow = await db
    .prepare("SELECT calls, neurons FROM knowledge_ai_usage WHERE bucket_day = '2026-12-29' AND scope = 'global'")
    .first();
  assert.equal(Number(globalRow.calls), USER_DAILY_CALL_CAP);
  assert.equal(Number(globalRow.neurons), USER_DAILY_CALL_CAP * ESTIMATED_NEURONS_PER_CALL);
});

test("concurrency: multi-user burst caps strictly at 6,000 global neurons (50 calls) and falls back", async (t) => {
  const db = database();
  const nowMs = Date.UTC(2026, 11, 29, 12, 0, 0);
  // The classifier reads Date.now() and must use the same UTC bucket as the burst.
  t.mock.method(Date, "now", () => nowMs);
  const maxGlobalCalls = GLOBAL_DAILY_NEURON_CAP / ESTIMATED_NEURONS_PER_CALL;
  assert.equal(maxGlobalCalls, 50);

  const results = await Promise.all(
    Array.from({ length: 70 }, (_, i) => reserveKnowledgeAiBudget(db, `user-${i}`, nowMs)),
  );
  const allowed = results.filter((r) => r.allowed);
  const denied = results.filter((r) => !r.allowed && r.reason === "global_daily_cap");
  assert.equal(allowed.length, 50);
  assert.equal(denied.length, 20);

  const env = {
    KNOWLEDGE_AI_ENABLED: "true",
    AI: {
      async run() {
        throw new Error("Should never be called after global cap");
      },
    },
  };
  const fallback = await classifyClaimWithOptionalAi({
    env,
    db,
    uid: "late-user",
    text: "Built design token compiler",
    facts: [],
    allowAi: true,
  });
  assert.equal(fallback.tier, "deterministic");
  assert.equal(fallback.fallbackReason, "global_daily_cap");
});

test("malformed AI output and rejected AI promise fall back cleanly to Tier 1", async () => {
  const db = database();
  const badJson = await classifyClaimWithOptionalAi({
    env: {
      KNOWLEDGE_AI_ENABLED: "true",
      AI: { async run() { return { response: "not json at all" }; } },
    },
    db,
    uid: "u-bad",
    text: "Designed accessible forms",
    facts: [],
    allowAi: true,
  });
  assert.equal(badJson.tier, "deterministic");
  assert.equal(badJson.fallbackReason, "invalid_ai_output");

  const rejected = await classifyClaimWithOptionalAi({
    env: {
      KNOWLEDGE_AI_ENABLED: "true",
      AI: { async run() { throw new Error("network down"); } },
    },
    db,
    uid: "u-err",
    text: "Designed accessible forms",
    facts: [],
    allowAi: true,
  });
  assert.equal(rejected.tier, "deterministic");
  assert.equal(rejected.fallbackReason, "ai_error");
});
