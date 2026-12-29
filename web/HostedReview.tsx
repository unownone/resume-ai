import { useReviewBinding } from "./review-binding.ts";
import { Badge, Button } from "@unownone/destiny";
import { useEffect, useId, useRef, useState } from "react";
import type { ResumeDraft } from "../packages/domain/types.ts";
import { OwnerReviewReadout } from "./OwnerReviewReadout.tsx";
import { ReviewCreditReadout, ReviewReadout } from "./ReviewReadout.tsx";
import { ReviewLensFields, useReviewLensSetup } from "./ReviewLensFields.tsx";
import type { ReviewCapability } from "./review-capability.ts";
import { failureField } from "./api-contract.ts";
import { validateReviewJob, parseReviewQuote, parseReviewUsage, type ReviewJob, type ReviewQuote, type ReviewRequest, type ReviewTransport, type ReviewUsage } from "./hosted-review-api.ts";

type Run={request:ReviewRequest;quote?:ReviewQuote;jobId?:string;started?:boolean;preDispatchRejected?:boolean};
const key=(owner:string,id:string)=>"resume-hosted-review:"+owner+":"+id;
function restore(owner:string|null,id:string):Run|null{if(!owner)return null;try{const r=JSON.parse(sessionStorage.getItem(key(owner,id))??"null") as Run|null;return r?.request?.target.id===id&&r.request.consent===true&&typeof r.request.idempotencyKey==="string"?r:null;}catch{return null}}
function keep(owner:string|null,id:string,run:Run|null){if(!owner)return;try{if(run)sessionStorage.setItem(key(owner,id),JSON.stringify(run));else sessionStorage.removeItem(key(owner,id));}catch{/* local session unavailable: active request still tracked in memory */}}
const errorMessage=(e:unknown)=>{
 const msg=e instanceof Error?e.message:"";const status=failureField(e,"status");
 if(msg==="HOSTED_REVIEW_DISABLED")return "Hosted Jev reviews are not available yet. No new evaluation was started by this request.";
 if(status===401)return "Sign in again to continue this review.";
 if(msg==="QUOTE_EXPIRED_OR_CHANGED")return "The quote changed or expired. Refresh the quote before continuing.";
 if(msg==="IDEMPOTENCY_CONFLICT")return "This request conflicts with an existing review. Resume the original request instead of starting again.";
 if(msg==="REVIEW_INPUT_TOO_LARGE")return "This review exceeds the safe evaluation size. No evaluation started or credit charged.";
 if(msg==="INVALID_INPUT")return "The saved revision or confirmed criteria exceed the service limits or cannot be safely evaluated.";
 if(msg==="INSUFFICIENT_CREDITS"||status===429)return "No hosted credits available. Check the balance and next refresh.";
 if(status===503)return "Hosted review is currently unavailable. Check the status of an existing request before retrying.";
 return "Could not verify the review state. Continue the same request to check its status.";
};
export function useHostedReview({draft,dirty,owner,transport,enabled,signIn,selectBlock,capability}:{draft:ResumeDraft;dirty:boolean;owner:string|null;transport?:ReviewTransport;enabled:boolean;signIn?:()=>void;selectBlock:(id:string)=>void;capability:ReviewCapability}){
 const disclosure=useId(),lens=useReviewLensSetup();
 const [run,setRun]=useState<Run|null>(()=>restore(owner,draft.id)),[quote,setQuote]=useState<ReviewQuote|null>(null),[job,setJob]=useState<ReviewJob|null>(null),[usage,setUsage]=useState<ReviewUsage|null>(null);
 const [busy,setBusy]=useState(false),[tracking,setTracking]=useState(false),[error,setError]=useState(""),[disabled,setDisabled]=useState(false);
 const lock=useRef(false),cancelLock=useRef(false),alive=useRef(true),terminalIds=useRef(new Set<string>()),activeKey=useRef(run?.request.idempotencyKey);const [now,setNow]=useState(Date.now());
 useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[]);
 useEffect(()=>{if(capability===true)setDisabled(false)},[capability]);
 useEffect(()=>{if(!enabled||!usage&&!job&&!quote)return;const id=setInterval(()=>setNow(Date.now()),30_000);return()=>clearInterval(id)},[enabled,usage,job,quote]);
 const target={id:draft.id,revision:draft.revision};
 const terminal=job?.status==="committed"||job?.status==="released";
 const updateRun=(next:Run|null,persist=false)=>{if(!alive.current)return;activeKey.current=next?.request.idempotencyKey;setRun(next);if(persist)keep(owner,draft.id,next)};
 function applyJob(next:ReviewJob,source:Run){
 if(!alive.current||activeKey.current!==source.request.idempotencyKey||terminalIds.current.has(next.jobId)&&next.status==="reserved")return;
 if(next.status!=="reserved")terminalIds.current.add(next.jobId);
 setJob(prev=>prev?.jobId===next.jobId&&prev.status!=="reserved"&&next.status==="reserved"?prev:next);
 setUsage({balance:next.balance,resetAt:next.resetAt,dailyLimit:5});
 updateRun({...source,jobId:next.jobId},true);
 if(next.status!=="reserved"){setTracking(false);keep(owner,draft.id,null)}
 }
 function fail(e:unknown){if(!alive.current)return;setError(errorMessage(e));if(e instanceof Error&&e.message==="HOSTED_REVIEW_DISABLED"){setDisabled(true);setTracking(false);setUsage(null)}}
 // A single deliberate review action authorizes both the exact quote and, only
 // if it fits the disclosed maximum, its first dispatch. Recovery is read-only.
 async function doQuote(source:Run,persist=false,dispatch=false){
 if(!transport||lock.current)return;lock.current=true;setBusy(true);setError("");let starting:Run|undefined;try{
 const q=parseReviewQuote(await transport("quote",source.request));if(!alive.current||activeKey.current!==source.request.idempotencyKey)return;
 const updated={...source,quote:q,...(q.jobId?{jobId:q.jobId,started:true,preDispatchRejected:false}:{})};updateRun(updated,persist);setQuote(q);setDisabled(false);
 if(q.jobId&&q.jobStatus){const status=await validateReviewJob(await transport("status",{jobId:q.jobId}),source.request);applyJob(status,updated);setTracking(status.status==="reserved");return}
 if(!dispatch||source.started){
  if(source.preDispatchRejected&&q.status==="new"&&!q.jobId){updateRun({...updated,started:false,preDispatchRejected:false},true);setError("No reservation was created. Review again.");return}
  setError(source.started?"Reservation not confirmed. Check the same request again.":"Review not started.");return
 }
 if(q.expiresAt<=Date.now()){setNow(Date.now());setError("Quote expired before starting. Review again.");return}
 if(q.available<q.cost){setError("No review credits available.");return}
 const started={...updated,started:true};starting=started;updateRun(started,true);setTracking(true);setUsage(null);
 const result=await validateReviewJob(await transport("start",{...started.request,quoteDigest:q.quoteDigest,expiresAt:q.expiresAt}),started.request);
 applyJob(result,started);
 }catch(e){
  // Only the server's precise pre-reservation rejection can arm an explicit
  // same-key status check to allow a new review. Transport errors never can.
  if(starting&&alive.current&&activeKey.current===starting.request.idempotencyKey&&
     failureField(e,"status")===409&&e instanceof Error&&e.message==="QUOTE_EXPIRED_OR_CHANGED")
    updateRun({...starting,preDispatchRejected:true},true);
  fail(e);setTracking(false)
 }finally{lock.current=false;if(alive.current)setBusy(false)}
 }
 function prepare(){
 if(!owner||!transport||!lens.valid||busy||lock.current||run||capability!==true||disabled)return;
 const job=lens.job();
 const request:ReviewRequest={target,consent:true,idempotencyKey:crypto.randomUUID(),...(job&&{job})};
 const next={request};updateRun(next);void doQuote(next,false,true)
 }
 async function cancel(){if(!transport||!run?.jobId||terminal||cancelLock.current)return;cancelLock.current=true;try{const next=await validateReviewJob(await transport("cancel",{jobId:run.jobId}),run.request);applyJob(next,run)}catch(e){fail(e)}finally{cancelLock.current=false}}
 // After explicit start or resume, lookup the same idempotency key until
 // the server exposes a job ID. This never starts another provider request.
 useEffect(()=>{if(!enabled||!tracking||!transport||!run||terminal)return;let stopped=false;let timer:ReturnType<typeof setTimeout>;const source=run;
 const poll=async()=>{try{let jobId=source.jobId;
 if(!jobId){const q=parseReviewQuote(await transport("quote",source.request));if(stopped||activeKey.current!==source.request.idempotencyKey)return;jobId=q.jobId;if(jobId)updateRun({...source,jobId},true)}
 if(jobId){const next=await validateReviewJob(await transport("status",{jobId}),source.request);if(stopped)return;applyJob(next,{...source,jobId});if(next.status!=="reserved")return}
 if(!stopped)timer=setTimeout(poll,2500)
 }catch(e){if(!stopped){fail(e);setTracking(false)}}};
 timer=setTimeout(poll,2500);return()=>{stopped=true;clearTimeout(timer)}
 },[enabled,tracking,run?.jobId,run?.request.idempotencyKey,terminal,transport]);
 async function fetchUsage(){if(!transport||busy||capability!==true||disabled)return;setBusy(true);setError("");try{const next=parseReviewUsage(await transport("usage",{}));if(alive.current){setUsage(next);setDisabled(false)}}catch(e){fail(e)}finally{if(alive.current)setBusy(false)}}
 function clear(){if(busy||job?.status==="reserved"||run?.started&&!terminal)return;updateRun(null,true);setQuote(null);setJob(null);setTracking(false);setError("")}
 const {isBound,currentHash}=useReviewBinding(draft,dirty||!job?.result);
 const exact=!!job?.result&&isBound(job.result);
 const readout=job?.status==="committed"&&job.result?<OwnerReviewReadout owner={owner} transport={transport} draft={draft} dirty={dirty} review={{source:"hosted",id:job.jobId}} active={enabled} state="complete" result={job.result} currentRevision={{id:exact?draft.id+":"+draft.revision:"current-unsaved",hash:exact?currentHash??"":""}} source="hosted" receipt={run?.quote?.cost===0?"cached":"hosted-credit"} onEvidence={id=>selectBlock(id.split(":")[0])}/>:<ReviewReadout matchRequested={run?!!run.request.job:lens.hasJob} state={tracking?"pending":"unavailable"} status={tracking?"Evaluating saved revision":disabled?"Unavailable":"Not reviewed"}/>;
 const ready=lens.valid;
 const footer=!owner?<Button type="button" onClick={signIn} disabled={!signIn}>Sign in for daily reviews</Button>:run&&!terminal?<>
 {run.jobId&&job?.status==="reserved"?<Button type="button" variant="outline" onClick={()=>void cancel()}>Cancel review</Button>:null}
 {!tracking&&!busy&&run.started?<Button type="button" onClick={()=>void doQuote(run,true)}>Check review status</Button>:!tracking&&!busy&&!run.started?<Button type="button" variant="outline" onClick={clear}>Back to review</Button>:<Button type="button" disabled>Checking review…</Button>}</>:terminal?<Button type="button" variant="outline" onClick={clear}>New review</Button>:<div className="job-review-footer"><p id={disclosure} className="job-review-note">Review sends visible résumé evidence{lens.hasJob?" and selected job text":""} to Jev. A verified review uses at most 1 credit; results stay private.{dirty?` Last saved r${draft.revision} only; unsaved edits are not included.`:""}</p><Button type="button" aria-describedby={disclosure} disabled={capability!==true||disabled||!ready||busy||!transport} onClick={prepare}>{capability===null?"Checking availability…":capability===false||disabled?"Review unavailable":dirty?`Review saved r${draft.revision} · up to 1 credit`:"Review · up to 1 credit"}</Button></div>;
 const content=<>
 {readout}
 {!owner?<p className="job-review-note">Sign in for five free reviews per day.</p>:<>
 <div className="job-review-section-heading"><strong>Jev review</strong><Button type="button" variant="ghost" size="sm" disabled={busy||capability!==true||disabled} onClick={()=>void fetchUsage()}>Check credits</Button></div>
 {usage?<ReviewCreditReadout kind="account" available={usage.balance.available} resetAt={usage.resetAt} now={now}/>:quote&&!run?.started?<ReviewCreditReadout kind="account" available={quote.available} resetAt={quote.resetAt} now={now}/>:<p className="job-review-note">5 free reviews per day.</p>}
 {run?<div className="job-review-fields"><Badge variant="outline">Saved r{run.request.target.revision} · {run.request.job?"Quality + job match":"Quality"}</Badge>{quote&&!terminal&&<p role="status">Quoted cost: {quote.cost} {quote.cost===1?"credit":"credits"}. {quote.expiresAt<=now?"Quote expired. Back to review.":"Only a verified completed review uses a credit."}</p>}
 {job?.result&&!exact&&<p className="job-review-note">This review belongs to a different saved revision; evidence jumps are unavailable.</p>}
 {job?.status==="released"&&<p role="status">Review released ({job.releaseReason??"not completed"}). No credit committed for this request.</p>}
</div>:
 <div className="job-review-fields">
 <ReviewLensFields setup={lens} disabled={busy}/>
 </div>}
 {error&&<p role="alert" className="job-review-note">{error}</p>}

 </>}
 </>;
 return {footer,content};
}
