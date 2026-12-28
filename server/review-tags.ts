import { z } from "zod";
import type { ResumeDatabase } from "./contracts.ts";
import {
  assertWritable,
  digest,
  loadReview,
  spanDigest,
} from "./review-feedback.ts";
import { evidenceKey } from "../packages/review/evidence-identity.ts";
import { skillProposals } from "../packages/review/skill-proposals.ts";
import { id } from "./resume-contract.ts";

const opaque = z.string().uuid();
const ref = z
  .strictObject({
    source: z.enum(["hosted", "local"]),
    id: z.string().regex(/^(rj_|lr_)[a-f0-9-]{36}$/u),
  })
  .refine((r) => r.id.startsWith(r.source === "hosted" ? "rj_" : "lr_"));
const target = z.strictObject({ id, revision: z.number().int().positive() });
const span = z
  .strictObject({
    blockId: z.string().min(1).max(120),
    start: z.number().int().nonnegative(),
    end: z.number().int().positive(),
  })
  .refine((x) => x.end > x.start);
const skillId = z.string().regex(/^skill-v1-[a-z0-9-]+$/u);
const base = z.strictObject({
  target,
  review: ref.optional(),
  action: z.literal("list"),
});
const decisionInput = z.strictObject({
  target,
  review: ref,
  action: z.enum(["approve", "dismiss", "reset"]),
  requestId: opaque,
  expectedEventId: opaque.nullable(),
  proposalId: skillId,
  span,
});
const targetsInput = z.strictObject({
  target,
  review: ref.optional(),
  action: z.literal("targets"),
  requestId: opaque,
  expectedEventId: opaque.nullable(),
  targets: z
    .array(
      z
        .string()
        .min(1)
        .max(40)
        .regex(/^[^,\p{Cc}]+$/u),
    )
    .max(6),
});
type Decision = {
  event_id: string;
  proposal_id: string;
  span_key: string;
  action: "approve" | "dismiss" | "reset";
  request_id: string;
  request_hash: string;
  previous_event_id: string | null;
};
type TargetEvent = {
  event_id: string;
  targets_json: string;
  request_id: string;
  request_hash: string;
  previous_event_id: string | null;
};
const reply = (body: unknown, status = 200) =>
  Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
const fail = (code: string, status: number) => reply({ error: code }, status);
const writable = `EXISTS (SELECT 1 FROM workspaces w JOIN json_each(w.data,'$.drafts') d WHERE w.uid=? AND json_extract(d.value,'$.id')=? AND json_extract(d.value,'$.revision')=? AND coalesce(json_extract(d.value,'$.lockMode'),'unlocked')='unlocked')`;
const state = (e: Decision) => ({
  proposalId: e.proposal_id,
  state:
    e.action === "approve"
      ? ("approved" as const)
      : e.action === "dismiss"
        ? ("dismissed" as const)
        : ("proposed" as const),
  eventId: e.event_id,
});
async function ready(db: ResumeDatabase) {
  try {
    const x = await db
      .prepare(
        `SELECT count(*) n FROM sqlite_master WHERE (type='table' AND name IN ('review_tag_decisions','review_tag_target_events')) OR (type='index' AND name IN ('review_tag_decision_latest','review_tag_targets_latest')) OR (type='trigger' AND name IN ('clear_superseded_review_targets','delete_hosted_review_tags','delete_local_review_tags','delete_revision_review_tags','delete_review_tags_with_draft','delete_workspace_review_tags'))`,
      )
      .first<{ n: number }>();
    if (x?.n !== 10) return false;
    await db
      .prepare(
        "SELECT event_order,event_id,uid,draft_id,review_source,review_id,result_digest,revision,proposal_id,span_key,action,request_id,request_hash,previous_event_id,created_at FROM review_tag_decisions LIMIT 0",
      )
      .all();
    await db
      .prepare(
        "SELECT event_order,event_id,uid,draft_id,targets_json,request_id,request_hash,previous_event_id,created_at FROM review_tag_target_events LIMIT 0",
      )
      .all();
    return true;
  } catch {
    return false;
  }
}
async function targetState(db: ResumeDatabase, uid: string, draft: string) {
  const row = await db
    .prepare(
      "SELECT event_id,targets_json FROM review_tag_target_events WHERE uid=? AND draft_id=? ORDER BY event_order DESC LIMIT 1",
    )
    .bind(uid, draft)
    .first<{ event_id: string; targets_json: string }>();
  return {
    targets: row ? (JSON.parse(row.targets_json) as string[]) : [],
    targetEventId: row?.event_id ?? null,
  };
}
async function currentHead(
  db: ResumeDatabase,
  uid: string,
  t: z.infer<typeof target>,
) {
  const row = await db
    .prepare(
      "SELECT json_extract(d.value,'$.revision') revision FROM workspaces w JOIN json_each(w.data,'$.drafts') d WHERE w.uid=? AND json_extract(d.value,'$.id')=?",
    )
    .bind(uid, t.id)
    .first<{ revision: number }>();
  if (!row) throw Error("NOT_FOUND");
  if (row.revision !== t.revision) throw Error("STALE_REVISION");
}

export async function reviewTagsRoute(
  db: ResumeDatabase,
  uid: string,
  body: unknown,
) {
  try {
    const action = z
      .enum(["list", "approve", "dismiss", "reset", "targets"])
      .parse((body as { action?: unknown })?.action);
    if (action === "approve" || action === "dismiss" || action === "reset")
      return await writeDecision(db, uid, body);
    if (action === "targets") return await writeTargets(db, uid, body);
    const input = base.parse(body);
    if (!(await ready(db))) return reply({ available: false });
    return await snapshot(db, uid, input);
  } catch (e) {
    return mapError(e);
  }
}
async function snapshot(
  db: ResumeDatabase,
  uid: string,
  input: Pick<z.infer<typeof base>, "target" | "review">,
  replayed?: boolean,
) {
  await currentHead(db, uid, input.target);
  const saved = await targetState(db, uid, input.target.id);
  if (!input.review)
    return reply({ available: true, replayed, decisions: [], ...saved });
  const loaded = await loadReview(db, uid, input.review, input.target),
    proposals = skillProposals(loaded.result),
    ids = new Set<string>();
  for (const p of proposals) {
    if (
      !skillId.safeParse(p.id).success ||
      ids.has(p.id) ||
      !loaded.spans.has(evidenceKey(p.span))
    )
      throw Error("INVALID_RESULT");
    ids.add(p.id);
  }
  const rows = await db
    .prepare(
      `SELECT event_id,proposal_id,span_key,action,request_id,request_hash,previous_event_id FROM review_tag_decisions WHERE uid=? AND draft_id=? AND review_source=? AND review_id=? AND result_digest=? AND event_order IN (SELECT max(event_order) FROM review_tag_decisions WHERE uid=? AND draft_id=? AND review_source=? AND review_id=? AND result_digest=? GROUP BY proposal_id)`,
    )
    .bind(
      uid,
      input.target.id,
      input.review.source,
      input.review.id,
      loaded.row.result_digest,
      uid,
      input.target.id,
      input.review.source,
      input.review.id,
      loaded.row.result_digest,
    )
    .all<Decision>();
  const byId = new Map(rows.results.map((r) => [r.proposal_id, r])),
    decisions = [] as ReturnType<typeof state>[];
  for (const p of proposals) {
    const row = byId.get(p.id);
    if (
      row &&
      row.span_key === (await spanDigest(loaded.row.result_digest, p.span))
    )
      decisions.push(state(row));
  }
  return reply({ available: true, replayed, decisions, ...saved });
}
function mapError(e: unknown) {
  const code = e instanceof Error ? e.message : "";
  if (code === "NOT_FOUND" || code === "Revision unavailable")
    return fail("NOT_FOUND", 404);
  if (["RESUME_LOCKED", "STALE_REVISION", "TAG_CONFLICT"].includes(code))
    return fail(code, 409);
  if (
    ["INVALID_INPUT", "INVALID_EVIDENCE", "INVALID_RESULT"].includes(code) ||
    e instanceof z.ZodError ||
    e instanceof SyntaxError
  )
    return fail("INVALID_INPUT", 400);
  return fail("TAG_UNAVAILABLE", 503);
}
async function writeTargets(db: ResumeDatabase, uid: string, body: unknown) {
  if (!(await ready(db))) return fail("TAG_STORAGE_DISABLED", 503);
  const args = targetsInput.parse(body),
    values = [...new Set(args.targets.map((x) => x.trim()).filter(Boolean))];
  if (values.length !== args.targets.length) throw Error("INVALID_INPUT");
  if (
    new Set(values.map((t) => t.normalize("NFKC").toLowerCase())).size !==
      values.length ||
    values.some((v, i) => v !== args.targets[i])
  )
    throw Error("INVALID_INPUT");
  if (args.review) await loadReview(db, uid, args.review, args.target);
  await assertWritable(db, uid, args.target);
  const hash = await digest(
    JSON.stringify([
      args.target.id,
      args.target.revision,
      args.review?.id ?? null,
      values,
      args.expectedEventId,
    ]),
  );
  const find = () =>
    db
      .prepare(
        "SELECT event_id,targets_json,request_id,request_hash,previous_event_id FROM review_tag_target_events WHERE uid=? AND draft_id=? AND request_id=?",
      )
      .bind(uid, args.target.id, args.requestId)
      .first<TargetEvent>();

  const result = await db
    .prepare(
      `INSERT INTO review_tag_target_events(event_id,uid,draft_id,targets_json,request_id,request_hash,previous_event_id,created_at) SELECT ?,?,?,?,?,?,?,? WHERE ${writable} AND ((SELECT count(*) FROM review_tag_target_events WHERE uid=? AND draft_id=?)<1024
       OR (?=0 AND EXISTS (SELECT 1 FROM review_tag_target_events WHERE uid=? AND draft_id=? AND targets_json<>'[]')))
       AND COALESCE((SELECT event_id FROM review_tag_target_events WHERE uid=? AND draft_id=? ORDER BY event_order DESC LIMIT 1),'')=? ON CONFLICT(uid,draft_id,request_id) DO NOTHING`,
    )
    .bind(
      crypto.randomUUID(),
      uid,
      args.target.id,
      JSON.stringify(values),
      args.requestId,
      hash,
      args.expectedEventId,
      Date.now(),
      uid,
      args.target.id,
      args.target.revision,
      uid,
      args.target.id,
      values.length,
      uid,
      args.target.id,
      uid,
      args.target.id,
      args.expectedEventId ?? "",
    )
    .run();
  if (!result.success) throw Error("TAG_UNAVAILABLE");
  if (!result.meta.changes) {
    await assertWritable(db, uid, args.target);
    const replay = await find();
    if (replay?.request_hash === hash) return snapshot(db, uid, args, true);
    throw Error("TAG_CONFLICT");
  }
  return snapshot(db, uid, args, false);
}
async function writeDecision(db: ResumeDatabase, uid: string, body: unknown) {
  if (!(await ready(db))) return fail("TAG_STORAGE_DISABLED", 503);
  const args = decisionInput.parse(body),
    loaded = await loadReview(db, uid, args.review, args.target),
    proposal = skillProposals(loaded.result).find(
      (p) => p.id === args.proposalId,
    );
  if (
    !proposal ||
    evidenceKey(proposal.span) !== evidenceKey(args.span) ||
    !loaded.spans.has(evidenceKey(proposal.span))
  )
    throw Error("INVALID_EVIDENCE");
  const key = await spanDigest(loaded.row.result_digest, proposal.span);
  const hash = await digest(
    JSON.stringify([
      args.target.id,
      args.target.revision,
      args.review.source,
      args.review.id,
      loaded.row.result_digest,
      args.proposalId,
      key,
      args.action,
      args.expectedEventId,
    ]),
  );
  await assertWritable(db, uid, args.target);
  const find = () =>
    db
      .prepare(
        "SELECT event_id,proposal_id,span_key,action,request_id,request_hash,previous_event_id FROM review_tag_decisions WHERE uid=? AND draft_id=? AND review_source=? AND review_id=? AND request_id=?",
      )
      .bind(
        uid,
        args.target.id,
        args.review.source,
        args.review.id,
        args.requestId,
      )
      .first<Decision>();

  const exists =
    args.review.source === "hosted"
      ? "EXISTS (SELECT 1 FROM review_results r JOIN review_jobs j ON j.id=r.job_id WHERE r.job_id=? AND j.principal_id=? AND j.principal_kind='account' AND j.status='committed' AND r.result_digest=?)"
      : "EXISTS (SELECT 1 FROM local_review_results WHERE id=? AND uid=? AND result_digest=?)";
  const { review, target: t } = args;
  const scope = [uid, t.id, review.source, review.id];
  const result = await db
    .prepare(
      `INSERT INTO review_tag_decisions(event_id,uid,draft_id,review_source,review_id,result_digest,revision,proposal_id,span_key,action,request_id,request_hash,previous_event_id,created_at)
   SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,? WHERE ${writable} AND ${exists}
   AND COALESCE((SELECT event_id FROM review_tag_decisions WHERE uid=? AND draft_id=? AND review_source=? AND review_id=? AND result_digest=? AND proposal_id=? ORDER BY event_order DESC LIMIT 1),'')=?
   AND (SELECT count(*) FROM review_tag_decisions WHERE uid=? AND draft_id=? AND review_source=? AND review_id=?)<512
   ON CONFLICT(uid,draft_id,review_source,review_id,request_id) DO NOTHING`,
    )
    .bind(
      crypto.randomUUID(),
      ...scope,
      loaded.row.result_digest,
      t.revision,
      args.proposalId,
      key,
      args.action,
      args.requestId,
      hash,
      args.expectedEventId,
      Date.now(),
      uid,
      t.id,
      t.revision,
      review.id,
      review.source === "hosted" ? loaded.principal : uid,
      loaded.row.result_digest,
      ...scope,
      loaded.row.result_digest,
      args.proposalId,
      args.expectedEventId ?? "",
      ...scope,
    )
    .run();
  if (!result.success) throw Error("TAG_UNAVAILABLE");
  if (!result.meta.changes) {
    await assertWritable(db, uid, t);
    await loadReview(db, uid, review, t);
    if ((await find())?.request_hash !== hash) throw Error("TAG_CONFLICT");
  }
  return snapshot(db, uid, args, !result.meta.changes);
}
