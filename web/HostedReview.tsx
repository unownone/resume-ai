import { useReviewBinding } from "./review-binding.ts";
import { Badge, Button, Checkbox, Label, NativeSelect, NativeSelectOption, Textarea, Accordion, AccordionItem, AccordionTrigger, AccordionContent } from "@unownone/destiny";
import { useEffect, useId, useRef, useState } from "react";
import type { ResumeDraft } from "../packages/domain/types.ts";
import { ReviewCreditReadout, ReviewReadout } from "./ReviewReadout.tsx";
import { failureField } from "./api-contract.ts";
import { validateReviewJob, parseReviewQuote, parseReviewUsage, proposeReviewCriteria, reviewDimensions, type ReviewCriterion, type ReviewDimension, type ReviewJob, type ReviewQuote, type ReviewRequest, type ReviewTransport, type ReviewUsage } from "./hosted-review-api.ts";

type Run={request:ReviewRequest;quote?:ReviewQuote;jobId?:string;started?:boolean};
const key=(owner:string,id:string)=>"resume-hosted-review:"+owner+":"+id;
function restore(owner:string|null,id:string):Run|null{if(!owner)return null;try{const r=JSON.parse(sessionStorage.getItem(key(owner,id))??"null") as Run|null;return r?.request?.target.id===id&&r.request.consent===true&&typeof r.request.idempotencyKey==="string"?r:null;}catch{return null}}
function keep(owner:string|null,id:string,run:Run|null){if(!owner)return;try{if(run)sessionStorage.setItem(key(owner,id),JSON.stringify(run));else sessionStorage.removeItem(key(owner,id));}catch{/* local session unavailable: active request still tracked in memory */}}
const errorMessage=(e:unknown)=>{
 const msg=e instanceof Error?e.message:"";const status=failureField(e,"status");
 if(msg==="HOSTED_REVIEW_DISABLED")return "Hosted Jev reviews are not available yet. No new evaluation was started by this request.";
 if(status===401)return "Sign in again to continue this review.";
 if(msg==="QUOTE_EXPIRED_OR_CHANGED")return "The quote changed or expired. Refresh the quote before continuing.";
 if(msg==="IDEMPOTENCY_CONFLICT")return "This request conflicts with an existing review. Resume the original request instead of starting again.";
 if(msg==="INVALID_INPUT")return "The saved revision or confirmed criteria exceed the service limits or cannot be safely evaluated.";
 if(msg==="INSUFFICIENT_CREDITS"||status===429)return "No hosted credits available. Check the balance and next refresh.";
 if(status===503)return "Hosted review is currently unavailable. Check the status of an existing request before retrying.";
 return "Could not verify the review state. Continue the same request to check its status.";
};
export function useHostedReview({draft,dirty,owner,transport,enabled,signIn,selectBlock}:{draft:ResumeDraft;dirty:boolean;owner:string|null;transport?:ReviewTransport;enabled:boolean;signIn?:()=>void;selectBlock:(id:string)=>void}){
 const input=useId(),[jobMode,setJobMode]=useState(false),[jd,setJd]=useState(""),[criteria,setCriteria]=useState<ReviewCriterion[]>([]),[selected,setSelected]=useState<Set<string>>(new Set()),[savedAccepted,setSavedAccepted]=useState(false),[consent,setConsent]=useState(false);
 const [run,setRun]=useState<Run|null>(()=>restore(owner,draft.id)),[quote,setQuote]=useState<ReviewQuote|null>(null),[job,setJob]=useState<ReviewJob|null>(null),[usage,setUsage]=useState<ReviewUsage|null>(null);
 const [busy,setBusy]=useState(false),[tracking,setTracking]=useState(false),[error,setError]=useState(""),[disabled,setDisabled]=useState(false),[ignored,setIgnored]=useState<Set<string>>(new Set());
 const lock=useRef(false),cancelLock=useRef(false),alive=useRef(true),terminalIds=useRef(new Set<string>()),activeKey=useRef(run?.request.idempotencyKey);const [now,setNow]=useState(Date.now());
 useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[]);
 useEffect(()=>{if(!enabled||!usage&&!job&&!quote)return;const id=setInterval(()=>setNow(Date.now()),30_000);return()=>clearInterval(id)},[enabled,usage,job,quote]);
 useEffect(()=>{setSavedAccepted(false);setConsent(false)},[draft.revision,dirty]);
 const target={id:draft.id,revision:draft.revision};
 const terminal=job?.status==="committed"||job?.status==="released";
 const [setup,setSetup]=useState(false);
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
 async function doQuote(source:Run,persist=false){
 if(!transport||lock.current)return;lock.current=true;setBusy(true);setError("");try{
 const q=parseReviewQuote(await transport("quote",source.request));if(!alive.current||activeKey.current!==source.request.idempotencyKey)return;
 const updated={...source,quote:q,...(q.jobId?{jobId:q.jobId}:{started:false})};updateRun(updated,persist);setQuote(q);setDisabled(false);
 if(q.jobId&&q.jobStatus){const status=await validateReviewJob(await transport("status",{jobId:q.jobId}),source.request);applyJob(status,updated);setTracking(status.status==="reserved")}
 }catch(e){fail(e)}finally{lock.current=false;if(alive.current)setBusy(false)}
 }
 function prepare(){
 if(!owner||!transport||!consent||(dirty&&!savedAccepted)||busy)return;
 if(jobMode&&(!selected.size||selected.size>32))return;
 const request:ReviewRequest={target,consent:true,idempotencyKey:crypto.randomUUID(),...(jobMode?{job:{confirmed:true,text:jd,criteria:criteria.filter(c=>selected.has(c.id))}}:{})};
 const next={request};updateRun(next);void doQuote(next)
 }
 async function start(){
 if(!transport||!run||!quote||lock.current)return;
 if(quote.expiresAt<=Date.now()){setNow(Date.now());setError("Quote expired. Refresh before starting.");return}
 if(quote.available<quote.cost)return;
 const source={...run,quote,started:true};updateRun(source,true);lock.current=true;setBusy(true);setTracking(true);setUsage(null);setError("");
 try{const result=await validateReviewJob(await transport("start",{...source.request,quoteDigest:quote.quoteDigest,expiresAt:quote.expiresAt}),source.request);applyJob(result,source)}
 catch(e){fail(e);setTracking(false)}finally{lock.current=false;if(alive.current)setBusy(false)}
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
 async function fetchUsage(){if(!transport||busy)return;setBusy(true);setError("");try{const next=parseReviewUsage(await transport("usage",{}));if(alive.current){setUsage(next);setDisabled(false)}}catch(e){fail(e)}finally{if(alive.current)setBusy(false)}}
 function clear(){if(busy||job?.status==="reserved"||run?.started&&!terminal)return;updateRun(null,true);setQuote(null);setJob(null);setTracking(false);setConsent(false);setSavedAccepted(false);setError("");setIgnored(new Set())}
 const {isBound,currentHash}=useReviewBinding(draft,dirty||!job?.result);
 const exact=!!job?.result&&isBound(job.result);
 const readout=job?.status==="committed"&&job.result?<ReviewReadout state="complete" result={job.result} currentRevision={{id:exact?draft.id+":"+draft.revision:"current-unsaved",hash:exact?currentHash??"":""}} source="hosted" receipt={run?.quote?.cost===0?"cached":"hosted-credit"} ignoredBlocks={ignored} onIgnore={(id,ignore)=>setIgnored(prev=>{const next=new Set(prev);if(ignore)next.add(id);else next.delete(id);return next})} onEvidence={id=>selectBlock(id.split(":")[0])}/>:<ReviewReadout state={tracking?"pending":"unavailable"} status={tracking?"Evaluating saved revision":disabled?"Unavailable":"Not reviewed"}/>;
 const ready=consent&&(!dirty||savedAccepted)&&(!jobMode||selected.size>0&&selected.size<=32);
 const footer=!owner?<Button type="button" onClick={signIn} disabled={!signIn}>Sign in for hosted reviews</Button>:run&&!terminal?<>
 {run.jobId&&job?.status==="reserved"?<Button type="button" variant="outline" onClick={()=>void cancel()}>Cancel review</Button>:null}
 {quote&&!run.started&&(!job||job.status==="reserved")&&!tracking&&!busy&&quote.expiresAt>now?<Button type="button" disabled={quote.available<quote.cost} onClick={()=>void start()}>{quote.cost===0?"Continue · 0 credits":"Start review · 1 credit"}</Button>:!tracking&&!busy?<Button type="button" onClick={()=>void doQuote(run,true)}>Resume / refresh quote</Button>:<Button type="button" disabled>Checking review…</Button>}</>:terminal?<Button type="button" variant="outline" onClick={clear}>New hosted review</Button>:<Button type="button" disabled={!ready||busy} onClick={prepare}>Get review quote</Button>;
 const content=<>
 {readout}
 {!owner?<p className="job-review-note">Hosted reviews require a signed-in account. Guest hosted trials are not enabled; local evidence checks are free.</p>:<>
 <div className="job-review-section-heading"><strong>Hosted Jev review</strong><Button type="button" variant="ghost" size="sm" disabled={busy} onClick={()=>void fetchUsage()}>Check credits</Button></div>
 {usage?<ReviewCreditReadout kind="account" available={usage.balance.available} resetAt={usage.resetAt} now={now}/>:quote&&!run?.started?<ReviewCreditReadout kind="account" available={quote.available} resetAt={quote.resetAt} now={now}/>:<p className="job-review-note">Credit balance not loaded or awaiting settlement.</p>}
 {run?<div className="job-review-fields"><Badge variant="outline">Saved r{run.request.target.revision} · {run.request.job?"Quality + job match":"Quality"}</Badge>{quote&&<p role="status">Quoted cost: {quote.cost} {quote.cost===1?"credit":"credits"}. {quote.expiresAt<=now?"Quote expired. Refresh before starting.":"Only a verified completed review uses a credit."}</p>}
 {!exact&&<p className="job-review-note">This review belongs to a different saved revision; evidence jumps are unavailable.</p>}
 {job?.status==="released"&&<p role="status">Review released ({job.releaseReason??"not completed"}). No credit committed for this request.</p>}
 {!job&&!busy&&!tracking&&!run.started&&<Button type="button" variant="ghost" size="sm" onClick={clear}>Discard this request</Button>}</div>:
 <div className="job-review-fields">
 <Label className="job-review-criterion"><Checkbox checked={jobMode} onCheckedChange={v=>{setJobMode(v===true);setConsent(false)}}/>Include job match</Label>
 {jobMode&&<><Label htmlFor={input}>Job description</Label><Textarea id={input} rows={4} maxLength={50000} value={jd} onChange={e=>{setJd(e.currentTarget.value);setCriteria([]);setSelected(new Set());setConsent(false);setSetup(false)}}/>
 <Button type="button" variant="outline" disabled={!jd.trim()} onClick={()=>{setCriteria(proposeReviewCriteria(jd));setSelected(new Set());setSetup(true);setConsent(false)}}>Find source criteria</Button>
 {setup&&<><p role="status">{selected.size} selected (maximum 32). Confirm exact job text and dimension.</p><Accordion type="single" collapsible><AccordionItem value="criteria"><AccordionTrigger>Review source criteria · {criteria.length}</AccordionTrigger><AccordionContent><div className="job-review-criteria">{criteria.map(c=><div className="job-review-hosted-criterion" key={c.id}><Label className="job-review-criterion"><Checkbox checked={selected.has(c.id)} onCheckedChange={v=>{setSelected(prev=>{const n=new Set(prev);if(v===true)n.add(c.id);else n.delete(c.id);return n});setConsent(false)}}/>{jd.slice(c.start,c.end)}</Label><NativeSelect aria-label="Criterion dimension" value={c.dimension} onChange={e=>{const v=e.currentTarget.value;setCriteria(prev=>prev.map(row=>row.id===c.id?{...row,dimension:v as ReviewDimension}:row));setConsent(false)}}>{Object.entries(reviewDimensions).map(([id,label])=><NativeSelectOption value={id} key={id}>{label}</NativeSelectOption>)}</NativeSelect></div>)}</div></AccordionContent></AccordionItem></Accordion></>}
 </>}
 {dirty&&<Label className="job-review-criterion"><Checkbox checked={savedAccepted} onCheckedChange={v=>{setSavedAccepted(v===true);setConsent(false)}}/>Review last saved r{draft.revision}, not unsaved edits. Close and save first to review edits.</Label>}
 <Label className="job-review-criterion"><Checkbox checked={consent} onCheckedChange={v=>setConsent(v===true)}/>I consent to sending saved résumé evidence and confirmed job text, if any, to the hosted Jev evaluator. Completed results are stored privately in my account.</Label>
 </div>}
 {error&&<p role="alert" className="job-review-note">{error}</p>}
 {!run&&<small className="job-review-note">Your review is private. Nothing is published or changed. The hosted service is currently gated.</small>}
 </>}
 </>;
 return {footer,content};
}
