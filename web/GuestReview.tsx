import { Button } from "@unownone/destiny";
import { useEffect, useId, useRef, useState } from "react";
import type { ResumeDraft } from "../packages/domain/types.ts";
import { ReviewLensFields, useReviewLensSetup } from "./ReviewLensFields.tsx";
import { guestPost, guestQuote, guestRequest, guestUsage, parseGuestJob, type GuestJob, type GuestQuote, type GuestRequest } from "./guest-review-api.ts";
import { failureField } from "./api-contract.ts";
import { ReviewCreditReadout, ReviewReadout } from "./ReviewReadout.tsx";

type Props={draft:ResumeDraft;dirty:boolean;selectBlock:(id:string)=>void;signIn?:()=>void};
type Run={request:GuestRequest;quote:GuestQuote;started:boolean;signature:string;preDispatchRejected?:boolean};
const messages:Record<string,string>={
 HOSTED_REVIEW_DISABLED:"Guest reviews are currently unavailable.",
 GUEST_TRIAL_RATE_LIMIT:"A trial has already been issued on this network today.",
 GUEST_TRIAL_REQUIRED:"Guest trial unavailable. Sign in for daily reviews.",
 QUOTE_EXPIRED_OR_CHANGED:"This quote changed or expired before starting. Review again.",
 INVALID_INPUT:"Check the draft and shorten the job description before trying again.",
 INSUFFICIENT_CREDITS:"No guest trial is available.",
};
export function GuestReview({draft,dirty,selectBlock,signIn}:Props){
 const lens=useReviewLensSetup(),disclosure=useId();
 const signature=JSON.stringify([draft.id,draft.revision,draft.children,lens.text,lens.criteria,[...lens.selected].sort()]);
 const [run,setRun]=useState<Run>(),[job,setJob]=useState<GuestJob>();
 const [available,setAvailable]=useState<number>(),[reserved,setReserved]=useState(false);
 const [busy,setBusy]=useState(false),[error,setError]=useState("");
 const lock=useRef(false),checkLock=useRef(false),generation=useRef(0),alive=useRef(true);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;generation.current++}},[]);
 const terminal=job&&job.status!=="reserved",pending=run?.started&&!terminal,exact=run?.signature===signature;
 function fail(reason:unknown){
  if(!alive.current)return;
  const key=reason instanceof Error?reason.message:"";
  setError(Object.hasOwn(messages,key)?messages[key]:"Could not verify the review. Check its status without starting again.");
 }
 function settle(next:GuestJob){setJob(next);setAvailable(next.balance.available);setReserved(!!next.balance.reserved);}
 async function review(){
  if(run||lock.current||!lens.valid)return;
  lock.current=true;setBusy(true);setError("");
  const token=++generation.current;let starting:Run|undefined;
  try{
   // Only this explicit user action creates the trial cookie, sends visible
   // material for a quote and (if valid) dispatches. Never auto-start/retry.
   const request=guestRequest(draft.children,lens.job());
   const session=guestUsage.parse(await guestPost("session",{consent:true}));
   if(!alive.current||token!==generation.current)return;
   setAvailable(session.balance.available);setReserved(!!session.balance.reserved);
   const q=guestQuote.parse(await guestPost("quote",request));
   if(!alive.current||token!==generation.current)return;
   setAvailable(q.available);
   const source={request,quote:q,started:!!q.jobId,signature};
   setRun(source);
   if(q.jobId){settle(await parseGuestJob(await guestPost("status",{jobId:q.jobId}),request,q.jobId));return}
   if(q.expiresAt<=Date.now()){fail(Error("QUOTE_EXPIRED_OR_CHANGED"));return}
   if(q.available<q.cost){fail(Error("INSUFFICIENT_CREDITS"));return}
   starting={...source,started:true};setRun(starting);
   const next=await parseGuestJob(await guestPost("start",{...request,expiresAt:q.expiresAt,quoteDigest:q.quoteDigest}),request,q.jobId);
   if(alive.current&&token===generation.current){if(next.status!=="reserved")generation.current++;settle(next);setError("")}
  }catch(reason){
   if(token===generation.current){
    if(starting&&alive.current&&failureField(reason,"status")===409&&reason instanceof Error&&reason.message==="QUOTE_EXPIRED_OR_CHANGED")
     setRun({...starting,preDispatchRejected:true});
    fail(reason);
   }
  }
  finally{lock.current=false;if(alive.current)setBusy(false)}
 }
 // A lost response never authorizes a second dispatch. Look up the exact
 // original idempotency key; if absent, report an unconfirmed reservation.
 async function check(cancel:boolean){
  if(!run||checkLock.current)return;
  checkLock.current=true;setError("");
  const token=generation.current;
  try{
   let id=job?.jobId??run.quote.jobId;
   if(!id){
    const q=guestQuote.parse(await guestPost("quote",run.request));
    if(!alive.current||token!==generation.current)return;
    if(run.preDispatchRejected&&q.status==="new"&&!q.jobId){
     setRun({...run,quote:q,started:false,preDispatchRejected:false});
     setError("No reservation was created. Review again.");return;
    }
    id=q.jobId;
   }
   if(!alive.current||token!==generation.current)return;
   if(!id){setError("Reservation not confirmed. Check again shortly.");return}
   const next=await parseGuestJob(await guestPost(cancel?"cancel":"status",{jobId:id}),run.request,id);
   if(!alive.current||token!==generation.current)return;
   if(next.status!=="reserved")generation.current++;
   settle(next);
  }catch(reason){if(token===generation.current)fail(reason)}
  finally{checkLock.current=false}
 }
 function clear(){
  if(busy||pending)return;
  generation.current++;setRun(undefined);setJob(undefined);setError("");
 }
 return <div className="job-review-fields">
  <div className="job-review-section-heading"><strong>Jev review</strong></div>
  {reserved?<p role="status">Trial reserved for a review in progress.</p>:available!==undefined?<ReviewCreditReadout kind="guest" available={available} resetAt={null} now={Date.now()} onSignIn={signIn}/>:<p className="job-review-note">One free guest review.</p>}
  {job?.result?<ReviewReadout state="complete" result={job.result} source="hosted" receipt={run?.quote.cost===0?"cached":"guest-trial"} currentRevision={{id:exact?job.result.revisionId:"changed",hash:exact?job.result.resumeRevisionHash:""}} onEvidence={id=>selectBlock(id.split(":")[0])}/>:<ReviewReadout matchRequested={run?!!run.request.job:lens.hasJob} state={pending?"pending":"unavailable"} status={pending?"Checking guest review":job?.resultUnavailable?"Result expired":job?.status==="released"?"Trial released":"Not reviewed"}/>}
  {!run&&<>
   <ReviewLensFields setup={lens} disabled={busy}/>
   <p id={disclosure} className="job-review-note">Review sends visible draft evidence{dirty?" (including unsaved edits)":""}{lens.hasJob?" and selected job text":""} to Jev, creates a 30-day trial cookie and uses your free trial only when verified. Private results are temporary.</p>
   <Button type="button" aria-describedby={disclosure} disabled={busy||!lens.valid||available===0} onClick={()=>void review()}>{busy?"Checking review…":"Review · free trial"}</Button>
  </>}
  {run&&!exact&&<p role="status">This review is for the previous draft snapshot.</p>}
  {error&&<p role="alert" className="job-review-note">{error}</p>}
  {pending&&<><Button type="button" variant="outline" onClick={()=>void check(false)}>Check review status</Button><Button type="button" variant="outline" onClick={()=>void check(true)}>Cancel review</Button></>}
  {run&&!pending&&<Button type="button" variant="ghost" disabled={busy} onClick={clear}>{terminal?"New review":"Back to review"}</Button>}
  {signIn&&available!==0&&<Button type="button" variant="outline" onClick={signIn}>Sign in for daily reviews</Button>}
 </div>;
}
