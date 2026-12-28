import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import {
  reserveReview,
  commitReview,
  getReviewBalance,
  releaseReview,
  reapExpiredReservations,
} from "../server/review-ledger.ts";
const mf = new Miniflare(
  await convertV4MiniflareOptions({
    compatibilityDate: "2026-05-01",
    modules: true,
    script: 'export default {fetch(){return new Response("offline")}}',
    d1Databases: ["DB"],
  }),
);
try {
  const db = await mf.getD1Database("DB");
  for (const path of [
    "migrations/0002_review_ledger.sql",
    "migrations/0003_review_usage.sql",
  ]) {
    const sql = readFileSync(path, "utf8")
      .replace(/--.*$/gm, "")
      .split(";")
      .map((x) => x.trim())
      .filter(Boolean);
    await db.batch(sql.map((q) => db.prepare(q)));
  }
  const principalId = "synthetic_owner_d1";
  const now = Date.UTC(2026, 11, 28, 4);
  const identity = (i) => ({
    principalId,
    principalKind: "account",
    idempotencyKey: "synthetic_key_0000" + i,
    requestDigest: "synthetic_digest_00" + i,
    canonicalKey: "synthetic_canonical_00" + i,
  });
  const results = await Promise.allSettled(
    Array.from({ length: 6 }, (_, i) =>
      reserveReview(db, identity(i), { now }),
    ),
  );
  const jobs = results
    .filter((r) => r.status === "fulfilled")
    .map((r) => r.value);
  assert.equal(jobs.length, 5);
  assert.equal(
    results.find((r) => r.status === "rejected").reason.message,
    "INSUFFICIENT_CREDITS",
  );
  const resultJson = JSON.stringify({
    status: "complete",
    verified: true,
    providerMode: "hosted",
    providerId: "jev",
    quality: { score: 50 },
    match: null,
    artifactIntegrity: { status: "unverified" },
  });
  const resultDigest =
    "sha256:" + createHash("sha256").update(resultJson).digest("hex");
  await commitReview(db, {
    ...jobs[0],
    principalId,
    now,
    resultJson,
    resultDigest,
  });
  await releaseReview(db, {
    ...jobs[1],
    principalId,
    now,
    reason: "cancelled",
  });
  assert.equal(await reapExpiredReservations(db, now + 200000), 3);
  assert.deepEqual(
    await getReviewBalance(db, principalId, "account", now + 200000),
    { available: 4, reserved: 0, committed: 1 },
  );
  console.log(
    "Local Miniflare D1 passed migrations, 6 on 5, settlement, release and 3 recoveries",
  );
} finally {
  await mf.dispose();
}
