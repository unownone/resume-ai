import { z } from "zod";
import type { ResumeDatabase } from "./contracts.ts";
import { id } from "./resume-contract.ts";
import { freezeReviewLens, prepareReviewRevision, reviewLensSchema } from "./review-source.ts";
import { validateLocalReviewImport } from "./review-local-contract.ts";
import type { ReviewInput, ReviewResult } from "./review-engine.ts";

const MAX_BYTES = 256_000;
const MAX_PER_DRAFT = 50;
const MAX_PER_ACCOUNT = 200;
const ref = z.strictObject({ id, revision: z.number().int().positive() });
const resultId = z.string().regex(/^lr_[a-f0-9-]{36}$/u);
const saveInput = z.strictObject({ target: ref, confirm: z.literal(true), result: z.unknown(), confirmedLens: reviewLensSchema.optional() });
const listInput = z.strictObject({ draftId: id });
const readInput = listInput.extend({ id: resultId });
const deleteInput = z.strictObject({ target: ref, id: resultId, confirm: z.literal(true) });
const respond = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
const failure = (error: string, status: number) => respond({ error }, status);
async function readBody(req: Request) {
  const reader = req.body?.getReader();
  if (!reader) throw Error("INVALID_INPUT");
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let total = 0, text = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > MAX_BYTES) throw Error("INVALID_INPUT");
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode()) as unknown;
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
}
async function digest(value: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2, "0")).join("");
}
type Row = { id: string; uid: string; draft_id: string; revision: number; result_digest: string; revision_hash: string; lens_hash: string | null; result_json: string; created_at: number };
const currentHead = `SELECT json_extract(d.value,'$.revision') revision,
  coalesce(json_extract(d.value,'$.lockMode'),'unlocked') lock_mode
  FROM workspaces w JOIN json_each(w.data,'$.drafts') d WHERE w.uid=? AND json_extract(d.value,'$.id')=?`;
const currentWritable = `EXISTS (SELECT 1 FROM workspaces w JOIN json_each(w.data,'$.drafts') d
  WHERE w.uid=? AND json_extract(d.value,'$.id')=? AND json_extract(d.value,'$.revision')=?
  AND coalesce(json_extract(d.value,'$.lockMode'),'unlocked')='unlocked')`;
async function requireWritable(db: ResumeDatabase, uid: string, target: z.infer<typeof ref>) {
  const head = await db.prepare(currentHead).bind(uid,target.id).first<{revision:number;lock_mode:string}>();
  if (!head) throw Error("NOT_FOUND");
  if (head.lock_mode !== "unlocked") throw Error("RESUME_LOCKED");
  if (head.revision !== target.revision) throw Error("STALE_REVISION");
}
function verifyEvidence(result: ReviewResult, revision: ReviewInput["revision"], lens?: NonNullable<ReviewInput["job"]>) {
  const blocks = new Map(revision.blocks.map(b => [b.id,b.text]));
  const criteria = new Map(lens?.criteria.map(c => [c.id,c]) ?? []);
  const assessed = new Set<string>();
  for (const [summary, match] of [[result.quality,false],[result.match,true]] as const) {
    if (!summary) continue;
    for (const dimension of summary.dimensions) {
      for (const evidence of [...dimension.evidence,...(dimension.assessments??[]).flatMap(a=>a.evidence)]) {
        const text = blocks.get(evidence.blockId);
        if (text === undefined || evidence.end > text.length || text.slice(evidence.start,evidence.end) !== evidence.quote) throw Error("INVALID_EVIDENCE");
      }
      if (!match) {
        // Real v2 engine emits exactly one assessment per quality dimension.
        const a=dimension.assessments?.[0];
        if(dimension.assessments?.length!==1||a?.id!==dimension.id||a.dimension!==dimension.id||a.weight!==1)throw Error("INVALID_EVIDENCE");
      } else for (const a of dimension.assessments??[]) {
        const criterion=criteria.get(a.id);
        if (!criterion || criterion.dimension!==dimension.id || a.dimension!==dimension.id || a.weight!==1 || assessed.has(a.id)) throw Error("INVALID_EVIDENCE");
        assessed.add(a.id);
      }
    }
  }
  if (lens && (assessed.size!==criteria.size || result.unresolvedMandatoryIds.some(id=>!criteria.get(id)?.mandatory))) throw Error("INVALID_EVIDENCE");
  if (!lens && result.unresolvedMandatoryIds.length) throw Error("INVALID_EVIDENCE");
  for (const c of result.editorChecks) if(c.blockId && !blocks.has(c.blockId)) throw Error("INVALID_EVIDENCE");
}
async function readStored(row: Row) {
  if (await digest(row.result_json)!==row.result_digest) throw Error("CORRUPT_RESULT");
  return validateLocalReviewImport(JSON.parse(row.result_json), {
    revisionId: row.draft_id+":"+row.revision, revisionHash: row.revision_hash, jdLensHash: row.lens_hash??undefined,
  },row.created_at);
}
function metadata(row: Row, result: ReviewResult) {
  return { id:row.id, draftId:row.draft_id, revision:row.revision, revisionHash:row.revision_hash, lensHash:row.lens_hash,
    source:"local-byok" as const, trust:"self-reported" as const, providerId:result.providerId, modelId:result.modelId,
    rubricVersion:result.rubricVersion, parserVersion:result.parserVersion, createdAt:row.created_at, qualityScore:result.quality.score, matchScore:result.match?.score??null };
}

/** Read-only deployment readiness probe. Neither a Worker deployment nor its
 * automatic base schema initialization applies numbered D1 migrations. Require
 * the whole sidecar migration (including cleanup trigger) before offering a
 * write or read control; an incomplete migration fails closed. */
export async function localReviewStorageReady(db: ResumeDatabase): Promise<boolean> {
  try {
    const objects=await db.prepare(`SELECT count(*) n FROM sqlite_master WHERE
      (type='table' AND name='local_review_results') OR
      (type='index' AND name='local_review_results_owner') OR
      (type='trigger' AND name='delete_revision_local_reviews')`).first<{n:number}>();
    if(objects?.n!==3)return false;
    await db.prepare("SELECT id,uid,draft_id,revision,result_digest,revision_hash,lens_hash,result_json,created_at FROM local_review_results LIMIT 0").all();
    return true;
  } catch { return false; }
}

/** Independent, Firebase-owner-only review sidecar. No hosted evaluator or
 * usage ledger dependency: a local save remains free even when hosted is off. */
export async function localReviewRoute(req: Request, db: ResumeDatabase, uid: string): Promise<Response> {
  if (!uid) return failure("AUTH_REQUIRED",401);
  if(req.method!=="POST")return failure("METHOD_NOT_ALLOWED",405);
  if(req.headers.get("Origin")!==new URL(req.url).origin)return failure("INVALID_ORIGIN",403);
  try {
    const body=await readBody(req);
    const action=new URL(req.url).pathname.slice("/api/reviews/local/".length);
    const ready=await localReviewStorageReady(db);
    if(action==="availability") {
      z.strictObject({}).parse(body);
      return respond({available:ready});
    }
    if(!ready)return failure("LOCAL_REVIEW_STORAGE_DISABLED",503);
    if(action==="import") {
      const args=saveInput.parse(body);
      await requireWritable(db,uid,args.target);
      const revision=await prepareReviewRevision(db,uid,args.target);
      const lens=args.confirmedLens===undefined?undefined:await freezeReviewLens(args.confirmedLens);
      let imported;
      try { imported=validateLocalReviewImport(args.result,{revisionId:revision.id,revisionHash:revision.hash,jdLensHash:lens?.hash}); }
      catch { throw Error("INVALID_IMPORT"); }
      verifyEvidence(imported.result,revision,lens);
      const resultJson=JSON.stringify(imported.result), resultDigest=await digest(resultJson), createdAt=Date.now();
      // One SQL statement serializes revision/lock CAS, bounds and duplicate
      // insertion; the stored revision cannot change under this guard.
      const result=await db.prepare(`INSERT INTO local_review_results(id,uid,draft_id,revision,result_digest,revision_hash,lens_hash,result_json,created_at)
        SELECT ?,?,?,?,?,?,?,?,? WHERE ${currentWritable}
        AND (SELECT count(*) FROM local_review_results WHERE uid=? AND draft_id=?) < ?
        AND (SELECT count(*) FROM local_review_results WHERE uid=?) < ?
        ON CONFLICT(uid,draft_id,revision,result_digest) DO NOTHING`)
        .bind("lr_"+crypto.randomUUID(),uid,args.target.id,args.target.revision,resultDigest,revision.hash,lens?.hash??null,resultJson,createdAt,
          uid,args.target.id,args.target.revision,uid,args.target.id,MAX_PER_DRAFT,uid,MAX_PER_ACCOUNT).run();
      if (!result.success) throw Error("SAVE_FAILED");
      // A concurrent lock or edit must not turn a rejected write into an
      // acknowledged replay. Existing receipt is read only after guard check.
      const row=await db.prepare("SELECT * FROM local_review_results WHERE uid=? AND draft_id=? AND revision=? AND result_digest=?")
        .bind(uid,args.target.id,args.target.revision,resultDigest).first<Row>();
      if (!result.meta.changes) await requireWritable(db,uid,args.target);
      if (!row) throw Error("LOCAL_REVIEW_LIMIT");
      const stored=await readStored(row);
      return respond({saved:true,replayed:!result.meta.changes,record:metadata(row,stored.result)});
    }
    if(action==="list") {
      const {draftId}=listInput.parse(body);
      if (!await db.prepare(currentHead).bind(uid,draftId).first()) throw Error("NOT_FOUND");
      // List only small metadata projections; never transfer 50 full result
      // payloads or expose raw evidence until the owner opens one.
      const rows=await db.prepare(`SELECT id,draft_id draftId,revision,revision_hash revisionHash,lens_hash lensHash,
        'local-byok' source,'self-reported' trust,created_at createdAt,
        json_extract(result_json,'$.providerId') providerId,
        json_extract(result_json,'$.modelId') modelId,
        json_extract(result_json,'$.rubricVersion') rubricVersion,
        json_extract(result_json,'$.parserVersion') parserVersion,
        json_extract(result_json,'$.quality.score') qualityScore,
        json_extract(result_json,'$.match.score') matchScore
        FROM local_review_results WHERE uid=? AND draft_id=? ORDER BY created_at DESC,id DESC LIMIT ?`).bind(uid,draftId,MAX_PER_DRAFT).all();
      return respond({items:rows.results});
    }
    if(action==="get") {
      const args=readInput.parse(body);
      const row=await db.prepare("SELECT * FROM local_review_results WHERE uid=? AND draft_id=? AND id=?").bind(uid,args.draftId,args.id).first<Row>();
      if(!row)throw Error("NOT_FOUND");
      const stored=await readStored(row);
      return respond({record:metadata(row,stored.result),result:stored.result});
    }
    if(action==="delete") {
      const args=deleteInput.parse(body);
      await requireWritable(db,uid,args.target);
      const result=await db.prepare(`DELETE FROM local_review_results WHERE uid=? AND draft_id=? AND id=? AND ${currentWritable}`)
        .bind(uid,args.target.id,args.id,uid,args.target.id,args.target.revision).run();
      if (!result.success) throw Error("SAVE_FAILED");
      if (!result.meta.changes) {await requireWritable(db,uid,args.target);throw Error("NOT_FOUND");}
      return respond({deleted:true,id:args.id});
    }
    return failure("NOT_FOUND",404);
  } catch(error) {
    const code=error instanceof Error?error.message:"";
    if(code==="NOT_FOUND"||code==="Revision unavailable")return failure("NOT_FOUND",404);
    if(code==="RESUME_LOCKED"||code==="STALE_REVISION")return failure(code,409);
    if(code==="LOCAL_REVIEW_LIMIT")return failure(code,429);
    if(code==="INVALID_IMPORT"||code==="INVALID_EVIDENCE"||code==="INVALID_INPUT"||code.startsWith("Invalid")||error instanceof z.ZodError||error instanceof SyntaxError)return failure("INVALID_INPUT",400);
    return failure("LOCAL_REVIEW_UNAVAILABLE",503);
  }
}
