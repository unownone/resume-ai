import { z } from "zod";
import type { ResumeDatabase } from "./contracts.ts";

// Provider spend and user entitlements are independent. No live model/rate
// has passed the non-billable gate. A key or a user credit cannot enable it.
export const hostedReviewPolicy = Object.freeze({
  enabled: false,
  providerFreeOnlyVerified: false,
  guestEnabled: false,
  allowedModels: Object.freeze([]),
  maxProviderCalls: 0,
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
