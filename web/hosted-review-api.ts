import type { ReviewResult } from "../server/review-engine.ts";
import { jsonObject } from "./api-contract.ts";

export type ReviewTarget={id:string;revision:number};
export type ReviewDimension="mandatory_requirements"|"core_responsibilities"|"level_and_scope_alignment"|"preferred_differentiators";
export const reviewDimensions:Readonly<Record<ReviewDimension,string>>={
 mandatory_requirements:"Requirements",core_responsibilities:"Responsibilities",level_and_scope_alignment:"Level & scope",preferred_differentiators:"Nice to have"
};
export type ReviewCriterion={id:string;start:number;end:number;dimension:ReviewDimension;categoricalCredential?:boolean};
export type ReviewLens={confirmed:true;text:string;criteria:ReviewCriterion[]};
export type ReviewRequest={target:ReviewTarget;consent:true;idempotencyKey:string;job?:ReviewLens};
export type ReviewBalance={available:number;reserved:number;committed:number};
export type ReviewQuote={quoteDigest:string;expiresAt:number;cost:0|1;available:number;status:"new"|"replay"|"coalesced";jobId?:string;jobStatus?:"reserved"|"committed"|"released";resetAt:number;provider:"jev";model:"jev-1.16.0";rubric:"2.0.0-draft"};
export type VerifiedReview=ReviewResult&{verified:true;providerMode:"hosted";promptVersion:string;providerUsage:{inputTokens:number;outputTokens:number;requests:number;estimatedUsdMicros:number;billedUsdMicros:null;rateDigest:string}};
export type ReviewJob={jobId:string;status:"reserved"|"committed"|"released";result?:VerifiedReview;releaseReason?:string;balance:ReviewBalance;resetAt:number};
export type ReviewUsage={balance:ReviewBalance;resetAt:number;dailyLimit:5};
export type ReviewTransport=(path:"quote"|"start"|"status"|"cancel"|"usage"|"history"|"delete"|"feedback/list"|"feedback/action"|"feedback/tags"|"local/availability"|"local/import"|"local/list"|"local/get"|"local/delete",body:Record<string,unknown>)=>Promise<unknown>;

const obj=jsonObject, integer=(n:unknown):n is number=>Number.isSafeInteger(n)&&Number(n)>=0;
const text=(s:unknown):s is string=>typeof s==="string"&&s.length>0;
const digest=(s:unknown):s is string=>typeof s==="string"&&/^[a-f0-9]{64}$/.test(s);
const invalid=()=>Error("The review service returned an invalid response.");
const balance=(v:unknown):v is ReviewBalance=>{const b=obj(v);return Boolean(b&&integer(b.available)&&integer(b.reserved)&&integer(b.committed)&&Number(b.available)+Number(b.reserved)+Number(b.committed)===5)};
export function parseReviewQuote(v:unknown):ReviewQuote{
 const q=obj(v);if(!q||!digest(q.quoteDigest)||!integer(q.expiresAt)||!integer(q.resetAt)||(q.cost!==0&&q.cost!==1)||!integer(q.available)||Number(q.available)>5||!["new","replay","coalesced"].includes(String(q.status))||q.provider!=="jev"||q.model!=="jev-1.16.0"||q.rubric!=="2.0.0-draft"||(q.jobId!==undefined&&!text(q.jobId))||(q.jobStatus!==undefined&&!["reserved","committed","released"].includes(String(q.jobStatus))))throw invalid();
 return q as ReviewQuote;
}
const score=(v:unknown):boolean=>v===null||typeof v==="number"&&Number.isFinite(v)&&v>=0&&v<=100;
const span=(v:unknown):boolean=>{const s=obj(v);return Boolean(s&&text(s.blockId)&&integer(s.start)&&integer(s.end)&&Number(s.end)>Number(s.start)&&text(s.quote))};
const dimension=(v:unknown):boolean=>{const d=obj(v);return Boolean(d&&text(d.id)&&integer(d.weight)&&["complete","not_applicable","not_evidenced","demonstrated_below_minimum","ambiguous","contradictory","input_incomplete","provider_failed"].includes(String(d.state))&&(d.score===undefined||score(d.score))&&Array.isArray(d.evidence)&&d.evidence.every(span))};
const summary=(v:unknown):boolean=>{const s=obj(v);const interval=obj(s?.ambiguityInterval);return Boolean(s&&score(s.score)&&Array.isArray(s.dimensions)&&s.dimensions.every(dimension)&&(s.ambiguityInterval==null||interval&&score(interval.low)&&score(interval.high)&&typeof interval.low==="number"&&typeof interval.high==="number"&&interval.low<=interval.high))};
export function parseReviewJob(v:unknown,target:ReviewTarget,expectJob:boolean):ReviewJob{
 const j=obj(v);if(!j||!text(j.jobId)||!["reserved","committed","released"].includes(String(j.status))||!balance(j.balance)||!integer(j.resetAt))throw invalid();
 if(j.status==="committed"){
  const r=obj(j.result), a=obj(r?.artifactIntegrity), u=obj(r?.providerUsage);
  if(!r||r.status!=="complete"||typeof obj(r.quality)?.score!=="number"||(expectJob&&typeof obj(r.match)?.score!=="number")||r.verified!==true||r.providerMode!=="hosted"||r.revisionId!==target.id+":"+target.revision||!digest(r.resumeRevisionHash)||r.rubricVersion!=="2.0.0-draft"||r.providerId!=="jev"||r.modelId!=="jev-1.16.0"||!text(r.promptVersion)||!summary(r.quality)||(expectJob?(!digest(r.jdLensHash)||!summary(r.match)):(r.match!==null||r.jdLensHash!==undefined))||!["clear","gap","unresolved","not_evaluable","none_declared"].includes(String(r.criticalRequirementStatus))||a?.status!=="unverified"||a?.tested!=="editor_revision_only"||!u||![u.inputTokens,u.outputTokens,u.requests,u.estimatedUsdMicros].every(integer)||u.billedUsdMicros!==null||!digest(u.rateDigest))throw invalid();
 }else if(j.result!==undefined)throw invalid();
 return j as ReviewJob;
}
export async function reviewLensHash(job:ReviewLens):Promise<string>{
 const criteria=[...job.criteria].sort((a,b)=>a.start-b.start).map(c=>({id:c.id,start:c.start,end:c.end,dimension:c.dimension,categoricalCredential:c.categoricalCredential??false}));
 const bytes=new TextEncoder().encode(JSON.stringify({text:job.text,criteria}));
 return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),x=>x.toString(16).padStart(2,"0")).join("");
}
export async function validateReviewJob(value:unknown,request:ReviewRequest):Promise<ReviewJob>{
 const job=parseReviewJob(value,request.target,!!request.job);
 if(job.status==="committed"&&request.job&&job.result?.jdLensHash!==await reviewLensHash(request.job))throw invalid();
 return job;
}
export function parseReviewUsage(v:unknown):ReviewUsage{const x=obj(v);if(!x||x.dailyLimit!==5||!balance(x.balance)||!integer(x.resetAt))throw invalid();return x as ReviewUsage;}

// Use verbatim, non-overlapping UTF-16 offsets, not generated skill labels.
// Users confirm each line and edit its rubric dimension. Ignore employer prose
// before explicit headings; generic unheaded input remains selectable.
export function proposeReviewCriteria(text:string):ReviewCriterion[]{
 const lines=Array.from(text.matchAll(/[^\r\n]+/gu));let mode:ReviewDimension|null=null;
 const headings:[ReviewDimension|null,RegExp][]=[
 [null,/^(?:about(?: the)? (?:company|role|team|us)|company overview|benefits|what we offer|equal opportunity|our culture|how to apply)\s*[:–—]?\s*$/i],
 ["core_responsibilities",/^(?:responsibilities|key responsibilities|role responsibilities|what you(?:'|’)ll do|what you will do)\s*[:–—]?\s*$/i],
 ["mandatory_requirements",/^(?:requirements|qualifications|minimum qualifications|must[ -]haves?|required skills|what you bring|what you need)\s*[:–—]?\s*$/i],
 ["level_and_scope_alignment",/^(?:level(?: and scope)?|scope|seniority|experience level)\s*[:–—]?\s*$/i],
 ["preferred_differentiators",/^(?:additional skills|additional qualifications|nice[ -]to[ -]haves?|preferred qualifications|preferred skills|bonus skills|optional skills)\s*[:–—]?\s*$/i]
 ];
 const recognize=(s:string)=>{
 const clean=(x:string)=>x.trim().replace(/^#{1,6}\s*/,"").replace(/^\*\*|\*\*$/g,"").trim();
 const full=headings.find(([,re])=>re.test(clean(s)));if(full)return {mode:full[0],offset:s.length};
 const delimiter=/[:–—]/u.exec(s);if(!delimiter)return null;
 const head=headings.find(([,re])=>re.test(clean(s.slice(0,delimiter.index))));return head?{mode:head[0],offset:delimiter.index+delimiter[0].length}:null;
 };
 const sectioned=lines.some(l=>recognize(l[0])?.mode!=null);if(!sectioned)mode="mandatory_requirements";
 const out:ReviewCriterion[]=[],seen=new Set<string>();
 for(const m of lines){const heading=recognize(m[0]);if(heading)mode=heading.mode;if(!mode)continue;
 const offset=heading?.offset??0;
 const lead=offset+(m[0].slice(offset).match(/^\s*(?:[-*•–]\s+|\d+[.)]\s+)?/)?.[0].length??0);
 const end=m[0].trimEnd().length,start=(m.index??0)+lead,finish=(m.index??0)+end;
 const phrase=text.slice(start,finish),key=phrase.normalize("NFKC").toLowerCase().replace(/\s+/g," ").trim();
 if(!key||!phrase.isWellFormed()||seen.has(key))continue;seen.add(key);out.push({id:"criterion-"+(out.length+1),start,end:finish,dimension:mode});
 }return out;
}
