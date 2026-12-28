import type { VerifiedReview } from "./hosted-review-api.ts";
import {
  parseReviewJob,
  type ReviewTransport,
  type ReviewTarget,
} from "./hosted-review-api.ts";

export interface ReviewHistoryItem {
  jobId: string;
  createdAt: number;
  revisionId: string;
  revisionHash: string;
  lensHash: string | null;
  rubric: string;
  parser: string;
  prompt: string;
  model: string;
  qualityScore: number;
  matchScore: number | null;
}
const object = (x: unknown): Record<string, unknown> | null =>
  x !== null && typeof x === "object" && !Array.isArray(x)
    ? (x as Record<string, unknown>)
    : null;
const text = (x: unknown): x is string => typeof x === "string" && x.length > 0;
const digest = (x: unknown): x is string =>
  typeof x === "string" && /^[a-f0-9]{64}$/u.test(x);
const integer = (x: unknown): x is number =>
  Number.isSafeInteger(x) && Number(x) >= 0;
const jobRef = (v: unknown) => text(v) && /^rj_[a-f0-9-]{36}$/u.test(v);
const bad = () => new Error("The review history response was invalid.");
export function parseReviewHistory(
  value: unknown,
  target: ReviewTarget,
): { items: ReviewHistoryItem[]; next?: { createdAt: number; jobId: string } } {
  const root = object(value);
  if (!root || !Array.isArray(root.items) || root.items.length > 50)
    throw bad();
  const seen = new Set<string>();
  const items = root.items.map((raw) => {
    const x = object(raw);
    if (
      !x ||
      !text(x.jobId) ||
      !jobRef(x.jobId) ||
      seen.has(x.jobId) ||
      !integer(x.createdAt) ||
      !text(x.revisionId) ||
      !x.revisionId.startsWith(target.id + ":") ||
      !digest(x.revisionHash) ||
      (x.lensHash !== null && !digest(x.lensHash)) ||
      !text(x.rubric) ||
      !text(x.parser) ||
      !text(x.prompt) ||
      !text(x.model) ||
      typeof x.qualityScore !== "number" ||
      !Number.isFinite(x.qualityScore) ||
      x.qualityScore < 0 ||
      x.qualityScore > 100 ||
      !(
        x.matchScore === null ||
        (typeof x.matchScore === "number" &&
          Number.isFinite(x.matchScore) &&
          x.matchScore >= 0 &&
          x.matchScore <= 100)
      )
    )
      throw bad();
    const revision = Number(x.revisionId.slice(target.id.length + 1));
    if (
      x.revisionId !== target.id + ":" + revision ||
      !Number.isSafeInteger(revision) ||
      revision < 1
    )
      throw bad();
    seen.add(x.jobId);
    return x as unknown as ReviewHistoryItem;
  });
  const next = root.next === undefined ? undefined : object(root.next);
  if (
    root.next !== undefined &&
    (!next || !integer(next.createdAt) || !jobRef(next.jobId))
  )
    throw bad();
  return {
    items,
    ...(next
      ? { next: next as unknown as { createdAt: number; jobId: string } }
      : {}),
  };
}
export async function fetchReviewHistory(
  transport: ReviewTransport,
  target: ReviewTarget,
  before?: { createdAt: number; jobId: string },
) {
  return parseReviewHistory(
    await transport("history", {
      target: { id: target.id },
      limit: 20,
      ...(before && { before }),
    }),
    target,
  );
}
export async function fetchReviewHistoryResult(
  transport: ReviewTransport,
  item: ReviewHistoryItem,
  target: ReviewTarget,
): Promise<VerifiedReview> {
  const revision = Number(item.revisionId.slice(target.id.length + 1));
  const job = parseReviewJob(
    await transport("status", { jobId: item.jobId }),
    { id: target.id, revision },
    item.lensHash !== null,
  );
  if (job.jobId !== item.jobId || job.status !== "committed" || !job.result)
    throw new Error("This review result is no longer available.");
  const r = job.result;
  if (
    r.rubricVersion !== item.rubric ||
    r.parserVersion !== item.parser ||
    r.promptVersion !== item.prompt ||
    r.modelId !== item.model ||
    r.resumeRevisionHash !== item.revisionHash ||
    (r.quality.score ?? null) !== (item.qualityScore ?? null) ||
    (r.match?.score ?? null) !== (item.matchScore ?? null) ||
    (r.jdLensHash ?? null) !== item.lensHash
  )
    throw bad();
  return r;
}
export async function deleteReviewHistory(
  transport: ReviewTransport,
  jobId: string,
) {
  if (!/^rj_[a-f0-9-]{36}$/u.test(jobId)) throw bad();
  const result = object(await transport("delete", { jobId, confirm: true }));
  if (!result || result.deleted !== true || result.jobId !== jobId) throw bad();
  return true;
}
