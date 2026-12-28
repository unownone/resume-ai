import { z } from "zod";
import type { ResumeDatabase, WorkerDatabase } from "./contracts.ts";

export type PrincipalKind = "account" | "guest";
type LedgerDb = ResumeDatabase & Pick<WorkerDatabase, "batch">;

export interface ReviewIdentity {
  /** Server-derived Firebase UID or server-issued guest principal, never a request field. */
  principalId: string;
  principalKind: PrincipalKind;
  /** Opaque stable request key and canonical review fingerprint. No source text. */
  idempotencyKey: string;
  requestDigest: string;
  canonicalKey: string;
  needsMatch?: boolean;
  /** Required for a guest; a server-issued, consented and hashed trial token. */
  guestTrialKey?: string;
}

export interface ReviewQuote {
  cost: 0 | 1;
  available: number;
  status: "new" | "replay" | "coalesced";
  jobId?: string;
  jobStatus?: "reserved" | "committed" | "released";
}

export interface ReviewReservation extends Omit<ReviewQuote, "status"> {
  jobId: string;
  leaseToken?: string;
  status: "reserved" | "replay" | "coalesced";
}

const validOpaque = (value: string, field: string): void => {
  if (
    typeof value !== "string" ||
    value.length < 16 ||
    value.length > 200 ||
    /\s/u.test(value)
  ) {
    throw new TypeError(`${field} must be a bounded opaque identifier.`);
  }
};

const ownerCheck = (identity: ReviewIdentity): void => {
  if (
    identity.principalKind !== "account" &&
    identity.principalKind !== "guest"
  )
    throw Error("INVALID_PRINCIPAL");
  validOpaque(identity.principalId, "principalId");
  validOpaque(identity.idempotencyKey, "idempotencyKey");
  validOpaque(identity.requestDigest, "requestDigest");
  validOpaque(identity.canonicalKey, "canonicalKey");
  if (identity.principalKind === "guest") {
    if (!identity.guestTrialKey)
      throw new TypeError("A guest trial key is required.");
    validOpaque(identity.guestTrialKey, "guestTrialKey");
  }
};

async function ensureGrant(
  db: LedgerDb,
  identity: Pick<ReviewIdentity, "principalId" | "principalKind" | "guestTrialKey">,
  now: number,
): Promise<void> {
  const day = new Date(now).toISOString().slice(0, 10);
  const source =
    identity.principalKind === "account" ? "daily-free" : "guest-trial";
  const grantKey =
    identity.principalKind === "account" ? day : identity.guestTrialKey!;
  const amount = identity.principalKind === "account" ? 5 : 1;
  if (identity.principalKind === "guest") {
    const used = await db
      .prepare(
        `SELECT principal_id,grant_key FROM review_credit_grants WHERE source='guest-trial' AND (grant_key=? OR principal_id=?)`,
      )
      .bind(grantKey, identity.principalId)
      .first<{ principal_id: string; grant_key: string }>();
    if (
      used &&
      (used.principal_id !== identity.principalId ||
        used.grant_key !== grantKey)
    )
      throw new Error("GUEST_TRIAL_USED");
  }
  const expiresAt =
    identity.principalKind === "account"
      ? Date.parse(
          `${new Date(now).toISOString().slice(0, 10)}T23:59:59.999Z`,
        ) + 1
      : null;
  const id = `grant_${source}_${identity.principalId}_${grantKey}`;
  await db.batch([
    db
      .prepare(
        `INSERT INTO review_credit_grants(id,principal_id,principal_kind,source,grant_key,amount,expires_at,created_at)
      VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(principal_id,source,grant_key) DO NOTHING`,
      )
      .bind(
        id,
        identity.principalId,
        identity.principalKind,
        source,
        grantKey,
        amount,
        expiresAt,
        now,
      ),
    db
      .prepare(
        `INSERT INTO review_credit_events(id,principal_id,grant_id,kind,amount,created_at)
      SELECT ?,?,?, 'grant',?,? WHERE EXISTS (SELECT 1 FROM review_credit_grants WHERE id=? AND principal_id=? AND source=? AND grant_key=?)
      ON CONFLICT(id) DO NOTHING`,
      )
      .bind(
        `grant-event_${source}_${identity.principalId}_${grantKey}`,
        identity.principalId,
        id,
        amount,
        now,
        id,
        identity.principalId,
        source,
        grantKey,
      ),
  ]);
}

async function availableBalance(
  db: ResumeDatabase,
  principalId: string,
  principalKind: PrincipalKind,
  now: number,
): Promise<number> {
  const row = await db
    .prepare(
      `SELECT COALESCE(SUM(g.amount - COALESCE(a.used,0)),0) AS available
    FROM review_credit_grants g LEFT JOIN (
      SELECT grant_id, SUM(CASE WHEN state IN ('reserved','committed') THEN 1 ELSE 0 END) AS used
      FROM review_credit_allocations GROUP BY grant_id
    ) a ON a.grant_id=g.id
    WHERE g.principal_id=? AND g.principal_kind=? AND (g.expires_at IS NULL OR g.expires_at>?)`,
    )
    .bind(principalId, principalKind, now)
    .first<{ available: number }>();
  return Math.max(0, Number(row?.available ?? 0));
}

async function existing(
  db: ResumeDatabase,
  identity: ReviewIdentity,
): Promise<{
  id: string;
  request_digest: string;
  status: "reserved" | "committed" | "released";
  lease_token: string | null;
} | null> {
  return db
    .prepare(
      `SELECT id,request_digest,status,lease_token FROM review_jobs WHERE principal_id=? AND principal_kind=? AND idempotency_key=?`,
    )
    .bind(identity.principalId, identity.principalKind, identity.idempotencyKey)
    .first();
}

async function activeCanonical(
  db: ResumeDatabase,
  identity: ReviewIdentity,
): Promise<{ id: string; status: "reserved" } | null> {
  return db
    .prepare(
      `SELECT id,status FROM review_jobs WHERE principal_id=? AND principal_kind=? AND canonical_key=? AND status='reserved'`,
    )
    .bind(identity.principalId, identity.principalKind, identity.canonicalKey)
    .first();
}

async function completedCanonical(
  db: ResumeDatabase,
  identity: ReviewIdentity,
): Promise<{ id: string; status: "committed" } | null> {
  return db
    .prepare(
      `SELECT id,status FROM review_jobs WHERE principal_id=? AND principal_kind=? AND canonical_key=? AND status='committed' AND EXISTS (SELECT 1 FROM review_results r WHERE r.job_id=review_jobs.id) ORDER BY updated_at DESC LIMIT 1`,
    )
    .bind(identity.principalId, identity.principalKind, identity.canonicalKey)
    .first();
}

export async function quoteReview(
  db: LedgerDb,
  identity: ReviewIdentity,
  now = Date.now(),
): Promise<ReviewQuote> {
  ownerCheck(identity);
  await ensureGrant(db, identity, now);
  const prior = await existing(db, identity);
  const active =
    prior ??
    (await activeCanonical(db, identity)) ??
    (await completedCanonical(db, identity));
  if (prior && prior.request_digest !== identity.requestDigest)
    throw new Error("IDEMPOTENCY_CONFLICT");
  return {
    cost: prior || active ? 0 : 1,
    available: await availableBalance(
      db,
      identity.principalId,
      identity.principalKind,
      now,
    ),
    status: prior ? "replay" : active ? "coalesced" : "new",
    ...(active
      ? {
          jobId: active.id,
          jobStatus: "status" in active ? active.status : prior!.status,
        }
      : {}),
  };
}

export async function reserveReview(
  db: LedgerDb,
  identity: ReviewIdentity,
  options: { now?: number; leaseMs?: number; maxCost?: 0 | 1 } = {},
): Promise<ReviewReservation> {
  ownerCheck(identity);
  const now = options.now ?? Date.now();
  const leaseMs = Math.min(
    Math.max(options.leaseMs ?? 120_000, 5_000),
    15 * 60_000,
  );
  await ensureGrant(db, identity, now);
  const prior = await existing(db, identity);
  if (prior) {
    if (prior.request_digest !== identity.requestDigest)
      throw new Error("IDEMPOTENCY_CONFLICT");
    return {
      jobId: prior.id,
      cost: 0,
      available: await availableBalance(
        db,
        identity.principalId,
        identity.principalKind,
        now,
      ),
      status: "replay",
      jobStatus: prior.status,
    };
  }
  const coalesced = await activeCanonical(db, identity);
  if (coalesced)
    return {
      jobId: coalesced.id,
      cost: 0,
      available: await availableBalance(
        db,
        identity.principalId,
        identity.principalKind,
        now,
      ),
      status: "coalesced",
      jobStatus: "reserved",
    };
  const completed = await completedCanonical(db, identity);
  if (completed)
    return {
      jobId: completed.id,
      cost: 0,
      available: await availableBalance(
        db,
        identity.principalId,
        identity.principalKind,
        now,
      ),
      status: "coalesced",
      jobStatus: "committed",
    };

  if (options.maxCost === 0) throw Error("QUOTE_EXPIRED_OR_CHANGED");
  const jobId = `rj_${crypto.randomUUID()}`;
  const leaseToken = `lease_${crypto.randomUUID()}`;
  try {
    await db.batch([
      db
        .prepare(
          `INSERT INTO review_jobs(id,principal_id,principal_kind,idempotency_key,request_digest,canonical_key,needs_match,status,lease_token,lease_expires_at,created_at,updated_at)
        SELECT ?,?,?,?,?,?,?,'reserved',?,?,?,? WHERE EXISTS (
          SELECT 1 FROM review_credit_grants g LEFT JOIN (
            SELECT grant_id,COUNT(*) used FROM review_credit_allocations WHERE state IN ('reserved','committed') GROUP BY grant_id
          ) a ON a.grant_id=g.id WHERE g.principal_id=? AND g.principal_kind=? AND (g.expires_at IS NULL OR g.expires_at>?) AND g.amount>COALESCE(a.used,0)
        ) AND NOT EXISTS (SELECT 1 FROM review_jobs WHERE principal_id=? AND principal_kind=? AND canonical_key=? AND
          (status='reserved' OR (status='committed' AND EXISTS (SELECT 1 FROM review_results r WHERE r.job_id=review_jobs.id))))`,
        )
        .bind(
          jobId,
          identity.principalId,
          identity.principalKind,
          identity.idempotencyKey,
          identity.requestDigest,
          identity.canonicalKey,
          identity.needsMatch ? 1 : 0,
          leaseToken,
          now + leaseMs,
          now,
          now,
          identity.principalId,
          identity.principalKind,
          now,
          identity.principalId,
          identity.principalKind,
          identity.canonicalKey,
        ),
      db
        .prepare(
          `INSERT INTO review_credit_allocations(job_id,grant_id,state,created_at,updated_at)
        SELECT ?,g.id,'reserved',?,? FROM review_credit_grants g LEFT JOIN (
          SELECT grant_id,COUNT(*) used FROM review_credit_allocations WHERE state IN ('reserved','committed') GROUP BY grant_id
        ) a ON a.grant_id=g.id WHERE g.principal_id=? AND g.principal_kind=? AND (g.expires_at IS NULL OR g.expires_at>?) AND g.amount>COALESCE(a.used,0)
          AND EXISTS (SELECT 1 FROM review_jobs WHERE id=? AND status='reserved')
        ORDER BY CASE WHEN g.expires_at IS NULL THEN 1 ELSE 0 END,g.expires_at,g.created_at LIMIT 1`,
        )
        .bind(
          jobId,
          now,
          now,
          identity.principalId,
          identity.principalKind,
          now,
          jobId,
        ),
      db
        .prepare(
          `INSERT INTO review_credit_events(id,principal_id,job_id,grant_id,kind,amount,created_at)
        SELECT ?,j.principal_id,a.job_id,a.grant_id,'reserve',1,? FROM review_credit_allocations a JOIN review_jobs j ON j.id=a.job_id WHERE a.job_id=?`,
        )
        .bind(`reserve-event_${jobId}`, now, jobId),
    ]);
  } catch (error) {
    const raced = await existing(db, identity);
    if (raced && raced.request_digest !== identity.requestDigest)
      throw new Error("IDEMPOTENCY_CONFLICT");
    if (raced?.request_digest === identity.requestDigest)
      return {
        jobId: raced.id,
        cost: 0,
        available: await availableBalance(
          db,
          identity.principalId,
          identity.principalKind,
          now,
        ),
        status: "replay",
        jobStatus: raced.status,
      };
    const dupe = await activeCanonical(db, identity);
    if (dupe)
      return {
        jobId: dupe.id,
        cost: 0,
        available: await availableBalance(
          db,
          identity.principalId,
          identity.principalKind,
          now,
        ),
        status: "coalesced",
        jobStatus: "reserved",
      };
    const done = await completedCanonical(db, identity);
    if (done)
      return {
        jobId: done.id,
        cost: 0,
        available: await availableBalance(
          db,
          identity.principalId,
          identity.principalKind,
          now,
        ),
        status: "coalesced",
        jobStatus: "committed",
      };
    throw error;
  }
  const row = await db
    .prepare(
      `SELECT j.id,j.lease_token,j.status,a.job_id AS allocated FROM review_jobs j LEFT JOIN review_credit_allocations a ON a.job_id=j.id WHERE j.id=? AND j.principal_id=?`,
    )
    .bind(jobId, identity.principalId)
    .first<{
      id: string;
      lease_token: string;
      status: "reserved";
      allocated: string | null;
    }>();
  if (!row) {
    const raced = await existing(db, identity);
    if (raced && raced.request_digest !== identity.requestDigest)
      throw new Error("IDEMPOTENCY_CONFLICT");
    if (raced)
      return {
        jobId: raced.id,
        cost: 0,
        available: await availableBalance(
          db,
          identity.principalId,
          identity.principalKind,
          now,
        ),
        status: "replay",
        jobStatus: raced.status,
      };
    const duplicate = await activeCanonical(db, identity);
    if (duplicate)
      return {
        jobId: duplicate.id,
        cost: 0,
        available: await availableBalance(
          db,
          identity.principalId,
          identity.principalKind,
          now,
        ),
        status: "coalesced",
        jobStatus: "reserved",
      };
    const cached = await completedCanonical(db, identity);
    if (cached)
      return {
        jobId: cached.id,
        cost: 0,
        available: await availableBalance(
          db,
          identity.principalId,
          identity.principalKind,
          now,
        ),
        status: "coalesced",
        jobStatus: "committed",
      };
    throw new Error("INSUFFICIENT_CREDITS");
  }
  if (!row.allocated) throw new Error("RESERVATION_INVARIANT");
  return {
    jobId,
    leaseToken: row.lease_token,
    cost: 1,
    available: await availableBalance(
      db,
      identity.principalId,
      identity.principalKind,
      now,
    ),
    status: "reserved",
    jobStatus: row.status,
  };
}

// The trusted caller validates evidence before settlement. This independent
// shape check also prevents a partial combined result from consuming credit.
const score = z.object({ score: z.number().int().min(0).max(100) });
const completeResult = z.object({
  status: z.literal("complete"),
  verified: z.literal(true),
  providerMode: z.literal("hosted"),
  providerId: z.literal("jev"),
  quality: score,
  match: score.nullable(),
  artifactIntegrity: z.object({ status: z.literal("unverified") }),
});

export async function commitReview(
  db: LedgerDb,
  input: {
    principalId: string;
    jobId: string;
    leaseToken: string;
    resultDigest: string;
    resultJson: string;
    now?: number;
  },
): Promise<{ status: "committed" | "replay" }> {
  validOpaque(input.principalId, "principalId");
  validOpaque(input.jobId, "jobId");
  validOpaque(input.leaseToken, "leaseToken");
  if (!/^sha256:[a-f0-9]{64}$/u.test(input.resultDigest))
    throw new TypeError("resultDigest must be a SHA-256 digest.");
  if (
    typeof input.resultJson !== "string" ||
    input.resultJson.length > 1_000_000
  )
    throw Error("Invalid result");
  let parsed: unknown;
  try {
    parsed = JSON.parse(input.resultJson);
  } catch {
    throw new TypeError("resultJson must be valid JSON.");
  }
  const resultShape = completeResult.safeParse(parsed);
  if (!resultShape.success)
    throw new TypeError(
      "A bounded verified complete hosted result is required.",
    );
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(input.resultJson),
  );
  const computed = `sha256:${Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("")}`;
  if (computed !== input.resultDigest)
    throw new Error("RESULT_DIGEST_MISMATCH");
  const now = input.now ?? Date.now();
  const row = await db
    .prepare(
      `SELECT status,lease_token,lease_expires_at,needs_match FROM review_jobs WHERE id=? AND principal_id=?`,
    )
    .bind(input.jobId, input.principalId)
    .first<{
      status: string;
      lease_token: string | null;
      lease_expires_at: number | null;
      needs_match: number;
    }>();
  if (!row) throw new Error("JOB_NOT_FOUND");
  if (Boolean(row.needs_match) !== Boolean(resultShape.data.match))
    throw Error("INCOMPLETE_RESULT");
  if (row.status === "committed") {
    const result = await db
      .prepare(
        `SELECT result_digest FROM review_results WHERE job_id=? AND principal_id=?`,
      )
      .bind(input.jobId, input.principalId)
      .first<{ result_digest: string }>();
    if (result?.result_digest !== input.resultDigest)
      throw new Error("RESULT_CONFLICT");
    return { status: "replay" };
  }
  if (
    row.status !== "reserved" ||
    row.lease_token !== input.leaseToken ||
    (row.lease_expires_at ?? 0) <= now
  )
    throw new Error("LEASE_INVALID");
  await db.batch([
    db
      .prepare(
        `UPDATE review_jobs SET status='committed',updated_at=?,lease_token=NULL,lease_expires_at=NULL WHERE id=? AND principal_id=? AND status='reserved' AND lease_token=? AND lease_expires_at>?`,
      )
      .bind(now, input.jobId, input.principalId, input.leaseToken, now),
    db
      .prepare(
        `UPDATE review_credit_allocations SET state='committed',updated_at=? WHERE job_id=? AND state='reserved' AND EXISTS (SELECT 1 FROM review_jobs WHERE id=? AND status='committed')`,
      )
      .bind(now, input.jobId, input.jobId),
    db
      .prepare(
        `INSERT INTO review_results(job_id,principal_id,result_digest,result_json,created_at) SELECT ?,?,?,?,? WHERE EXISTS (SELECT 1 FROM review_jobs WHERE id=? AND status='committed') ON CONFLICT(job_id) DO NOTHING`,
      )
      .bind(
        input.jobId,
        input.principalId,
        input.resultDigest,
        input.resultJson,
        now,
        input.jobId,
      ),
    db
      .prepare(
        `INSERT INTO review_credit_events(id,principal_id,job_id,grant_id,kind,amount,created_at) SELECT ?,j.principal_id,a.job_id,a.grant_id,'commit',1,? FROM review_credit_allocations a JOIN review_jobs j ON j.id=a.job_id WHERE a.job_id=? AND j.status='committed' ON CONFLICT(job_id,kind) DO NOTHING`,
      )
      .bind(`commit-event_${input.jobId}`, now, input.jobId),
  ]);
  const result = await db
    .prepare(
      `SELECT j.status,j.lease_token,r.result_digest FROM review_jobs j LEFT JOIN review_results r ON r.job_id=j.id WHERE j.id=? AND j.principal_id=?`,
    )
    .bind(input.jobId, input.principalId)
    .first<{
      status: string;
      lease_token: string | null;
      result_digest: string | null;
    }>();
  if (
    result?.status !== "committed" ||
    result.result_digest !== input.resultDigest
  )
    throw new Error("LEASE_INVALID");
  return { status: "committed" };
}

export async function releaseReview(
  db: LedgerDb,
  input: {
    principalId: string;
    jobId: string;
    leaseToken: string;
    reason: string;
    now?: number;
  },
): Promise<{ status: "released" | "replay" }> {
  validOpaque(input.principalId, "principalId");
  validOpaque(input.jobId, "jobId");
  validOpaque(input.leaseToken, "leaseToken");
  if (
    !/^(provider-failure|provider-budget-exhausted|invalid-result|cancelled|timeout|operator-recovery)$/u.test(
      input.reason,
    )
  )
    throw new TypeError("Unsupported release reason.");
  const now = input.now ?? Date.now();
  const row = await db
    .prepare(
      `SELECT status,lease_token FROM review_jobs WHERE id=? AND principal_id=?`,
    )
    .bind(input.jobId, input.principalId)
    .first<{ status: string; lease_token: string | null }>();
  if (!row) throw new Error("JOB_NOT_FOUND");
  if (row.status === "released") return { status: "replay" };
  if (row.status !== "reserved" || row.lease_token !== input.leaseToken)
    throw new Error("LEASE_INVALID");
  await db.batch([
    db
      .prepare(
        `UPDATE review_jobs SET status='released',release_reason=?,updated_at=?,lease_token=NULL,lease_expires_at=NULL WHERE id=? AND principal_id=? AND status='reserved' AND lease_token=?`,
      )
      .bind(
        input.reason,
        now,
        input.jobId,
        input.principalId,
        input.leaseToken,
      ),
    db
      .prepare(
        `UPDATE review_credit_allocations SET state='released',updated_at=? WHERE job_id=? AND state='reserved' AND EXISTS (SELECT 1 FROM review_jobs WHERE id=? AND status='released')`,
      )
      .bind(now, input.jobId, input.jobId),
    db
      .prepare(
        `INSERT INTO review_credit_events(id,principal_id,job_id,grant_id,kind,amount,created_at) SELECT ?,j.principal_id,a.job_id,a.grant_id,'release',1,? FROM review_credit_allocations a JOIN review_jobs j ON j.id=a.job_id WHERE a.job_id=? AND j.status='released' ON CONFLICT(job_id,kind) DO NOTHING`,
      )
      .bind(`release-event_${input.jobId}`, now, input.jobId),
  ]);
  const status = await db
    .prepare(`SELECT status FROM review_jobs WHERE id=? AND principal_id=?`)
    .bind(input.jobId, input.principalId)
    .first<{ status: string }>();
  if (status?.status !== "released") throw new Error("LEASE_INVALID");
  return { status: "released" };
}

/** Release expired reservations before serving new work. Late workers cannot
 * commit because the terminal state and lease token are checked atomically. */
export async function reapExpiredReservations(
  db: LedgerDb,
  now = Date.now(),
  limit = 100,
): Promise<number> {
  const boundedLimit = Math.max(1, Math.min(Math.trunc(limit), 25));
  const jobs = await db
    .prepare(
      `SELECT id,principal_id,lease_token FROM review_jobs WHERE status='reserved' AND lease_expires_at<=? ORDER BY lease_expires_at LIMIT ?`,
    )
    .bind(now, boundedLimit)
    .all<{ id: string; principal_id: string; lease_token: string }>();
  let reaped = 0;
  for (const job of jobs.results) {
    const transitions = await db.batch([
      db
        .prepare(
          `UPDATE review_jobs SET status='released',release_reason='operator-recovery',updated_at=?,lease_token=NULL,lease_expires_at=NULL WHERE id=? AND principal_id=? AND status='reserved' AND lease_token=? AND lease_expires_at<=?`,
        )
        .bind(now, job.id, job.principal_id, job.lease_token, now),
      db
        .prepare(
          `UPDATE review_credit_allocations SET state='released',updated_at=? WHERE job_id=? AND state='reserved' AND EXISTS (SELECT 1 FROM review_jobs WHERE id=? AND status='released')`,
        )
        .bind(now, job.id, job.id),
      db
        .prepare(
          `INSERT INTO review_credit_events(id,principal_id,job_id,grant_id,kind,amount,created_at) SELECT ?,j.principal_id,a.job_id,a.grant_id,'release',1,? FROM review_credit_allocations a JOIN review_jobs j ON j.id=a.job_id WHERE a.job_id=? AND j.status='released' ON CONFLICT(job_id,kind) DO NOTHING`,
        )
        .bind(`release-event_${job.id}`, now, job.id),
    ]);
    if (
      Array.isArray(transitions) && Number(transitions[0]?.meta?.changes) === 1
    )
      reaped += 1;
  }
  return reaped;
}

export async function getReviewBalance(
  db: ResumeDatabase,
  principalId: string,
  principalKind: PrincipalKind,
  now = Date.now(),
): Promise<{ available: number; reserved: number; committed: number }> {
  validOpaque(principalId, "principalId");
  const row = await db
    .prepare(
      `SELECT
    COALESCE(SUM(g.amount),0) AS grants,
    COALESCE(SUM((SELECT COUNT(*) FROM review_credit_allocations a WHERE a.grant_id=g.id AND a.state='reserved')),0) AS reserved,
    COALESCE(SUM((SELECT COUNT(*) FROM review_credit_allocations a WHERE a.grant_id=g.id AND a.state='committed')),0) AS committed
    FROM review_credit_grants g WHERE g.principal_id=? AND g.principal_kind=? AND (g.expires_at IS NULL OR g.expires_at>?)`,
    )
    .bind(principalId, principalKind, now)
    .first<{ grants: number; reserved: number; committed: number }>();
  const reserved = Number(row?.reserved ?? 0),
    committed = Number(row?.committed ?? 0),
    grants = Number(row?.grants ?? 0);
  return {
    available: Math.max(0, grants - reserved - committed),
    reserved,
    committed,
  };
}

// Internal owner-scoped access only. A deliberate purge preserves accounting
// and idempotency tombstones while invalidating content-based cache reuse.
export async function readReviewResult(
  db: ResumeDatabase,
  owner: Pick<ReviewIdentity, "principalId" | "principalKind">,
  jobId: string,
) {
  return db
    .prepare(
      `SELECT r.result_json,r.result_digest FROM review_results r JOIN review_jobs j ON j.id=r.job_id
    WHERE j.id=? AND j.principal_id=? AND j.principal_kind=? AND j.status='committed' AND (j.principal_kind='account' OR r.created_at>?)`,
    )
    .bind(jobId, owner.principalId, owner.principalKind, Date.now()-86400000)
    .first<{ result_json: string; result_digest: string }>();
}

export async function deleteReviewResult(
  db: ResumeDatabase,
  owner: Pick<ReviewIdentity, "principalId" | "principalKind">,
  jobId: string,
) {
  const result = await db
    .prepare(
      `DELETE FROM review_results WHERE job_id=? AND EXISTS
    (SELECT 1 FROM review_jobs j WHERE j.id=review_results.job_id AND j.principal_id=? AND j.principal_kind=?)`,
    )
    .bind(jobId, owner.principalId, owner.principalKind)
    .run();
  return Number(result.meta.changes) === 1;
}

/** Authenticated usage reads create the same idempotent daily free grant. */
export async function ensureAccountReviewBalance(db: LedgerDb, principalId: string, now = Date.now()) {
  validOpaque(principalId, "principalId");
  await ensureGrant(db, { principalId, principalKind: "account" }, now);
  return getReviewBalance(db, principalId, "account", now);
}

/** Guest caller must have an independently verified, unexpired server trial. */
export async function ensureGuestReviewBalance(db: LedgerDb, principalId: string, guestTrialKey: string, now = Date.now()) {
  validOpaque(principalId, "principalId");
  validOpaque(guestTrialKey, "guestTrialKey");
  await ensureGrant(db, { principalId, principalKind: "guest", guestTrialKey }, now);
  return getReviewBalance(db, principalId, "guest", now);
}
