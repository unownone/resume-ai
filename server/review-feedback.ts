import { z } from "zod";
import { evidenceKey, type EvidenceLocation } from "../packages/review/evidence-identity.ts";
import type { ResumeDatabase } from "./contracts.ts";
import { id } from "./resume-contract.ts";
import { prepareReviewRevision } from "./review-source.ts";
import { readReviewResult } from "./review-ledger.ts";
import { validateLocalReviewImport } from "./review-local-contract.ts";
import type { EvidenceSpan, ReviewResult } from "./review-engine.ts";
import { reviewSuggestions } from "../packages/review/suggestions.ts";

const opaque=z.string().uuid();
const source=z.enum(["hosted","local"]);
const ref=z.strictObject({source,id:z.string().regex(/^(rj_|lr_)[a-f0-9-]{36}$/u)}).refine(r=>r.id.startsWith(r.source==="hosted"?"rj_":"lr_"));
const target=z.strictObject({id,revision:z.number().int().positive()});
const location=z.strictObject({blockId:z.string().min(1).max(120),start:z.number().int().nonnegative(),end:z.number().int().positive()}).refine(s=>s.end>s.start);
const evidence=z.object({blockId:z.string().min(1).max(120),start:z.number().int().nonnegative(),end:z.number().int().positive(),quote:z.string().min(1).max(10000)}).refine(s=>s.end>s.start&&s.quote.length===s.end-s.start);
const summary=z.object({dimensions:z.array(z.object({evidence:z.array(evidence).max(256)})).length(4)});
const storedEnvelope=z.object({revisionId:z.string(),resumeRevisionHash:z.string().regex(/^[a-f0-9]{64}$/),status:z.literal("complete"),quality:summary,match:summary.nullable()});
const base=z.strictObject({review:ref,target});
const suggestionId=z.string().regex(/^v1-[a-z-]+$/u);
const actionInput=base.extend({span:location,suggestionId:suggestionId.optional(),action:z.enum(["ignore","restore"]),requestId:opaque,expectedEventId:opaque.nullable()});
const MAX_EVENTS_REVIEW=512,MAX_EVENTS_OWNER=10_000;
const respond=(body:unknown,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"private, no-store"}});
const fail=(error:string,status:number)=>respond({error},status);
export async function digest(s:string){return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s))),n=>n.toString(16).padStart(2,"0")).join("")}
async function bodyOf(req:Request){
  const reader=req.body?.getReader();if(!reader)throw Error("INVALID_INPUT");
  const decoder=new TextDecoder("utf-8",{fatal:true});let text="",size=0;
  try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>16_000)throw Error("INVALID_INPUT");text+=decoder.decode(value,{stream:true})}return JSON.parse(text+decoder.decode())}
  finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
}
export async function feedbackStorageReady(db:ResumeDatabase){
  try {
    const row=await db.prepare(`SELECT count(*) n FROM sqlite_master WHERE
      (type='table' AND name='review_feedback_events') OR
      (type='index' AND name IN ('review_feedback_latest','review_feedback_revision')) OR
      (type='trigger' AND name IN ('delete_hosted_review_feedback','delete_local_review_feedback','delete_revision_feedback'))`).first<{n:number}>();
    if(row?.n!==6)return false;
    await db.prepare("SELECT event_order,event_id,uid,review_source,review_id,result_digest,draft_id,revision,span_key,action,request_id,previous_event_id,created_at FROM review_feedback_events LIMIT 0").all();
    return true;
  }catch{return false}
}
type Ref=z.infer<typeof ref>;
type Target=z.infer<typeof target>;
type RecordRow={result_json:string;result_digest:string};
type Event={event_id:string;span_key:string;action:"ignore"|"restore";request_id:string;previous_event_id:string|null;created_at:number};
const headSql=`SELECT json_extract(d.value,'$.revision') revision, coalesce(json_extract(d.value,'$.lockMode'),'unlocked') lock_mode
  FROM workspaces w JOIN json_each(w.data,'$.drafts') d WHERE w.uid=? AND json_extract(d.value,'$.id')=?`;
const writableSql=`EXISTS (SELECT 1 FROM workspaces w JOIN json_each(w.data,'$.drafts') d WHERE w.uid=? AND json_extract(d.value,'$.id')=? AND json_extract(d.value,'$.revision')=? AND coalesce(json_extract(d.value,'$.lockMode'),'unlocked')='unlocked')`;
export async function assertWritable(db:ResumeDatabase,uid:string,t:Target){
  const row=await db.prepare(headSql).bind(uid,t.id).first<{revision:number;lock_mode:string}>();
  if(!row)throw Error("NOT_FOUND");
  if(row.lock_mode!=="unlocked")throw Error("RESUME_LOCKED");
  if(row.revision!==t.revision)throw Error("STALE_REVISION");
}
export async function loadReview(db:ResumeDatabase,uid:string,review:Ref,t:Target){
  const principal=await digest("account:"+uid);
  const row=review.source==="hosted"?await readReviewResult(db,{principalId:principal,principalKind:"account"},review.id):
    await db.prepare("SELECT result_json,result_digest FROM local_review_results WHERE uid=? AND draft_id=? AND revision=? AND id=?").bind(uid,t.id,t.revision,review.id).first<RecordRow>();
  if(!row)throw Error("NOT_FOUND");
  const hash=await digest(row.result_json);
  if(row.result_digest!==(review.source==="hosted"?"sha256:"+hash:hash))throw Error("INVALID_RESULT");
  const raw=JSON.parse(row.result_json);
  const wrapped=storedEnvelope.parse(raw);
  const current=await prepareReviewRevision(db,uid,t);
  if(wrapped.revisionId!==current.id||wrapped.resumeRevisionHash!==current.hash)throw Error("NOT_FOUND");
  if(review.source==="hosted"&&(raw.verified!==true||raw.providerMode!=="hosted"))throw Error("INVALID_RESULT");
  if(review.source==="local")validateLocalReviewImport(raw,{revisionId:current.id,revisionHash:current.hash,jdLensHash:raw.jdLensHash});
  const blocks=new Map(current.blocks.map(b=>[b.id,b.text]));
  const spans=new Map<string,EvidenceSpan>();
  for(const d of [...wrapped.quality.dimensions,...(wrapped.match?.dimensions??[])])for(const span of d.evidence){
    const text=blocks.get(span.blockId);
    if(text===undefined||span.end>text.length||text.slice(span.start,span.end)!==span.quote)throw Error("INVALID_RESULT");
    spans.set(evidenceKey(span),span);
  }
  return {principal,row,spans,result:raw as ReviewResult};
}
export const spanDigest=async(resultDigest:string,span:EvidenceLocation)=>digest(JSON.stringify([resultDigest,evidenceKey(span)]));
const suggestionDigest=async(resultDigest:string,id:string,span:EvidenceLocation)=>digest(JSON.stringify(["review-suggestion-feedback/v1",resultDigest,id,evidenceKey(span)]));
const eventState=(span:EvidenceLocation,event:Event|null)=>({span:{blockId:span.blockId,start:span.start,end:span.end},ignored:event?.action==="ignore",eventId:event?.event_id??null});
async function latest(db:ResumeDatabase,uid:string,review:Ref,resultDigest:string,key:string){
  return db.prepare("SELECT event_id,span_key,action,request_id,previous_event_id,created_at FROM review_feedback_events WHERE uid=? AND review_source=? AND review_id=? AND result_digest=? AND span_key=? ORDER BY event_order DESC LIMIT 1")
    .bind(uid,review.source,review.id,resultDigest,key).first<Event>();
}

/** Firebase owner only; independent from paid review execution and ledger. */
export async function reviewFeedbackRoute(req:Request,db:ResumeDatabase,uid:string){
  if(!uid)return fail("AUTH_REQUIRED",401);
  if(req.method!=="POST")return fail("METHOD_NOT_ALLOWED",405);
  if(req.headers.get("Origin")!==new URL(req.url).origin)return fail("INVALID_ORIGIN",403);
  try{
    const path=new URL(req.url).pathname,body=await bodyOf(req),read=path==="/api/reviews/feedback/list";
    if(path==="/api/reviews/feedback/tags"){
      const {reviewTagsRoute}=await import("./review-tags.ts");
      return await reviewTagsRoute(db,uid,body);
    }
    if(!read&&path!=="/api/reviews/feedback/action")return fail("NOT_FOUND",404);
    const actionArgs=read?null:actionInput.parse(body);
    const args=actionArgs??base.extend({suggestions:z.boolean().optional()}).parse(body);
    if(!await feedbackStorageReady(db))return read?respond({available:false}):fail("FEEDBACK_STORAGE_DISABLED",503);
    const {review,target:t}=args;
    const stored=await loadReview(db,uid,review,t);
    const resultDigest=stored.row.result_digest;
    const includeSuggestions="suggestions" in args&&args.suggestions===true;
    const suggestions=includeSuggestions||actionArgs?.suggestionId?reviewSuggestions(stored.result):[];
    const ids=new Set<string>();
    for(const suggestion of suggestions){
      if(!suggestionId.safeParse(suggestion.id).success||ids.has(suggestion.id)||!stored.spans.has(evidenceKey(suggestion.span)))throw Error("INVALID_RESULT");
      ids.add(suggestion.id);
    }
    if(read){
      const rows=await db.prepare(`SELECT event_id,span_key,action,request_id,previous_event_id,created_at FROM review_feedback_events WHERE event_order IN (
        SELECT max(event_order) FROM review_feedback_events WHERE uid=? AND review_source=? AND review_id=? AND result_digest=? GROUP BY span_key)`)
        .bind(uid,review.source,review.id,resultDigest).all<Event>();
      const byKey=new Map(rows.results.map(r=>[r.span_key,r]));
      const items=[];
      for(const span of stored.spans.values()){
        const row=byKey.get(await spanDigest(resultDigest,span));
        if(row)items.push(eventState(span,row));
      }
      const response:{available:true;items:ReturnType<typeof eventState>[];suggestions?:Array<ReturnType<typeof eventState>&{suggestionId:string}>}={available:true,items};
      if(includeSuggestions){
        response.suggestions=[];
        for(const suggestion of suggestions){
          const key=await suggestionDigest(resultDigest,suggestion.id,suggestion.span);
          response.suggestions.push({...eventState(suggestion.span,byKey.get(key)??null),suggestionId:suggestion.id});
        }
      }
      return respond(response);
    }
    if(!actionArgs)throw Error("INVALID_INPUT");
    await assertWritable(db,uid,t);
    const span=stored.spans.get(evidenceKey(actionArgs.span));
    if(!span)throw Error("INVALID_EVIDENCE");
    const selectedSuggestion=actionArgs.suggestionId===undefined?undefined:suggestions.find(s=>s.id===actionArgs.suggestionId);
    if(actionArgs.suggestionId!==undefined&&(!selectedSuggestion||evidenceKey(selectedSuggestion.span)!==evidenceKey(span)))throw Error("INVALID_EVIDENCE");
    const key=selectedSuggestion?await suggestionDigest(resultDigest,selectedSuggestion.id,selectedSuggestion.span):await spanDigest(resultDigest,span);
    const findRequest=()=>db.prepare("SELECT event_id,span_key,action,request_id,previous_event_id,created_at FROM review_feedback_events WHERE uid=? AND review_source=? AND review_id=? AND request_id=?").bind(uid,review.source,review.id,actionArgs.requestId).first<Event>();
    const priorRequest=await findRequest();
    const replay=async(event:Event)=>{
      if(event.span_key!==key||event.action!==actionArgs.action||event.previous_event_id!==actionArgs.expectedEventId)throw Error("FEEDBACK_CONFLICT");
      return respond({state:{...eventState(span,await latest(db,uid,review,resultDigest,key)),...(selectedSuggestion?{suggestionId:selectedSuggestion.id}:{})},replayed:true});
    };
    if(priorRequest)return await replay(priorRequest);
    const current=await latest(db,uid,review,resultDigest,key);
    if((current?.event_id??null)!==actionArgs.expectedEventId){
      // A concurrent identical request can commit between the first request
      // lookup and the latest-state read; recognize it before calling conflict.
      const duplicate=await findRequest();
      if(duplicate)return await replay(duplicate);
      throw Error("FEEDBACK_CONFLICT");
    }
    if((current?.action==="ignore")===(actionArgs.action==="ignore"))return respond({state:{...eventState(span,current),...(selectedSuggestion?{suggestionId:selectedSuggestion.id}:{})},replayed:false});
    // Recheck current revision, lock, immutable result existence and prior
    // event in one SQL write. A delete or lock racing this insert wins safely.
    const exists=review.source==="hosted"?
      "EXISTS (SELECT 1 FROM review_results r JOIN review_jobs j ON j.id=r.job_id WHERE r.job_id=? AND j.principal_id=? AND j.principal_kind='account' AND j.status='committed' AND r.result_digest=?)":
      "EXISTS (SELECT 1 FROM local_review_results WHERE id=? AND uid=? AND result_digest=?)";
    const result=await db.prepare(`INSERT INTO review_feedback_events(event_id,uid,review_source,review_id,result_digest,draft_id,revision,span_key,action,request_id,previous_event_id,created_at)
      SELECT ?,?,?,?,?,?,?,?,?,?,?,? WHERE ${writableSql} AND ${exists}
      AND COALESCE((SELECT event_id FROM review_feedback_events WHERE uid=? AND review_source=? AND review_id=? AND result_digest=? AND span_key=? ORDER BY event_order DESC LIMIT 1),'')=?
      AND (SELECT count(*) FROM review_feedback_events WHERE uid=? AND review_source=? AND review_id=?)<?
      AND (SELECT count(*) FROM review_feedback_events WHERE uid=?)<?
      ON CONFLICT(uid,review_source,review_id,request_id) DO NOTHING`)
      .bind(crypto.randomUUID(),uid,review.source,review.id,resultDigest,t.id,t.revision,key,actionArgs.action,actionArgs.requestId,actionArgs.expectedEventId,Date.now(),
        uid,t.id,t.revision,review.id,review.source==="hosted"?stored.principal:uid,resultDigest,
        uid,review.source,review.id,resultDigest,key,actionArgs.expectedEventId??"",uid,review.source,review.id,MAX_EVENTS_REVIEW,uid,MAX_EVENTS_OWNER).run();
    if(!result.success)throw Error("FEEDBACK_UNAVAILABLE");
    if(!result.meta.changes){
      await assertWritable(db,uid,t);
      // A replay may have committed concurrently; do not duplicate it.
      const existing=await findRequest();
      if(existing)return await replay(existing);
      await loadReview(db,uid,review,t);
      const state=await latest(db,uid,review,resultDigest,key);
      if((state?.event_id??null)!==actionArgs.expectedEventId)throw Error("FEEDBACK_CONFLICT");
      throw Error("FEEDBACK_LIMIT");
    }
    const state=await latest(db,uid,review,resultDigest,key);
    if(!state)throw Error("NOT_FOUND");
    return respond({state:{...eventState(span,state),...(selectedSuggestion?{suggestionId:selectedSuggestion.id}:{})},replayed:false});
  }catch(error){
    const code=error instanceof Error?error.message:"";
    if(code==="NOT_FOUND"||code==="Revision unavailable")return fail("NOT_FOUND",404);
    if(["RESUME_LOCKED","STALE_REVISION","FEEDBACK_CONFLICT"].includes(code))return fail(code,409);
    if(code==="FEEDBACK_LIMIT")return fail(code,429);
    if(["INVALID_INPUT","INVALID_EVIDENCE","INVALID_RESULT"].includes(code)||error instanceof z.ZodError||error instanceof SyntaxError)return fail("INVALID_INPUT",400);
    return fail("FEEDBACK_UNAVAILABLE",503);
  }
}
