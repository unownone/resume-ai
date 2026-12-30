import { z } from "zod";
import { id } from "./resume-contract.ts";
import type { WorkerDatabase } from "./contracts.ts";
import { reviewResume, RUBRIC_VERSION, PARSER_VERSION, type ReviewInput } from "./review-engine.ts";
import { prepareReviewRevision, prepareGuestReviewSnapshot, freezeReviewLens, reviewLensSchema } from "./review-source.ts";
import { systemOneJudge, SYSTEM_ONE_PROMPT, planSystemOneReviewCalls, SYSTEM_ONE_CALL_TIMEOUT_MS } from "./review-system-one.ts";
import { createJevTransport, HOSTED_REVIEW_MODEL } from "./review-hosted-provider.ts";
import { hostedReviewPolicy, recordReviewAttempt, reserveFreeProviderDispatch, MAX_SYSTEM_ONE_INPUT_TOKENS, type FreeAllowance } from "./review-usage.ts";
import { quoteReview, reserveReview, commitReview, releaseReview, reapExpiredReservations,
  ensureAccountReviewBalance, ensureGuestReviewBalance, readReviewResult, deleteReviewResult, type ReviewIdentity } from "./review-ledger.ts";
import { readReviewPhase, setReviewPhase } from "./review-progress.ts";
import { issueGuestTrial, readGuestTrial, reapGuestPrivacy, type GuestTrial } from "./review-guest.ts";
export const reviewAccountRequest = z.strictObject({
  target: z.strictObject({ id, revision: z.number().int().positive() }),
  consent: z.literal(true),
  idempotencyKey: z.string().regex(/^[A-Za-z0-9_-]{16,100}$/),
  job: reviewLensSchema.optional(),
});
export const reviewAccountStart = reviewAccountRequest.extend({
  quoteDigest: z.string().regex(/^[a-f0-9]{64}$/),
  expiresAt: z.number().int().positive(),
});
const guestRequest = reviewAccountRequest.omit({target:true}).extend({snapshot:z.unknown()});
const guestStart = guestRequest.extend({quoteDigest:z.string().regex(/^[a-f0-9]{64}$/),expiresAt:z.number().int().positive()});
export const reviewHistoryRequest = z.strictObject({
  target: z.strictObject({id,revision:z.number().int().positive().optional()}).optional(),
  limit:z.number().int().min(1).max(50).default(20),
  before:z.strictObject({createdAt:z.number().int().positive(),jobId:z.string().regex(/^rj_[a-f0-9-]{36}$/)}).optional(),
});
export const reviewJobRef = z.strictObject({ jobId: z.string().regex(/^rj_[a-f0-9-]{36}$/) });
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
type Owner = Pick<ReviewIdentity, "principalId" | "principalKind" | "guestTrialKey">;
type Caller = string | GuestTrial;
async function ownerOf(uid: string): Promise<Owner> {
  // Account identity is derived exclusively from verified Firebase subject.
  return { principalId: await digest("account:" + uid), principalKind: "account" };
}
async function prepare(db: WorkerDatabase, caller: Caller, owner: Owner, args: z.infer<typeof reviewAccountRequest> | z.infer<typeof guestRequest>) {
  const revision = typeof caller === "string" && "target" in args ? await prepareReviewRevision(db, caller, args.target)
    : typeof caller !== "string" && "snapshot" in args ? await prepareGuestReviewSnapshot(args.snapshot)
    : (() => { throw Error("INVALID_INPUT"); })();
  const job = args.job === undefined ? undefined : await freezeReviewLens(args.job);
  // Avoid spending on obviously oversized or malformed requests.
  if (revision.blocks.length > 128 || (job && job.criteria.length > 32) ||
      new TextEncoder().encode(JSON.stringify({revision, job})).length > 35_000)
    throw Error("REVIEW_INPUT_TOO_LARGE");
  const input: ReviewInput = { revision, ...(job && { job }) };
  const canonicalKey = await digest(JSON.stringify({
    revisionId: revision.id, revisionHash: revision.hash, lensHash: job?.hash ?? null,
    rubric: RUBRIC_VERSION, parser: PARSER_VERSION, prompt: SYSTEM_ONE_PROMPT, model: HOSTED_REVIEW_MODEL,
  }));
  const identity: ReviewIdentity = { ...owner, idempotencyKey: args.idempotencyKey,
    canonicalKey, requestDigest: canonicalKey, needsMatch: Boolean(job) };
  return { input, identity };
}
async function quoteHash(identity: ReviewIdentity, cost: number, expiresAt: number) {
  return digest(JSON.stringify([identity.principalId, identity.idempotencyKey, identity.canonicalKey, cost, expiresAt]));
}
type JobRow = { id: string; status: "reserved" | "committed" | "released"; lease_token: string | null; lease_expires_at: number | null; release_reason: string | null };
async function readJob(db: WorkerDatabase, owner: Owner, jobId: string): Promise<JobRow> {
  const row = await db.prepare("SELECT id,status,lease_token,lease_expires_at,release_reason FROM review_jobs WHERE id=? AND principal_id=? AND principal_kind=?")
    .bind(jobId, owner.principalId, owner.principalKind).first<JobRow>();
  if (!row) throw Error("JOB_NOT_FOUND");
  return row;
}
async function balanceFor(db: WorkerDatabase, owner: Owner, now = Date.now()) {
  return owner.principalKind === "guest" ? ensureGuestReviewBalance(db, owner.principalId, owner.guestTrialKey!, now) : ensureAccountReviewBalance(db, owner.principalId, now);
}
const resetFor = (owner: Owner, now: number) => owner.principalKind === "guest" ? null : resetAt(now);
async function projectJob(db: WorkerDatabase, owner: Owner, jobId: string) {
  const job = await readJob(db, owner, jobId);
  const result = job.status === "committed" ? await readReviewResult(db, owner, jobId) : null;
  const progress=job.status==="reserved"?await readReviewPhase(db,owner,jobId):null;
  return {
    jobId, status: job.status,
    ...(progress??{}),
    ...(result && { result: JSON.parse(result.result_json) }),
    ...(owner.principalKind === "guest" && job.status === "committed" && !result && {resultUnavailable:true}),
    ...(job.release_reason && { releaseReason: job.release_reason }),
    balance: await balanceFor(db, owner), resetAt: resetFor(owner,Date.now()),
  };
}
// Wire the same service to an authenticated HTTP entry point. No guest or
// MCP activation until consent/rate-limit/scope gates have been verified.
type HostedEnv = { DB: WorkerDatabase; FIREBASE_PROJECT?: string; TYPESAFE_API_KEY?: string; HOSTED_REVIEW_ENABLED?: string };
export function hostedReviewAvailable(env: HostedEnv): boolean {
  // Production only, immutable finite prepaid allowance, runtime kill switch.
  return Boolean(env.FIREBASE_PROJECT === "jobos-509314" && Date.now() < hostedReviewPolicy.expiresAt &&
    hostedReviewPolicy.enabled && hostedReviewPolicy.providerFreeOnlyVerified &&
    hostedReviewPolicy.maxProviderCalls >= 1 && hostedReviewPolicy.freeAllowanceId &&
    hostedReviewPolicy.maxFreeInputTokens >= MAX_SYSTEM_ONE_INPUT_TOKENS &&
    (hostedReviewPolicy.allowedModels as readonly string[]).includes(HOSTED_REVIEW_MODEL) &&
    hostedReviewPolicy.maxPaidUsdMicros === 0 &&
    env.TYPESAFE_API_KEY && env.HOSTED_REVIEW_ENABLED === "true");
}
// Public, data-free feature capability: no DB statement, credentials, user
// state, cookie, quota, or provider invocation. The actual start path remains
// independently authoritative; this only tells the editor whether to offer it.
export function hostedReviewCapability(req:Request,env:HostedEnv,local=false):Response {
  if(req.method!=="GET")return response({error:"METHOD_NOT_ALLOWED"},405);
  if(new URL(req.url).search)return response({error:"INVALID_INPUT"},400);
  const account=hostedReviewAvailable(env)&&typeof env.DB.batch==="function";
  return response({account});
}
function configuredAllowance(): FreeAllowance {
  return {id: hostedReviewPolicy.freeAllowanceId!, maxCalls: hostedReviewPolicy.maxProviderCalls, maxInputTokens: hostedReviewPolicy.maxFreeInputTokens, expiresAt: hostedReviewPolicy.expiresAt};
}
function requestGuard(req: Request): Response | undefined {
  if (req.method !== "POST") return response({error: "METHOD_NOT_ALLOWED"},405);
  if (req.headers.get("Origin") !== new URL(req.url).origin) return response({error: "INVALID_ORIGIN"},403);
}
export function hostedReviewRoute(env: HostedEnv, channel: "web" | "mcp" = "web") {
  if (!hostedReviewAvailable(env)) return async (req: Request, uid: string) => {
    if (!uid) return response({error: "AUTH_REQUIRED"},401);
    return requestGuard(req) ?? disabled();
  };
  const handler = createReviewHandler(env.DB, createJevTransport(env.TYPESAFE_API_KEY!), configuredAllowance());
  return (req: Request, uid: string) => handler(req, uid, channel);
}
export async function hostedGuestReviewRoute(req: Request, env: HostedEnv, trustedIp: string) {
  const guard = requestGuard(req);
  if (guard) return guard;
  if (!hostedReviewAvailable(env) || !hostedReviewPolicy.guestEnabled) return disabled();
  return createGuestReviewHandler(env.DB, createJevTransport(env.TYPESAFE_API_KEY!), configuredAllowance())(req,trustedIp);
}
// Internal test seam, actual route above uses the same hard policy as account.
export function createGuestReviewHandler(db: WorkerDatabase, evaluate: ReturnType<typeof createJevTransport>, allowance?: FreeAllowance) {
  const handler = createReviewHandler(db, evaluate, allowance);
  return async (req: Request, trustedIp: string): Promise<Response> => {
    const guard = requestGuard(req);
    if (guard) return guard;
    try {
      await reapGuestPrivacy(db);
      if (new URL(req.url).pathname === "/api/reviews/guest/session") {
        z.strictObject({consent:z.literal(true)}).parse(await jsonBody(req));
        const issued = await issueGuestTrial(db, req, trustedIp);
        const result = response({expiresAt:issued.trial.expiresAt, balance:await balanceFor(db,issued.trial), trialLimit:1,resetAt:null});
        if (issued.cookie) result.headers.set("Set-Cookie",issued.cookie);
        return result;
      }
      const trial = await readGuestTrial(db,req);
      if (!trial) return response({error:"GUEST_TRIAL_REQUIRED"},401);
      const url = new URL(req.url);
      if (!/^\/api\/reviews\/guest\/(quote|start|usage|status|cancel)$/.test(url.pathname)) return response({error:"NOT_FOUND"},404);
      url.pathname = url.pathname.replace("/guest/","/");
      return handler(new Request(url, req), trial);
    } catch (error) {
      if (error instanceof Error && error.message === "GUEST_TRIAL_RATE_LIMIT") return response({error:"GUEST_TRIAL_RATE_LIMIT"},429);
      if (error instanceof z.ZodError || error instanceof SyntaxError) return response({error:"INVALID_INPUT"},400);
      return response({error:"GUEST_UNAVAILABLE"},503);
    }
  };
}
// Internal dependency injection for offline tests only; never exposed through HTTP.
// Called only after authorization and spend policy gate above.
export function createReviewHandler(db: WorkerDatabase, evaluate: ReturnType<typeof createJevTransport>, allowance?: FreeAllowance) {
  return async (req: Request, caller: Caller, channel: "web" | "mcp" = "web"): Promise<Response> => {
    if (!caller) return response({ error: "AUTH_REQUIRED" }, 401);
    if (req.method !== "POST") return response({ error: "METHOD_NOT_ALLOWED" }, 405);
    if (req.headers.get("Origin") !== new URL(req.url).origin) return response({ error: "INVALID_ORIGIN" }, 403);
    const path = new URL(req.url).pathname;
    try {
      const body = await jsonBody(req);
      const owner = typeof caller === "string" ? await ownerOf(caller) : caller;
      // Expired leases are durably released (including interrupted requests
      // and Worker restarts). Poll or quote recovers; no automatic rebilled retry.
      await reapExpiredReservations(db);
      if (path === "/api/reviews/quote" || path === "/api/reviews/start") {
        const quoteSchema = typeof caller === "string" ? reviewAccountRequest : guestRequest;
        const startSchema = typeof caller === "string" ? reviewAccountStart : guestStart;
        const args = path.endsWith("/start") ? startSchema.parse(body) : quoteSchema.parse(body);
        const { input, identity } = await prepare(db, caller, owner, args);
        const plannedCalls=planSystemOneReviewCalls(input,HOSTED_REVIEW_MODEL);
        if(allowance && (allowance.maxCalls<plannedCalls || allowance.maxInputTokens<plannedCalls*MAX_SYSTEM_ONE_INPUT_TOKENS))return disabled();
        const now = Date.now();
        const quoted = await quoteReview(db, identity, now);
        if (path.endsWith("/quote")) {
          const expiresAt = quoteExpiry(now);
          return response({ ...quoted, quoteDigest: await quoteHash(identity, quoted.cost, expiresAt), expiresAt,
            resetAt: resetFor(owner,now), provider: "jev", model: HOSTED_REVIEW_MODEL, rubric: RUBRIC_VERSION });
        }
        const submitted = startSchema.parse(body);
        const maxCost = submitted.quoteDigest === await quoteHash(identity, 0, submitted.expiresAt) ? 0 :
          submitted.quoteDigest === await quoteHash(identity, 1, submitted.expiresAt) ? 1 : null;
        if (maxCost === null || quoted.cost > maxCost || submitted.expiresAt !== quoteExpiry(now))
          return response({ error: "QUOTE_EXPIRED_OR_CHANGED" }, 409);
        const reserved = await reserveReview(db, identity, { now, leaseMs:Math.max(120_000,plannedCalls*SYSTEM_ONE_CALL_TIMEOUT_MS+60_000), maxCost });
        if (!reserved.leaseToken) return response(await projectJob(db, owner, reserved.jobId));
        const lease = { principalId: identity.principalId, jobId: reserved.jobId, leaseToken: reserved.leaseToken };
        let attempt = 0;
        let budgetExhausted = false;
        let inputTokens = 0, outputTokens = 0;
        try {
          // The exact snapshot was already authorized/selected in preflight;
          // engine now validates the frozen input. This is actual work, not a
          // fabricated progress percentage.
          await setReviewPhase(db,owner,lease.jobId,lease.leaseToken,"scanning");
          const modelDigest = await digest(HOSTED_REVIEW_MODEL);
          // Public undiscounted list-rate estimate only, independent from free
          // allowance or actual bill. Promotions/contract rates may differ.
          const rateDigest = await digest("TypeSafe Jev 1.16.0 standard USD 0.042 per million input tokens; output free; docs.typesafe.ai/models");
          const estimateMicros = (tokens: number) => Math.ceil(tokens * 0.042);
          const judge = systemOneJudge({ model: HOSTED_REVIEW_MODEL, mode: "hosted", signal: req.signal,
            evaluate: async (input, signal) => {
              // Recheck durable state before each provider call, including match.
              const row = await readJob(db, owner, lease.jobId);
              if (row.status !== "reserved" || row.lease_token !== lease.leaseToken || (row.lease_expires_at??0)<=Date.now() || signal.aborted) throw Error("LEASE_INVALID");
              const n = ++attempt;
              if (n > plannedCalls) throw Error("PROVIDER_UNAVAILABLE");
              await setReviewPhase(db,owner,lease.jobId,lease.leaseToken,n===1?"evaluating_quality":"evaluating_match");
              // Production wrappers always supply configured finite allowance.
              // Test seams may omit it only with mocked fetch, no live traffic.
              if (allowance) {
                try { await reserveFreeProviderDispatch(db,allowance); }
                catch { budgetExhausted = true; throw Error("PROVIDER_BUDGET_EXHAUSTED"); }
                const afterReserve = await readJob(db,owner,lease.jobId);
                if (afterReserve.status !== "reserved" || afterReserve.lease_token !== lease.leaseToken || (afterReserve.lease_expires_at??0)<=Date.now() || signal.aborted) throw Error("LEASE_INVALID");
              }
              if(signal.aborted)throw Error("LEASE_INVALID");
              if(allowance?.expiresAt !== undefined && Date.now() >= allowance.expiresAt){budgetExhausted=true;throw Error("PROVIDER_BUDGET_EXHAUSTED");}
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
                await recordReviewAttempt(db, lease.jobId, { attempt: n, channel: owner.principalKind === "guest" ? "guest" : channel, phase: n === 1 ? "quality" : "match",
                  provider: "jev", modelDigest, rubric: RUBRIC_VERSION, status,
                  elapsedMs: Date.now() - began, inputTokens: usage?.input_tokens ?? null,
                  outputTokens: usage?.output_tokens ?? null, cacheTokens: null,
                  estimatedUsdMicros: usage ? estimateMicros(usage.input_tokens) : null, billedUsdMicros: null,
                  rateDigest: usage ? rateDigest : null });
              }
            },
          });
          const result = await reviewResume(input, judge);
          await setReviewPhase(db,owner,lease.jobId,lease.leaseToken,"verifying");
          if (result.status !== "complete" || result.quality.score === null ||
              (input.job && result.match?.score == null) || req.signal.aborted)
            throw Error("INVALID_RESULT");
          const resultJson = JSON.stringify({ ...result, verified: true, providerMode: "hosted", promptVersion: SYSTEM_ONE_PROMPT,
            providerUsage: { inputTokens, outputTokens, requests: attempt, estimatedUsdMicros: estimateMicros(inputTokens),
              billedUsdMicros: null, rateDigest } });
          await setReviewPhase(db,owner,lease.jobId,lease.leaseToken,"committing");
          await commitReview(db, { ...lease, resultJson, resultDigest: "sha256:" + await digest(resultJson) });
        } catch (error) {
          const reason = req.signal.aborted ? "cancelled" : budgetExhausted ? "provider-budget-exhausted" : error instanceof Error && error.message === "INVALID_RESULT" ? "invalid-result" : "provider-failure";
          // Concurrent cancellation/commit may already be terminal. Projection
          // below reads the authoritative durable outcome, never a fake score.
          try { await releaseReview(db, { ...lease, reason }); } catch {}
        }
        return response(await projectJob(db, owner, reserved.jobId));
      }
      if (path === "/api/reviews/usage") {
        z.strictObject({}).parse(body);
        const now = Date.now();
        return response({ balance: await balanceFor(db,owner,now), resetAt: resetFor(owner,now), ...(owner.principalKind === "guest" ? {trialLimit:1} : {dailyLimit:5}) });
      }
      if (path === "/api/reviews/history" && owner.principalKind === "account") {
        const filter = reviewHistoryRequest.parse(body);
        const rows = await db.prepare(`SELECT r.job_id,r.created_at,
          json_extract(r.result_json,'$.revisionId') revision_id,
          json_extract(r.result_json,'$.resumeRevisionHash') revision_hash,
          json_extract(r.result_json,'$.jdLensHash') lens_hash,
          json_extract(r.result_json,'$.rubricVersion') rubric,
          json_extract(r.result_json,'$.parserVersion') parser,
          json_extract(r.result_json,'$.promptVersion') prompt,
          json_extract(r.result_json,'$.modelId') model,
          json_extract(r.result_json,'$.quality.score') quality_score,
          json_extract(r.result_json,'$.match.score') match_score
          FROM review_results r JOIN review_jobs j ON r.job_id=j.id
          WHERE j.principal_id=? AND j.principal_kind='account' AND j.status='committed'
          AND (? IS NULL OR substr(json_extract(r.result_json,'$.revisionId'),1,length(?)+1)=?||':')
          AND (? IS NULL OR json_extract(r.result_json,'$.revisionId')=?)
          AND (? IS NULL OR r.created_at<? OR (r.created_at=? AND r.job_id<?))
          ORDER BY r.created_at DESC,r.job_id DESC LIMIT ?`)
          .bind(owner.principalId,filter.target?.id??null,filter.target?.id??null,filter.target?.id??null,
            filter.target?.revision??null,filter.target?.revision ? filter.target.id+":"+filter.target.revision:null,
            filter.before?.createdAt??null,filter.before?.createdAt??null,filter.before?.createdAt??null,filter.before?.jobId??null,filter.limit+1).all<{
              job_id:string;created_at:number;revision_id:string;revision_hash:string;lens_hash:string|null;rubric:string;parser:string;prompt:string;model:string;quality_score:number;match_score:number|null
            }>();
        const page=rows.results.slice(0,filter.limit),last=page.at(-1);
        return response({items:page.map(r=>({jobId:r.job_id,createdAt:r.created_at,revisionId:r.revision_id,revisionHash:r.revision_hash,
          lensHash:r.lens_hash,rubric:r.rubric,parser:r.parser,prompt:r.prompt,model:r.model,qualityScore:r.quality_score,matchScore:r.match_score})),
          ...(rows.results.length>filter.limit&&last&&{next:{createdAt:last.created_at,jobId:last.job_id}})});
      }
      if (path === "/api/reviews/delete" && owner.principalKind === "account" && channel === "web") {
        const {jobId} = reviewJobRef.extend({confirm:z.literal(true)}).parse(body);
        if (!await deleteReviewResult(db,owner,jobId)) return response({error:"NOT_FOUND"},404);
        return response({deleted:true,jobId});
      }
      if (path === "/api/reviews/status" || path === "/api/reviews/cancel") {
        const { jobId } = reviewJobRef.parse(body);
        const row = await readJob(db, owner, jobId);
        if (path.endsWith("/cancel") && row.status === "reserved" && row.lease_token) {
          try { await releaseReview(db, { principalId: owner.principalId, jobId, leaseToken: row.lease_token, reason: "cancelled" }); } catch {}
        }
        return response(await projectJob(db, owner, jobId));
      }
      return response({ error: "NOT_FOUND" }, 404);
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      if (message === "REVIEW_INPUT_TOO_LARGE") return response({error:message},413);
      if (message === "INSUFFICIENT_CREDITS") return response({ error: message }, 429);
      if (message === "IDEMPOTENCY_CONFLICT" || message === "QUOTE_EXPIRED_OR_CHANGED") return response({ error: message }, 409);
      if (message === "JOB_NOT_FOUND" || message === "Revision unavailable") return response({ error: "NOT_FOUND" }, 404);
      if (message === "INVALID_INPUT" || message.startsWith("Invalid") || error instanceof z.ZodError || error instanceof SyntaxError)
        return response({ error: "INVALID_INPUT" }, 400);
      return response({ error: "REVIEW_UNAVAILABLE" }, 503);
    }
  };
}
