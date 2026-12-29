import { z } from "zod";
import {
  evidenceKey,
  type EvidenceLocation,
} from "../packages/review/evidence-identity.ts";
import type { ResumeDatabase } from "./contracts.ts";
import { id } from "./resume-contract.ts";
import { prepareReviewRevision } from "./review-source.ts";
import { readReviewResult } from "./review-ledger.ts";
import { validateLocalReviewImport } from "./review-local-contract.ts";
import type { EvidenceSpan, ReviewResult } from "./review-engine.ts";
const source = z.enum(["hosted", "local"]);
export const ref = z
  .strictObject({ source, id: z.string().regex(/^(rj_|lr_)[a-f0-9-]{36}$/u) })
  .refine((r) => r.id.startsWith(r.source === "hosted" ? "rj_" : "lr_"));
export const target = z.strictObject({
  id,
  revision: z.number().int().positive(),
});
export const location = z
  .strictObject({
    blockId: z.string().min(1).max(120),
    start: z.number().int().nonnegative(),
    end: z.number().int().positive(),
  })
  .refine((s) => s.end > s.start);
const evidence = z
  .object({
    blockId: z.string().min(1).max(120),
    start: z.number().int().nonnegative(),
    end: z.number().int().positive(),
    quote: z.string().min(1).max(10000),
  })
  .refine((s) => s.end > s.start && s.quote.length === s.end - s.start);
const summary = z.object({
  dimensions: z
    .array(z.object({ evidence: z.array(evidence).max(256) }))
    .length(4),
});
const storedEnvelope = z.object({
  revisionId: z.string(),
  resumeRevisionHash: z.string().regex(/^[a-f0-9]{64}$/),
  status: z.literal("complete"),
  quality: summary,
  match: summary.nullable(),
});
export async function digest(s: string) {
  return Array.from(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)),
    ),
    (n) => n.toString(16).padStart(2, "0"),
  ).join("");
}
export type Ref = z.infer<typeof ref>;
type Target = z.infer<typeof target>;
type RecordRow = { result_json: string; result_digest: string };
const headSql = `SELECT json_extract(d.value,'$.revision') revision, coalesce(json_extract(d.value,'$.lockMode'),'unlocked') lock_mode
  FROM workspaces w JOIN json_each(w.data,'$.drafts') d WHERE w.uid=? AND json_extract(d.value,'$.id')=?`;
export const writableSql = `EXISTS (SELECT 1 FROM workspaces w JOIN json_each(w.data,'$.drafts') d WHERE w.uid=? AND json_extract(d.value,'$.id')=? AND json_extract(d.value,'$.revision')=? AND coalesce(json_extract(d.value,'$.lockMode'),'unlocked')='unlocked')`;
export async function assertWritable(
  db: ResumeDatabase,
  uid: string,
  t: Target,
) {
  const row = await db
    .prepare(headSql)
    .bind(uid, t.id)
    .first<{ revision: number; lock_mode: string }>();
  if (!row) throw Error("NOT_FOUND");
  if (row.lock_mode !== "unlocked") throw Error("RESUME_LOCKED");
  if (row.revision !== t.revision) throw Error("STALE_REVISION");
}
export async function loadReview(
  db: ResumeDatabase,
  uid: string,
  review: Ref,
  t: Target,
) {
  const principal = await digest("account:" + uid);
  const row =
    review.source === "hosted"
      ? await readReviewResult(
          db,
          { principalId: principal, principalKind: "account" },
          review.id,
        )
      : await db
          .prepare(
            "SELECT result_json,result_digest FROM local_review_results WHERE uid=? AND draft_id=? AND revision=? AND id=?",
          )
          .bind(uid, t.id, t.revision, review.id)
          .first<RecordRow>();
  if (!row) throw Error("NOT_FOUND");
  const hash = await digest(row.result_json);
  if (
    row.result_digest !== (review.source === "hosted" ? "sha256:" + hash : hash)
  )
    throw Error("INVALID_RESULT");
  const raw = JSON.parse(row.result_json);
  const wrapped = storedEnvelope.parse(raw);
  const current = await prepareReviewRevision(db, uid, t);
  if (
    wrapped.revisionId !== current.id ||
    wrapped.resumeRevisionHash !== current.hash
  )
    throw Error("NOT_FOUND");
  if (
    review.source === "hosted" &&
    (raw.verified !== true || raw.providerMode !== "hosted")
  )
    throw Error("INVALID_RESULT");
  if (review.source === "local")
    validateLocalReviewImport(raw, {
      revisionId: current.id,
      revisionHash: current.hash,
      jdLensHash: raw.jdLensHash,
    });
  const blocks = new Map(current.blocks.map((b) => [b.id, b.text]));
  const spans = new Map<string, EvidenceSpan>();
  for (const d of [
    ...wrapped.quality.dimensions,
    ...(wrapped.match?.dimensions ?? []),
  ])
    for (const span of d.evidence) {
      const text = blocks.get(span.blockId);
      if (
        text === undefined ||
        span.end > text.length ||
        text.slice(span.start, span.end) !== span.quote
      )
        throw Error("INVALID_RESULT");
      spans.set(evidenceKey(span), span);
    }
  return { principal, row, spans, result: raw as ReviewResult };
}
export const spanDigest = async (
  resultDigest: string,
  span: EvidenceLocation,
) => digest(JSON.stringify([resultDigest, evidenceKey(span)]));
