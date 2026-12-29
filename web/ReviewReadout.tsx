import {ReviewTags,type TagAccount} from "./ReviewTags.tsx";
// Presentation boundary for IKR-83. This module has no provider, auth, ledger,
// network or persistence code. Only verified, authorized server results or
// explicitly labeled development fixtures may reach it.
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger, Badge, Button, MetricReadout, UsageDial } from "@unownone/destiny";
import { reviewSuggestions,type Suggestion } from "../packages/review/suggestions.ts";
import { useState,useRef } from "react";
import { evidenceKey,type EvidenceLocation } from "../packages/review/evidence-identity.ts";
import "./review-readout.css";
import type { ReviewResult, DimensionResult } from "../server/review-engine.ts";

const dimensions: Record<string,string> = {
  evidence_and_outcomes:"Impact & evidence", clarity_and_prioritization:"Clarity",
  structure_and_coherence:"Structure", internal_consistency_and_completeness:"Readability & consistency",
  mandatory_requirements:"Requirements", core_responsibilities:"Responsibilities",
  level_and_scope_alignment:"Level & scope", preferred_differentiators:"Nice to have",
};
const dimensionStates: Record<DimensionResult["state"],string> = {
  complete:"Evaluated", not_applicable:"Not applicable", not_evidenced:"Not evidenced",
  demonstrated_below_minimum:"Below stated requirement", ambiguous:"Ambiguous evidence",
  contradictory:"Conflicting evidence", input_incomplete:"Incomplete input", provider_failed:"Evaluation failed",
};
const critical: Record<ReviewResult["criticalRequirementStatus"],string>={clear:"No confirmed critical gap",gap:"Confirmed critical gap",unresolved:"Mandatory evidence unresolved",not_evaluable:"Critical requirements not evaluated",none_declared:"No mandatory criteria declared"};
export type ReviewReadoutState = {state:"pending"|"unavailable";status:string;matchRequested?:boolean} | {state:"complete";result:ReviewResult;currentRevision:{id:string;hash:string};source:"hosted"|"local"|"fixture";receipt:"hosted-credit"|"guest-trial"|"cached"|"local";tagAccount?:TagAccount;dismissedSuggestions?:ReadonlySet<string>;onDismiss?:(s:Suggestion,ignored:boolean)=>void;ignoredEvidence?:ReadonlySet<string>;onEvidence?:(blockId:string)=>void;onIgnore?:(span:EvidenceLocation,ignored:boolean)=>void;feedbackBusy?:boolean;feedbackNote?:string};
function displayDimension(d:DimensionResult){return d.score===undefined?"—":new Intl.NumberFormat("en",{maximumFractionDigits:1}).format(d.score)}
function Score({label,summary,stale}:{label:string;summary:ReviewResult["quality"]|null;stale:boolean}){
  if(summary?.score==null)return <MetricReadout label={label} state="unavailable" status={summary?"Incomplete evidence – no score":"No job description selected"}/>;
  const interval=summary.ambiguityInterval;
  return <MetricReadout label={label} value={summary.score} max={100} status={stale?"Historical revision":interval&&interval.low!==interval.high?`Supported range ${interval.low}–${interval.high}`:undefined} breakdown={{label:"Breakdown",items:summary.dimensions.map(d=>({label:dimensions[d.id]??d.id,value:displayDimension(d),explanation:`${dimensionStates[d.state]} · ${d.weight}% rubric weight. ${d.evidence.length} evidence span${d.evidence.length===1?"":"s"}.`}))}}/>;
}
export function ReviewReadout(props:ReviewReadoutState){
 const article=useRef<HTMLElement>(null);
 const [selectedKey,setSelectedKey]=useState<string|null>(null);
 if(props.state!=="complete")return <section aria-label="Review metrics" className="review-score-grid"><MetricReadout label="Resume quality" state={props.state} status={props.status}/>{props.matchRequested!==false&&<MetricReadout label="Job match" state={props.state} status={props.status}/>}</section>;
 const {result}=props,stale=result.revisionId!==props.currentRevision.id||result.resumeRevisionHash!==props.currentRevision.hash;
 const suggestions=!stale&&props.onEvidence?reviewSuggestions(result):[];
 const receipt={"hosted-credit":"1 credit used","guest-trial":"Free guest trial used",cached:"Cached review · no additional charge",local:"Local review · free"}[props.receipt];
 const evidence=Array.from(new Map([...result.quality.dimensions,...(result.match?.dimensions??[])].flatMap(d=>d.evidence.map(span=>[evidenceKey(span),span] as const))).values());
 const keyOf=evidenceKey;
 const selected=evidence.find(e=>keyOf(e)===selectedKey)??evidence[0];
 const evidenceDimensions=selected?[...result.quality.dimensions,...(result.match?.dimensions??[])].filter(d=>d.evidence.some(e=>keyOf(e)===keyOf(selected))).map(d=>dimensions[d.id]??d.id):[];
 return <section className="review-hosted-result" aria-label="Review metrics">
   <div className="row wrap"><Badge variant="outline">{props.source==="fixture"?"Synthetic fixture · not an actual review":props.source==="local"?"Local result":"Hosted result"}</Badge><Badge variant="secondary">{receipt}</Badge>{stale&&<Badge variant="outline">Stale · previous revision</Badge>}</div>
   <div className="review-score-grid"><Score label="Resume quality" summary={result.quality} stale={stale}/>{result.match&&<Score label="Job match" summary={result.match} stale={stale}/>}</div>
   <div className="row wrap">{result.match&&<Badge variant={result.criticalRequirementStatus==="gap"?"destructive":"outline"}>{critical[result.criticalRequirementStatus]}</Badge>}<Badge variant="outline">{result.artifactIntegrity.status==="unverified"?"Export artifact unverified":"Export artifact: "+result.artifactIntegrity.status}</Badge></div>
   <small className="review-result-note">Evidence, not hiring odds · Rubric {result.rubricVersion} · {result.modelId}</small>
   {suggestions.length>0&&<Accordion type="single" collapsible><AccordionItem value="suggestions">
     <AccordionTrigger>Suggestions ({suggestions.length})</AccordionTrigger>
     <AccordionContent><ul className="review-suggestions">{suggestions.map(s=>{
       const dismissed=!!props.dismissedSuggestions?.has(s.id);
       const index=evidence.findIndex(e=>keyOf(e)===keyOf(s.span));
       return <li key={s.id}>
         {dismissed?<small>Dismissed · {dimensions[s.dimension]}</small>:<>
           <strong>{s.title}</strong>
           <small>{dimensions[s.dimension]} · Evidence {index+1}</small>
         </>}
         <div className="row wrap">
           {!dismissed&&<Button type="button" size="sm" variant="outline" onClick={()=>{
             setSelectedKey(keyOf(s.span)); article.current?.focus();
           }}>View evidence</Button>}
           {props.onDismiss&&<Button type="button" size="sm" variant="ghost" disabled={props.feedbackBusy} onClick={()=>props.onDismiss?.(s,!dismissed)}>{dismissed?"Restore suggestion":"Dismiss suggestion"}</Button>}
         </div>
       </li>;
     })}</ul></AccordionContent>
   </AccordionItem></Accordion>}
   {!stale&&props.onEvidence&&<ReviewTags result={result} account={props.tagAccount}/>}
   <Accordion type="single" collapsible><AccordionItem value="evidence"><AccordionTrigger>{props.source==="local"?"Imported evidence":"Verified evidence"} ({evidence.length})</AccordionTrigger><AccordionContent>
     <ul className="review-evidence-list">{evidence.map((e,i)=><li key={keyOf(e)}><Button type="button" variant="ghost" size="sm" className="review-evidence-choice" aria-pressed={selected&&keyOf(e)===keyOf(selected)} onClick={()=>setSelectedKey(keyOf(e))}>{i+1}. {e.quote.length>72?e.quote.slice(0,72)+"…":e.quote}{props.ignoredEvidence?.has(keyOf(e))&&<Badge variant="secondary">Ignored</Badge>}</Button></li>)}</ul>
   </AccordionContent></AccordionItem></Accordion>
   {selected&&<article ref={article} tabIndex={-1} className="review-evidence-selected" aria-label={props.source==="local"?"Selected imported evidence":"Selected verified evidence"}>
     <small>{evidenceDimensions.slice(0,2).join(" · ")}{evidenceDimensions.length>2?" +"+(evidenceDimensions.length-2):""}</small>
     <blockquote>{selected.quote}</blockquote>
     <div className="review-evidence-actions">
       {!stale&&props.onEvidence&&<Button size="sm" variant="outline" onClick={()=>props.onEvidence?.(selected.blockId)}>Go to block</Button>}
       {!stale&&props.onIgnore&&<Button size="sm" variant="ghost" disabled={props.feedbackBusy} onClick={()=>props.onIgnore?.(selected,!props.ignoredEvidence?.has(keyOf(selected)))}>{props.ignoredEvidence?.has(keyOf(selected))?"Restore evidence":"Ignore evidence"}</Button>}
     </div>
     {props.feedbackNote&&<small role="status" className="review-result-note">{props.feedbackNote}</small>}
     {stale&&<small className="review-result-note">Evidence belongs to the reviewed revision. Open that revision to locate it.</small>}
   </article>}
   {!selected&&<p className="review-result-note">No evidence spans were returned.</p>}
 </section>;
}
export function ReviewCreditReadout({kind,available,resetAt,now,onSignIn}:{kind:"account"|"guest";available:number;resetAt:number|null;now:number;onSignIn?:()=>void}){
 const max=kind==="account"?5:1;
 const valid=Number.isSafeInteger(available)&&available>=0&&available<=max;
 if(!valid)return <p role="status">Credit balance unavailable.</p>;
 const seconds=resetAt===null?null:Math.max(0,Math.ceil((resetAt-now)/1000));
 return <section className="review-credit-summary" aria-label="Review credits"><div className="review-credit-inline"><UsageDial label={kind==="guest"?"Guest trial":"Credits remaining"} value={available} max={max}/><div><strong>{available}/{max} {kind==="guest"?"trial reviews left":"credits left"}</strong>
 {kind==="account"&&seconds!==null&&<small className="review-result-note">{seconds===0?"Refresh due · check credits":`Resets in ${Math.floor(seconds/3600)}h ${Math.floor(seconds%3600/60)}m`}</small>}</div></div>
 {kind==="guest"&&available===0&&<><small>Free trial used. Sign in for five free reviews each day.</small>{onSignIn&&<Button onClick={onSignIn}>Sign in and keep draft</Button>}</>}
 </section>;
}
export function ReviewComparison({first,second}:{first:ReviewResult;second:ReviewResult}){
 const sameRubric=first.rubricVersion===second.rubricVersion&&first.parserVersion===second.parserVersion&&first.providerId===second.providerId&&first.modelId===second.modelId&&("promptVersion" in first?first.promptVersion:undefined)===("promptVersion" in second?second.promptVersion:undefined);
 const sameLens=Boolean(first.jdLensHash)&&first.jdLensHash===second.jdLensHash;
 const metric=(label:string,a:number|null|undefined,b:number|null|undefined,comparable:boolean)=><div className="row wrap"><strong>{label}</strong><Badge variant="outline">{a??"—"} → {b??"—"}</Badge><span>{!comparable?"Different context · no delta":a==null||b==null?"Incomplete":`Change ${b-a>=0?"+":""}${b-a}`}</span></div>;
 return <section className="stack" aria-label="Compare reviews"><small>{first.revisionId} → {second.revisionId}</small>{metric("Resume quality",first.quality.score,second.quality.score,sameRubric)}{metric("Job match",first.match?.score,second.match?.score,sameRubric&&sameLens)}</section>;
}
