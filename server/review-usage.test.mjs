import assert from "node:assert/strict";
import test from "node:test";
import { database } from "./local-db.ts";
import { reserveReview, releaseReview } from "./review-ledger.ts";
import {
  recordReviewAttempt,
  reviewUsageByDay,
  hostedReviewPolicy,
  reserveFreeProviderDispatch,
  MAX_SYSTEM_ONE_INPUT_TOKENS,
} from "./review-usage.ts";

test("failed attempts survive release, deduplicate and preserve unknown spend without raw data", async () => {
  const db = database();
  const principalId = "synthetic_operator_test";
  const { jobId, leaseToken } = await reserveReview(db, {
    principalId,
    principalKind: "account",
    idempotencyKey: "key_test_00000001",
    requestDigest: "digest_test_000001",
    canonicalKey: "canonical_00000001",
  });
  await releaseReview(db, {
    principalId,
    jobId,
    leaseToken,
    reason: "timeout",
  });
  const attempt = {
    attempt: 1,
    channel: "mcp",
    phase: "quality",
    provider: "fixture",
    modelDigest: "a".repeat(64),
    rubric: "2.0.0-draft",
    status: "timeout",
    elapsedMs: 2500,
    inputTokens: null,
    outputTokens: null,
    cacheTokens: null,
    estimatedUsdMicros: null,
    billedUsdMicros: null,
    rateDigest: null,
  };
  await assert.rejects(
    recordReviewAttempt(db, jobId, { ...attempt, resume: "sensitive" }),
    /Invalid/,
  );
  await assert.rejects(
    recordReviewAttempt(db, jobId, { ...attempt, estimatedUsdMicros: 1 }),
    /rate/,
  );
  assert.equal(await recordReviewAttempt(db, jobId, attempt), true);
  assert.equal(await recordReviewAttempt(db, jobId, attempt), false);
  const [day] = await reviewUsageByDay(db, 0);
  assert.equal(day.attempts, 1);
  assert.equal(day.unknown_bills, 1);
  assert.equal(day.known_billed_usd_micros, null);
  assert.equal(day.succeeded, 0);
});
test("released production promo allowance is finite, bounded below $4 at base rate, signed-in only", async t=>{
  assert.equal(hostedReviewPolicy.enabled,true);
  assert.equal(hostedReviewPolicy.guestEnabled,false);
  assert.equal(hostedReviewPolicy.maxPaidUsdMicros,0);
  assert.equal(hostedReviewPolicy.retries,0);
  assert.deepEqual(hostedReviewPolicy.allowedModels,["jev-1.16.0"]);
  assert.equal(hostedReviewPolicy.maxProviderCalls*MAX_SYSTEM_ONE_INPUT_TOKENS,hostedReviewPolicy.maxFreeInputTokens);
  assert.equal(hostedReviewPolicy.maxFreeInputTokens * 0.042 / 1_000_000,2.688);
  const db=database();
  const allowance={id:hostedReviewPolicy.freeAllowanceId,maxCalls:1,maxInputTokens:MAX_SYSTEM_ONE_INPUT_TOKENS,expiresAt:hostedReviewPolicy.expiresAt};
  t.mock.method(Date,"now",()=>allowance.expiresAt-1);
  await reserveFreeProviderDispatch(db,allowance);
  await assert.rejects(reserveFreeProviderDispatch(db,allowance),/PROVIDER_BUDGET_EXHAUSTED/);
  await assert.rejects(reserveFreeProviderDispatch(db,{...allowance,maxCalls:2,maxInputTokens:2*MAX_SYSTEM_ONE_INPUT_TOKENS}),/PROVIDER_BUDGET_EXHAUSTED/);
  t.mock.method(Date,"now",()=>allowance.expiresAt);
  await assert.rejects(reserveFreeProviderDispatch(db,{...allowance,id:"expired-test-allowance"}),/PROVIDER_BUDGET_EXHAUSTED/);
});
