import { sourceBlocks, verifyReviewBinding } from "./review-binding.ts";
import { z } from "zod";
import {
  childrenSchema,
  projectVisibleNodes,
} from "../server/resume-contract.ts";
import type { ResumeNode } from "../packages/domain/types.ts";
import {
  reviewLensHash,
  type ReviewLens,
  type VerifiedReview,
} from "./hosted-review-api.ts";

const count = z.number().int().nonnegative(),
  bit = count.max(1);
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const jobId = z.string().regex(/^rj_[a-f0-9-]{36}$/);
const status = z.enum(["reserved", "committed", "released"]);
const balance = z
  .object({ available: bit, reserved: bit, committed: bit })
  .refine((b) => b.available + b.reserved + b.committed === 1);
export const guestUsage = z.object({
  balance,
  trialLimit: z.literal(1),
  resetAt: z.null(),
});
export const guestQuote = z
  .object({
    cost: bit,
    available: bit,
    resetAt: z.null(),
    provider: z.literal("jev"),
    model: z.literal("jev-1.16.0"),
    rubric: z.literal("2.0.0-draft"),
    status: z.enum(["new", "replay", "coalesced"]),
    jobId: jobId.optional(),
    jobStatus: status.optional(),
    quoteDigest: digest,
    expiresAt: count.positive(),
  })
  .refine((q) =>
    q.status === "new"
      ? q.cost === 1 && !q.jobId && !q.jobStatus
      : q.cost === 0 && !!q.jobId && !!q.jobStatus,
  );
const span = z
  .object({
    blockId: z.string().min(1),
    start: count,
    end: count,
    quote: z.string().min(1),
  })
  .refine((s) => s.end > s.start);
const score = z.number().min(0).max(100);
const summary = z.object({
  score,
  dimensions: z
    .array(
      z.object({
        id: z.string().min(1),
        weight: count,
        state: z.enum([
          "complete",
          "not_applicable",
          "not_evidenced",
          "demonstrated_below_minimum",
          "ambiguous",
          "contradictory",
        ]),
        score: score.optional(),
        evidence: z.array(span),
      }),
    )
    .length(4),
  ambiguityInterval: z
    .object({ low: score, high: score })
    .refine((i) => i.low <= i.high)
    .nullish(),
});
const verified = z.object({
  verified: z.literal(true),
  providerMode: z.literal("hosted"),
  status: z.literal("complete"),
  providerId: z.literal("jev"),
  modelId: z.literal("jev-1.16.0"),
  promptVersion: z.string().min(1),
  rubricVersion: z.literal("2.0.0-draft"),
  revisionId: z.string(),
  resumeRevisionHash: digest,
  jdLensHash: digest.optional(),
  quality: summary,
  match: summary.nullable(),
  criticalRequirementStatus: z.enum([
    "clear",
    "gap",
    "unresolved",
    "not_evaluable",
    "none_declared",
  ]),
  artifactIntegrity: z.object({
    status: z.literal("unverified"),
    tested: z.literal("editor_revision_only"),
  }),
  providerUsage: z.object({
    inputTokens: count,
    outputTokens: count,
    requests: count,
    estimatedUsdMicros: count,
    billedUsdMicros: z.null(),
    rateDigest: digest,
  }),
});
const envelope = z.object({
  jobId,
  status,
  balance,
  resetAt: z.null(),
  resultUnavailable: z.literal(true).optional(),
  result: z.unknown().optional(),
});

// Normalize nested key order before hashing just as the Worker does. Only
// visibility-relevant style color is needed by the editor-only scanner.
const tree = childrenSchema(z.object({ color: z.string().optional() }));
export function guestRequest(children: ResumeNode[], job?: ReviewLens) {
  const snapshot = {
    children: projectVisibleNodes(tree.parse(projectVisibleNodes(children))),
  };
  return {
    snapshot,
    consent: true as const,
    idempotencyKey: crypto.randomUUID(),
    ...(job && { job }),
  };
}
export type GuestRequest = ReturnType<typeof guestRequest>;
export type GuestQuote = z.infer<typeof guestQuote>;
export async function parseGuestJob(
  raw: unknown,
  request: GuestRequest,
  expectedId?: string,
) {
  const { result, ...job } = envelope.parse(raw);
  if (expectedId && expectedId !== job.jobId) throw Error("Unexpected review");
  if (job.status !== "committed" || job.resultUnavailable) {
    if (
      result !== undefined ||
      (job.resultUnavailable && job.status !== "committed")
    )
      throw Error("Unexpected result");
    return { ...job, result: undefined };
  }
  const r = verified.parse(result);
  const bytes = new TextEncoder().encode(
    JSON.stringify({ id: "guest", revision: 1, ...request.snapshot }),
  );
  const hash = Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
    (n) => n.toString(16).padStart(2, "0"),
  ).join("");
  if (
    r.revisionId !== "guest:" + hash ||
    !verifyReviewBinding({
      currentRevisionHash: hash,
      reviewedRevisionHash: r.resumeRevisionHash,
      blocks: sourceBlocks(request.snapshot.children),
      evidence: [...r.quality.dimensions, ...(r.match?.dimensions ?? [])].flatMap(d => d.evidence),
    }) ||
    !!r.match !== !!request.job ||
    r.jdLensHash !==
      (request.job ? await reviewLensHash(request.job) : undefined)
  )
    throw Error("Snapshot mismatch");
  return { ...job, result: result as VerifiedReview };
}
export type GuestJob = Awaited<ReturnType<typeof parseGuestJob>>;
export async function guestPost(
  path: "session" | "usage" | "quote" | "start" | "status" | "cancel",
  payload: object,
) {
  const response = await fetch("/api/reviews/guest/" + path, {
    method: "POST",
    credentials: "same-origin",
    mode: "same-origin",
    cache: "no-store",
    redirect: "error",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data: unknown = await response.json();
  if (!response.ok) {
    const code = z.object({ error: z.string() }).safeParse(data);
    throw Object.assign(Error(code.success ? code.data.error : "GUEST_UNAVAILABLE"), {status:response.status});
  }
  return data;
}
