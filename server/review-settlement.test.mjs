import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { database } from "./local-db.ts";
import {
  readReviewResult,
  deleteReviewResult,
  quoteReview,
  reserveReview,
  commitReview,
  releaseReview,
  getReviewBalance,
} from "./review-ledger.ts";

const principalId = "synthetic_account_fencing";
const identity = {
  principalId,
  principalKind: "account",
  idempotencyKey: "synthetic_request_01",
  requestDigest: "digest_00000000001",
  canonicalKey: "canonical_000000001",
};
const now = Date.UTC(2026, 11, 28, 9);
// An isolated accounting test envelope. The provider was never invoked.
function settlement(job) {
  const resultJson = JSON.stringify({
    status: "complete",
    providerId: "jev",
    artifactIntegrity: { status: "unverified" },
    quality: { score: 81 },
    match: null,
    verified: true,
    providerMode: "hosted",
    modelId: "synthetic-settlement",
  });
  return {
    principalId,
    jobId: job.jobId,
    leaseToken: job.leaseToken,
    now,
    resultJson,
    resultDigest:
      "sha256:" + createHash("sha256").update(resultJson).digest("hex"),
  };
}

test("storage failure rolls back debit and private result; replay after lost response is free", async () => {
  const db = database();
  const job = await reserveReview(db, identity, { now });
  db.exec(
    "CREATE TRIGGER fail_result BEFORE INSERT ON review_results BEGIN SELECT RAISE(ABORT,'storage error'); END",
  );
  await assert.rejects(commitReview(db, settlement(job)), /storage error/);
  assert.deepEqual(await getReviewBalance(db, principalId, "account", now), {
    available: 4,
    reserved: 1,
    committed: 0,
  });
  db.exec("DROP TRIGGER fail_result");
  await commitReview(db, settlement(job));
  const cached = { ...identity, idempotencyKey: "synthetic_request_02" };
  for (const reply of [
    await quoteReview(db, cached, now),
    await reserveReview(db, cached, { now }),
    await reserveReview(db, identity, { now }),
  ]) {
    assert.equal(reply.cost, 0);
    assert.equal(reply.jobStatus, "committed");
    assert.equal(reply.jobId, job.jobId);
    assert.equal(reply.leaseToken, undefined);
  }
  await assert.rejects(
    releaseReview(db, { ...settlement(job), reason: "cancelled" }),
    /LEASE_INVALID/,
  );
  assert.deepEqual(await getReviewBalance(db, principalId, "account", now), {
    available: 4,
    reserved: 0,
    committed: 1,
  });
});

test("owner and lease fence cancellation, late commits and inconsistent payloads", async () => {
  const db = database();
  const job = await reserveReview(db, identity, { now, leaseMs: 5000 });
  const input = settlement(job);
  await assert.rejects(
    commitReview(db, { ...input, principalId: "synthetic_account_02" }),
    /JOB_NOT_FOUND/,
  );
  await assert.rejects(
    commitReview(db, { ...input, now: now + 5000 }),
    /LEASE_INVALID/,
  );
  await assert.rejects(
    commitReview(db, { ...input, resultJson: input.resultJson + " " }),
    /DIGEST_MISMATCH/,
  );
  const attempts = await Promise.allSettled([
    releaseReview(db, { ...input, reason: "cancelled" }),
    commitReview(db, input),
  ]);
  assert.equal(attempts.filter((a) => a.status === "fulfilled").length, 1);
  const balance = await getReviewBalance(db, principalId, "account", now);
  assert.equal(balance.reserved, 0);
  assert.equal(balance.available + balance.committed, 5);
  assert.equal(
    (
      await db
        .prepare("SELECT count(*) AS n FROM review_results")
        .bind()
        .first()
    ).n,
    balance.committed,
  );
});

test("private results are owner scoped and deleting one invalidates cache without refund", async () => {
  const db = database();
  const job = await reserveReview(db, identity, { now });
  await commitReview(db, settlement(job));
  for (const other of [
    { ...identity, principalKind: "guest" },
    { ...identity, principalId: "another_account_01" },
  ]) {
    assert.equal(await readReviewResult(db, other, job.jobId), null);
    assert.equal(await deleteReviewResult(db, other, job.jobId), false);
  }
  assert.equal(
    (await readReviewResult(db, identity, job.jobId)).result_json,
    settlement(job).resultJson,
  );
  assert.equal(await deleteReviewResult(db, identity, job.jobId), true);
  assert.equal(await readReviewResult(db, identity, job.jobId), null);
  assert.equal(
    (
      await quoteReview(
        db,
        { ...identity, idempotencyKey: "new_request_after_delete" },
        now,
      )
    ).cost,
    1,
  );
  assert.equal(
    (await getReviewBalance(db, principalId, "account", now)).committed,
    1,
  );
});
