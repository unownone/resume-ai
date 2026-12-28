import { z } from "zod";
import { id } from "./resume-contract.ts";
import type { WorkerDatabase } from "./contracts.ts";
import { reviewResume, RUBRIC_VERSION, PARSER_VERSION, type ReviewInput } from "./review-engine.ts";
import { prepareReviewRevision, freezeReviewLens } from "./review-source.ts";
import { systemOneJudge, SYSTEM_ONE_PROMPT } from "./review-system-one.ts";
import { createJevTransport, HOSTED_REVIEW_MODEL } from "./review-hosted-provider.ts";
import { hostedReviewPolicy, recordReviewAttempt } from "./review-usage.ts";
import { quoteReview, reserveReview, commitReview, releaseReview, reapExpiredReservations,
  ensureAccountReviewBalance, readReviewResult, type ReviewIdentity } from "./review-ledger.ts";
const request = z.strictObject({
  target: z.strictObject({ id, revision: z.number().int().positive() }),
  consent: z.literal(true),
  idempotencyKey: z.string().regex(/^[A-Za-z0-9_-]{16,100}$/),
  job: z.unknown().optional(),
});
const start = request.extend({
  quoteDigest: z.string().regex(/^[a-f0-9]{64}$/),
  expiresAt: z.number().int().positive(),
});
const jobRef = z.strictObject({ jobId: z.string().regex(/^rj_[a-f0-9-]{36}$/) });
const response = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
const disabled = () => response({ enabled: false, error: "HOSTED_REVIEW_DISABLED" }, 503);
async function digest(text: string) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, "0")).join("");
}
const resetAt = (now: number) => Math.floor(now / 86400000) * 86400000 + 86400000;
const quotePeriod = 300_000;
const quoteExpiry = (now: number) => Math.floor(now / quotePeriod) * quotePeriod + quotePeriod;
async function jsonBody(req: Request) {
  const reader = req.body?.getReader();
  if (!reader) throw Error("INVALID_INPUT");
  let length = 0, text = "";
  const decoder = new TextDecoder("utf8", { fatal: true });
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      length += chunk.value.length;
      if (length > 80_000) throw Error("INVALID_INPUT");
      text += decoder.decode(chunk.value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
}
type Owner = Pick<ReviewIdentity, "principalId" | "principalKind">;
async function ownerOf(uid: string): Promise<Owner> {
  // Account identity is derived exclusively from verified Firebase subject.
  return { principalId: await digest("account:" + uid), principalKind: "account" };
}
async function prepare(db: WorkerDatabase, uid: string, args: z.infer<typeof request>) {
  const revision = await prepareReviewRevision(db, uid, args.target);
  const job = args.job === undefined ? undefined : await freezeReviewLens(args.job);
  // Avoid spending on obviously oversized or malformed requests.
  if (revision.blocks.length > 128 || (job && job.criteria.length > 32) ||
      new TextEncoder().encode(JSON.stringify({revision, job})).length > 35_000)
    throw Error("INVALID_INPUT");
  const input: ReviewInput = { revision, ...(job && { job }) };
  const canonicalKey = await digest(JSON.stringify({
    revisionId: revision.id, revisionHash: revision.hash, lensHash: job?.hash ?? null,
    rubric: RUBRIC_VERSION, parser: PARSER_VERSION, prompt: SYSTEM_ONE_PROMPT, model: HOSTED_REVIEW_MODEL,
  }));
  const identity: ReviewIdentity = { ...await ownerOf(uid), idempotencyKey: args.idempotencyKey,
    canonicalKey, requestDigest: canonicalKey, needsMatch: Boolean(job) };
  return { input, identity };
}
async function quoteHash(identity: ReviewIdentity, cost: number, expiresAt: number) {
  return digest(JSON.stringify([identity.principalId, identity.idempotencyKey, identity.canonicalKey, cost, expiresAt]));
}
type JobRow = { id: string; status: "reserved" | "committed" | "released"; lease_token: string | null; release_reason: string | null };
async function readJob(db: WorkerDatabase, owner: Owner, jobId: string): Promise<JobRow> {
  const row = await db.prepare("SELECT id,status,lease_token,release_reason FROM review_jobs WHERE id=? AND principal_id=? AND principal_kind=?")
    .bind(jobId, owner.principalId, owner.principalKind).first<JobRow>();
  if (!row) throw Error("JOB_NOT_FOUND");
  return row;
}
async function projectJob(db: WorkerDatabase, owner: Owner, jobId: string) {
  const job = await readJob(db, owner, jobId);
  const result = job.status === "committed" ? await readReviewResult(db, owner, jobId) : null;
  return {
    jobId, status: job.status,
    ...(result && { result: JSON.parse(result.result_json) }),
    ...(job.release_reason && { releaseReason: job.release_reason }),
    balance: await ensureAccountReviewBalance(db, owner.principalId), resetAt: resetAt(Date.now()),
  };
}
// Wire the same service to an authenticated HTTP entry point. No guest or
// MCP activation until consent/rate-limit/scope gates have been verified.
export function hostedReviewRoute(env: { DB: WorkerDatabase; TYPESAFE_API_KEY?: string; HOSTED_REVIEW_ENABLED?: string }) {
  // Hard free-only cap; setting the key or flag alone cannot enable spending.
  if (!hostedReviewPolicy.enabled || !hostedReviewPolicy.providerFreeOnlyVerified || hostedReviewPolicy.maxProviderCalls < 2 ||
      !(hostedReviewPolicy.allowedModels as readonly string[]).includes(HOSTED_REVIEW_MODEL) ||
      hostedReviewPolicy.maxPaidUsdMicros !== 0 ||
      !env.TYPESAFE_API_KEY || env.HOSTED_REVIEW_ENABLED !== "true") return async (req: Request, uid: string) => {
    if (!uid) return response({error: "AUTH_REQUIRED"}, 401);
    if (req.method !== "POST") return response({error: "METHOD_NOT_ALLOWED"}, 405);
    if (req.headers.get("Origin") !== new URL(req.url).origin) return response({error: "INVALID_ORIGIN"}, 403);
    return disabled();
  };
  return createReviewHandler(env.DB, createJevTransport(env.TYPESAFE_API_KEY));
}
// Internal dependency injection for offline tests only; never exposed through HTTP.
// Called only after authorization and spend policy gate above.
export function createReviewHandler(db: WorkerDatabase, evaluate: ReturnType<typeof createJevTransport>) {
  return async (req: Request, uid: string): Promise<Response> => {
    if (!uid) return response({ error: "AUTH_REQUIRED" }, 401);
    if (req.method !== "POST") return response({ error: "METHOD_NOT_ALLOWED" }, 405);
    if (req.headers.get("Origin") !== new URL(req.url).origin) return response({ error: "INVALID_ORIGIN" }, 403);
    const path = new URL(req.url).pathname;
    try {
      const body = await jsonBody(req);
      const owner = await ownerOf(uid);
      // Expired leases are durably released (including interrupted requests
      // and Worker restarts). Poll or quote recovers; no automatic rebilled retry.
      await reapExpiredReservations(db);
      if (path === "/api/reviews/quote" || path === "/api/reviews/start") {
        const args = path.endsWith("/start") ? start.parse(body) : request.parse(body);
        const { input, identity } = await prepare(db, uid, args);
        const now = Date.now();
        const quoted = await quoteReview(db, identity, now);
        if (path.endsWith("/quote")) {
          const expiresAt = quoteExpiry(now);
          return response({ ...quoted, quoteDigest: await quoteHash(identity, quoted.cost, expiresAt), expiresAt,
            resetAt: resetAt(now), provider: "jev", model: HOSTED_REVIEW_MODEL, rubric: RUBRIC_VERSION });
        }
        const submitted = start.parse(body);
        const maxCost = submitted.quoteDigest === await quoteHash(identity, 0, submitted.expiresAt) ? 0 :
          submitted.quoteDigest === await quoteHash(identity, 1, submitted.expiresAt) ? 1 : null;
        if (maxCost === null || quoted.cost > maxCost || submitted.expiresAt !== quoteExpiry(now))
          return response({ error: "QUOTE_EXPIRED_OR_CHANGED" }, 409);
        const reserved = await reserveReview(db, identity, { now, leaseMs: 120_000, maxCost });
        if (!reserved.leaseToken) return response(await projectJob(db, owner, reserved.jobId));
        const lease = { principalId: identity.principalId, jobId: reserved.jobId, leaseToken: reserved.leaseToken };
        let attempt = 0;
        let inputTokens = 0, outputTokens = 0;
        try {
          const modelDigest = await digest(HOSTED_REVIEW_MODEL);
          // Public undiscounted list-rate estimate only, independent from free
          // allowance or actual bill. Promotions/contract rates may differ.
          const rateDigest = await digest("TypeSafe Jev 1.16.0 standard USD 0.042 per million input tokens; output free; docs.typesafe.ai/models");
          const estimateMicros = (tokens: number) => Math.ceil(tokens * 0.042);
          const judge = systemOneJudge({ model: HOSTED_REVIEW_MODEL, mode: "hosted", signal: req.signal,
            evaluate: async (input, signal) => {
              // Recheck durable state before each provider call, including match.
              const row = await readJob(db, owner, lease.jobId);
              if (row.status !== "reserved" || row.lease_token !== lease.leaseToken) throw Error("LEASE_INVALID");
              const n = ++attempt;
              if (n > 2) throw Error("PROVIDER_UNAVAILABLE");
              const began = Date.now();
              let usage: Awaited<ReturnType<typeof evaluate>>["usage"] | undefined;
              let status: "success" | "failed" | "cancelled" = "failed";
              try {
                const raw = await evaluate(input, signal);
                usage = raw.usage;
                inputTokens += usage.input_tokens;
                outputTokens += usage.output_tokens;
                status = "success";
                return raw;
              } catch {
                if (signal.aborted) status = "cancelled";
                throw Error("PROVIDER_UNAVAILABLE");
              } finally {
                await recordReviewAttempt(db, lease.jobId, { attempt: n, channel: "web", phase: n === 1 ? "quality" : "match",
                  provider: "jev", modelDigest, rubric: RUBRIC_VERSION, status,
                  elapsedMs: Date.now() - began, inputTokens: usage?.input_tokens ?? null,
                  outputTokens: usage?.output_tokens ?? null, cacheTokens: null,
                  estimatedUsdMicros: usage ? estimateMicros(usage.input_tokens) : null, billedUsdMicros: null,
                  rateDigest: usage ? rateDigest : null });
              }
            },
          });
          const result = await reviewResume(input, judge);
          if (result.status !== "complete" || result.quality.score === null ||
              (input.job && result.match?.score == null) || req.signal.aborted)
            throw Error("INVALID_RESULT");
          const resultJson = JSON.stringify({ ...result, verified: true, providerMode: "hosted", promptVersion: SYSTEM_ONE_PROMPT,
            providerUsage: { inputTokens, outputTokens, requests: attempt, estimatedUsdMicros: estimateMicros(inputTokens),
              billedUsdMicros: null, rateDigest } });
          await commitReview(db, { ...lease, resultJson, resultDigest: "sha256:" + await digest(resultJson) });
        } catch (error) {
          const reason = req.signal.aborted ? "cancelled" : error instanceof Error && error.message === "INVALID_RESULT" ? "invalid-result" : "provider-failure";
          // Concurrent cancellation/commit may already be terminal. Projection
          // below reads the authoritative durable outcome, never a fake score.
          try { await releaseReview(db, { ...lease, reason }); } catch {}
        }
        return response(await projectJob(db, owner, reserved.jobId));
      }
      if (path === "/api/reviews/usage") {
        z.strictObject({}).parse(body);
        const now = Date.now();
        return response({ balance: await ensureAccountReviewBalance(db, owner.principalId, now), resetAt: resetAt(now), dailyLimit: 5 });
      }
      if (path === "/api/reviews/status" || path === "/api/reviews/cancel") {
        const { jobId } = jobRef.parse(body);
        const row = await readJob(db, owner, jobId);
        if (path.endsWith("/cancel") && row.status === "reserved" && row.lease_token) {
          try { await releaseReview(db, { principalId: owner.principalId, jobId, leaseToken: row.lease_token, reason: "cancelled" }); } catch {}
        }
        return response(await projectJob(db, owner, jobId));
      }
      return response({ error: "NOT_FOUND" }, 404);
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      if (message === "INSUFFICIENT_CREDITS") return response({ error: message }, 429);
      if (message === "IDEMPOTENCY_CONFLICT" || message === "QUOTE_EXPIRED_OR_CHANGED") return response({ error: message }, 409);
      if (message === "JOB_NOT_FOUND" || message === "Revision unavailable") return response({ error: "NOT_FOUND" }, 404);
      if (message === "INVALID_INPUT" || message.startsWith("Invalid") || error instanceof z.ZodError || error instanceof SyntaxError)
        return response({ error: "INVALID_INPUT" }, 400);
      return response({ error: "REVIEW_UNAVAILABLE" }, 503);
    }
  };
}
