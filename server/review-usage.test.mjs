import assert from "node:assert/strict";
import test from "node:test";
import { database } from "./local-db.ts";
import { reserveReview, releaseReview } from "./review-ledger.ts";
import {
  recordReviewAttempt,
  reviewUsageByDay,
  hostedReviewPolicy,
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
  assert.equal(hostedReviewPolicy.enabled, false);
  assert.equal(hostedReviewPolicy.maxProviderCalls, 0);
});
