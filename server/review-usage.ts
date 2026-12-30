import { z } from "zod";
import type { ResumeDatabase } from "./contracts.ts";

// Provider spend and user entitlements are independent. Owner-approved
// production prepaid configuration was verified 2026-12-30. Reserve the
// full 64k context at the standard list rate ($0.042/M input, output free):
// 1,000 calls / 64M input = at most $2.688 at that documented rate. This
// is a finite application allowance, not a claim about actual provider
// billing. Expire before the observed Jan 17 promo expiration; never reset
// this allowance with the five-credit daily entitlement.
export const hostedReviewPolicy = Object.freeze({
  enabled: true,
  providerFreeOnlyVerified: true, // operator-verified prepaid account configuration
  freeAllowanceId: "jev-production-promo-20261230",
  expiresAt: Date.UTC(2027, 0, 17),
  maxFreeInputTokens: 64_000_000,
  guestEnabled: false,
  allowedModels: Object.freeze(["jev-1.16.0"]),
  maxProviderCalls: 1_000,
  maxPaidUsdMicros: 0,
  retries: 0,
});

const count = z.number().int().nonnegative().max(1_000_000_000);
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const metric = z.strictObject({
  attempt: z.number().int().min(1).max(8),
  channel: z.enum(["web", "mcp", "guest"]),
  phase: z.enum(["quality", "match"]),
  provider: z.enum(["fixture", "jev"]),
  modelDigest: digest,
  rubric: z.literal("2.0.0-draft"),
  status: z.enum(["success", "timeout", "cancelled", "invalid", "failed"]),
  elapsedMs: count,
  inputTokens: count.nullable(),
  outputTokens: count.nullable(),
  cacheTokens: count.nullable(),
  estimatedUsdMicros: count.nullable(),
  billedUsdMicros: count.nullable(),
  rateDigest: digest.nullable(),
});

// Internal operator write. Record failed calls even after a credit release.
// An unknown cost is distinct from a verified zero. No provider error bodies.
export async function recordReviewAttempt(
  db: ResumeDatabase,
  jobId: string,
  input: unknown,
) {
  const parsed = metric.safeParse(input);
  if (!parsed.success) throw Error("Invalid review metric");
  const m = parsed.data;
  if (m.estimatedUsdMicros !== null && !m.rateDigest)
    throw Error("Missing rate version");
  const result = await db
    .prepare(
      `INSERT INTO review_attempts (
    job_id,attempt,channel,phase,provider,model_digest,rubric,status,elapsed_ms,
    input_tokens,output_tokens,cache_tokens,estimated_usd_micros,billed_usd_micros,rate_digest,recorded_at
  ) SELECT id,?,?,?,?,?,?,?,?,?,?,?,?,?,?,? FROM review_jobs WHERE id=?
  ON CONFLICT(job_id,attempt) DO NOTHING`,
    )
    .bind(
      m.attempt,
      m.channel,
      m.phase,
      m.provider,
      m.modelDigest,
      m.rubric,
      m.status,
      m.elapsedMs,
      m.inputTokens,
      m.outputTokens,
      m.cacheTokens,
      m.estimatedUsdMicros,
      m.billedUsdMicros,
      m.rateDigest,
      Date.now(),
      jobId,
    )
    .run();
  return Number(result.meta.changes) === 1;
}

export async function reviewUsageByDay(db: ResumeDatabase, since: number) {
  return (
    await db
      .prepare(
        `SELECT date(recorded_at/1000,'unixepoch') AS day, channel,provider,
    COUNT(*) AS attempts, SUM(status='success') AS succeeded,
    COUNT(*)-COUNT(billed_usd_micros) AS unknown_bills,
    SUM(billed_usd_micros) AS known_billed_usd_micros,
    SUM(estimated_usd_micros) AS known_estimated_usd_micros
    FROM review_attempts WHERE recorded_at>=? GROUP BY day,channel,provider
    ORDER BY day,channel,provider`,
      )
      .bind(since)
      .all()
  ).results;
}

export interface FreeAllowance {
  id: string;
  maxCalls: number;
  maxInputTokens: number;
  expiresAt?: number;
}
// Official normal context limit; never enable the Danger-Zone long context
// header. Reserve the entire potential call, not a guessed token estimate.
export const MAX_SYSTEM_ONE_INPUT_TOKENS = 64_000;
export async function reserveFreeProviderDispatch(db: ResumeDatabase & Pick<import("./contracts.ts").WorkerDatabase, "batch">, allowance: FreeAllowance) {
  const {id,maxCalls,maxInputTokens,expiresAt} = allowance;
  if ((expiresAt !== undefined && (!Number.isFinite(expiresAt) || Date.now() >= expiresAt)) ||
      !/^[a-zA-Z0-9_-]{16,100}$/.test(id) || !Number.isSafeInteger(maxCalls) || maxCalls < 1 ||
      !Number.isSafeInteger(maxInputTokens) || maxInputTokens < MAX_SYSTEM_ONE_INPUT_TOKENS)
    throw Error("PROVIDER_BUDGET_EXHAUSTED");
  // Deliberately no daily reset: external free allowances are finite and
  // differ from the user's daily entitlement. Never extend an existing ID.
  const result = await db.batch([
    db.prepare("INSERT INTO review_provider_allowances(id,max_calls,max_tokens) VALUES(?,?,?) ON CONFLICT(id) DO NOTHING")
      .bind(id,maxCalls,maxInputTokens),
    db.prepare(`UPDATE review_provider_allowances SET reserved_calls=reserved_calls+1,reserved_tokens=reserved_tokens+?
      WHERE id=? AND max_calls=? AND max_tokens=? AND reserved_calls<max_calls AND reserved_tokens+?<=max_tokens`)
      .bind(MAX_SYSTEM_ONE_INPUT_TOKENS,id,maxCalls,maxInputTokens,MAX_SYSTEM_ONE_INPUT_TOKENS),
  ]);
  if (!Array.isArray(result) || Number(result[1]?.meta?.changes)!==1) throw Error("PROVIDER_BUDGET_EXHAUSTED");
}
