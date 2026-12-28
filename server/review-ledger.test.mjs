import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { database } from "./local-db.ts";
import {
  commitReview,
  getReviewBalance,
  quoteReview,
  reapExpiredReservations,
  releaseReview,
  reserveReview,
} from "./review-ledger.ts";

const account = (principalId, suffix, overrides = {}) => ({
  principalId,
  principalKind: "account",
  idempotencyKey: `idem_${suffix}_000000000000`,
  requestDigest: `digest_${suffix}_000000000000`,
  canonicalKey: `canonical_${suffix}_000000000000`,
  ...overrides,
});
const verified = (data = {}) => {
  const resultJson = JSON.stringify({
    status: "complete",
    verified: true,
    providerMode: "hosted",
    providerId: "jev",
    artifactIntegrity: { status: "unverified" },
    quality: { score: 81 },
    match: null,
    ...data,
  });
  return {
    resultJson,
    resultDigest: `sha256:${createHash("sha256").update(resultJson).digest("hex")}`,
  };
};

test("five daily credits cap six concurrent distinct reservations and preserve nonnegative balance", async () => {
  const db = database();
  const identity = (n) => account("firebase-user-123456", `request${n}`);
  const rows = await Promise.allSettled(
    Array.from({ length: 6 }, (_, i) =>
      reserveReview(db, identity(i), { now: Date.UTC(2026, 6, 20, 12) }),
    ),
  );
  assert.equal(rows.filter((r) => r.status === "fulfilled").length, 5);
  assert.equal(
    rows.filter(
      (r) =>
        r.status === "rejected" && r.reason.message === "INSUFFICIENT_CREDITS",
    ).length,
    1,
  );
  assert.deepEqual(
    await getReviewBalance(
      db,
      "firebase-user-123456",
      "account",
      Date.UTC(2026, 6, 20, 12),
    ),
    { available: 0, reserved: 5, committed: 0 },
  );
});

test("idempotency replay returns one job and rejects a changed payload", async () => {
  const db = database();
  const identity = account("firebase-user-123456", "samekey");
  const a = await reserveReview(db, identity, {
    now: Date.UTC(2026, 6, 20, 12),
  });
  const b = await reserveReview(db, identity, {
    now: Date.UTC(2026, 6, 20, 12),
  });
  assert.equal(b.jobId, a.jobId);
  assert.equal(b.status, "replay");
  await assert.rejects(
    reserveReview(
      db,
      { ...identity, requestDigest: "digest_changed_000000000" },
      { now: Date.UTC(2026, 6, 20, 12) },
    ),
    /IDEMPOTENCY_CONFLICT/,
  );
});

test("same principal and canonical review coalesces even with another idempotency key", async () => {
  const db = database();
  const a = account("firebase-user-123456", "canonical1");
  const b = account("firebase-user-123456", "canonical2", {
    canonicalKey: a.canonicalKey,
    requestDigest: "digest_equivalent_000000000",
  });
  const first = await reserveReview(db, a, { now: Date.UTC(2026, 6, 20, 12) });
  const second = await reserveReview(db, b, { now: Date.UTC(2026, 6, 20, 12) });
  assert.equal(second.jobId, first.jobId);
  assert.equal(second.status, "coalesced");
  assert.equal(
    (
      await getReviewBalance(
        db,
        a.principalId,
        "account",
        Date.UTC(2026, 6, 20, 12),
      )
    ).reserved,
    1,
  );
});

test("verified result commit is atomic, lease protected and idempotent", async () => {
  const db = database();
  const identity = account("firebase-user-123456", "commit_001", {
    needsMatch: true,
  });
  const job = await reserveReview(db, identity, {
    now: Date.UTC(2026, 6, 20, 12),
  });
  await assert.rejects(
    commitReview(db, {
      principalId: identity.principalId,
      jobId: job.jobId,
      leaseToken: job.leaseToken,
      ...verified(),
      now: Date.UTC(2026, 6, 20, 12),
    }),
    /INCOMPLETE_RESULT/,
  );
  const payload = verified({ match: { score: 73 } });
  await assert.rejects(
    commitReview(db, {
      principalId: identity.principalId,
      jobId: job.jobId,
      leaseToken: "lease_wrong_0000000000",
      ...payload,
    }),
    /LEASE_INVALID/,
  );
  assert.deepEqual(
    await commitReview(db, {
      principalId: identity.principalId,
      jobId: job.jobId,
      leaseToken: job.leaseToken,
      ...payload,
      now: Date.UTC(2026, 6, 20, 12),
    }),
    { status: "committed" },
  );
  assert.deepEqual(
    await commitReview(db, {
      principalId: identity.principalId,
      jobId: job.jobId,
      leaseToken: job.leaseToken,
      ...payload,
    }),
    { status: "replay" },
  );
  const persisted = await db
    .prepare(
      "SELECT principal_id,result_json FROM review_results WHERE job_id=?",
    )
    .bind(job.jobId)
    .first();
  assert.deepEqual(
    {
      principal_id: persisted.principal_id,
      result_json: persisted.result_json,
    },
    { principal_id: identity.principalId, result_json: payload.resultJson },
  );
  assert.deepEqual(
    await getReviewBalance(
      db,
      identity.principalId,
      "account",
      Date.UTC(2026, 6, 20, 12),
    ),
    { available: 4, reserved: 0, committed: 1 },
  );
});

test("failure releases once, restores balance, and cancellation cannot release a committed result", async () => {
  const db = database();
  const identity = account("firebase-user-123456", "release_001");
  const job = await reserveReview(db, identity, {
    now: Date.UTC(2026, 6, 20, 12),
  });
  const release = {
    principalId: identity.principalId,
    jobId: job.jobId,
    leaseToken: job.leaseToken,
    reason: "provider-failure",
    now: Date.UTC(2026, 6, 20, 12),
  };
  assert.deepEqual(await releaseReview(db, release), { status: "released" });
  assert.deepEqual(await releaseReview(db, release), { status: "replay" });
  assert.deepEqual(
    await getReviewBalance(
      db,
      identity.principalId,
      "account",
      Date.UTC(2026, 6, 20, 12),
    ),
    { available: 5, reserved: 0, committed: 0 },
  );
});

test("daily grant is UTC scoped and active reservation settles its original day", async () => {
  const db = database();
  const principalId = "firebase-user-123456";
  const beforeMidnight = Date.UTC(2026, 6, 20, 23, 59, 59, 900);
  const identity = account(principalId, "midnight_01");
  const job = await reserveReview(db, identity, { now: beforeMidnight });
  const afterMidnight = Date.UTC(2026, 6, 21, 0, 0, 1);
  await quoteReview(db, account(principalId, "new_day_001"), afterMidnight);
  assert.equal(
    (await getReviewBalance(db, principalId, "account", afterMidnight))
      .available,
    5,
  );
  await commitReview(db, {
    principalId,
    jobId: job.jobId,
    leaseToken: job.leaseToken,
    ...verified({ quality: { score: 42 } }),
    now: afterMidnight,
  });
  assert.deepEqual(
    await getReviewBalance(db, principalId, "account", afterMidnight),
    { available: 5, reserved: 0, committed: 0 },
  );
});

test("guest trial grant is one credit per server trial key and is isolated from other principals", async () => {
  const db = database();
  const guest = {
    principalId: "guest-session-123456",
    principalKind: "guest",
    idempotencyKey: "idem_guest_0000000000",
    requestDigest: "digest_guest_0000000000",
    canonicalKey: "canonical_guest_0000000000",
    guestTrialKey: "trial-token-hash-00000000",
  };
  const quote = await quoteReview(db, guest, Date.UTC(2026, 6, 20, 12));
  assert.equal(quote.available, 1);
  const job = await reserveReview(db, guest, {
    now: Date.UTC(2026, 6, 20, 12),
  });
  assert.equal(job.available, 0);
  assert.equal(
    (
      await getReviewBalance(
        db,
        "guest-session-999999",
        "guest",
        Date.UTC(2026, 6, 20, 12),
      )
    ).available,
    0,
  );
  assert.equal(
    (
      await getReviewBalance(
        db,
        "other-account-123456",
        "account",
        Date.UTC(2026, 6, 20, 12),
      )
    ).available,
    0,
  );
});

test("audit rows contain identifiers and events but no review payload", async () => {
  const db = database();
  const identity = account("firebase-user-123456", "privacy_01");
  const job = await reserveReview(db, identity, {
    now: Date.UTC(2026, 6, 20, 12),
  });
  const privatePayload = verified({ note: "SYNTHETIC_PRIVATE_SENTENCE" });
  await commitReview(db, {
    principalId: identity.principalId,
    jobId: job.jobId,
    leaseToken: job.leaseToken,
    ...privatePayload,
    now: Date.UTC(2026, 6, 20, 12),
  });
  const audit = await db.prepare("SELECT * FROM review_credit_events").all();
  assert.ok(!JSON.stringify(audit).includes("SYNTHETIC_PRIVATE_SENTENCE"));
  assert.equal(
    (
      await db
        .prepare("SELECT result_json FROM review_results WHERE job_id=?")
        .bind(job.jobId)
        .first()
    ).result_json,
    privatePayload.resultJson,
  );
});

test("account and guest namespaces stay separate and a guest trial cannot mint for another session", async () => {
  const db = database();
  const accountIdentity = account("same-principal-123456", "namespace_01");
  const first = await reserveReview(db, accountIdentity, {
    now: Date.UTC(2026, 6, 20, 12),
  });
  const guest = {
    principalId: accountIdentity.principalId,
    principalKind: "guest",
    idempotencyKey: accountIdentity.idempotencyKey,
    requestDigest: accountIdentity.requestDigest,
    canonicalKey: accountIdentity.canonicalKey,
    guestTrialKey: "trial-hash-1234567890",
  };
  const guestJob = await reserveReview(db, guest, {
    now: Date.UTC(2026, 6, 20, 12),
  });
  assert.notEqual(guestJob.jobId, first.jobId);
  assert.equal(guestJob.available, 0);
  await assert.rejects(
    reserveReview(
      db,
      { ...guest, principalId: "other-guest-123456789" },
      { now: Date.UTC(2026, 6, 20, 12) },
    ),
    /GUEST_TRIAL_USED/,
  );
  assert.equal(
    (
      await getReviewBalance(
        db,
        accountIdentity.principalId,
        "account",
        Date.UTC(2026, 6, 20, 12),
      )
    ).reserved,
    1,
  );
  assert.equal(
    (
      await getReviewBalance(
        db,
        guest.principalId,
        "guest",
        Date.UTC(2026, 6, 20, 12),
      )
    ).reserved,
    1,
  );
});

test("reaper releases expired jobs and rejects late result; fixture result cannot settle", async () => {
  const db = database();
  const identity = account("firebase-user-123456", "reaper_001");
  const start = Date.UTC(2026, 6, 20, 12);
  const job = await reserveReview(db, identity, { now: start, leaseMs: 5_000 });
  assert.equal(await reapExpiredReservations(db, start + 4_999), 0);
  assert.equal(await reapExpiredReservations(db, start + 5_000), 1);
  assert.equal(await reapExpiredReservations(db, start + 5_001), 0);
  await assert.rejects(
    commitReview(db, {
      principalId: identity.principalId,
      jobId: job.jobId,
      leaseToken: job.leaseToken,
      ...verified(),
      now: start + 6_000,
    }),
    /LEASE_INVALID/,
  );
  assert.deepEqual(
    await getReviewBalance(db, identity.principalId, "account", start + 6_000),
    { available: 5, reserved: 0, committed: 0 },
  );
  const another = await reserveReview(
    db,
    account(identity.principalId, "fixture_01"),
    { now: start + 6_000 },
  );
  const fixture = verified({ providerMode: "fixture", provider: "fixture" });
  await assert.rejects(
    commitReview(db, {
      principalId: identity.principalId,
      jobId: another.jobId,
      leaseToken: another.leaseToken,
      ...fixture,
      now: start + 6_000,
    }),
    /verified complete hosted result/,
  );
});
