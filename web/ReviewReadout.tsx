// Presentation boundary for IKR-83. This module has no provider, auth, ledger,
// network or persistence code, and is NOT imported by the production editor.
// Only verified, authorized server results may eventually reach it.
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger, Badge, Button, MetricReadout, UsageDial } from "@unownone/destiny";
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
export type ReviewReadoutState = {state:"pending"|"unavailable";status:string} | {state:"complete";result:ReviewResult;currentRevision:{id:string;hash:string};source:"hosted"|"local"|"fixture";receipt:"hosted-credit"|"guest-trial"|"cached"|"local";ignoredBlocks?:ReadonlySet<string>;onEvidence?:(blockId:string)=>void;onIgnore?:(blockId:string,ignored:boolean)=>void};
function displayDimension(d:DimensionResult){return d.score===undefined?"—":new Intl.NumberFormat("en",{maximumFractionDigits:1}).format(d.score)}
function Score({label,summary,stale}:{label:string;summary:ReviewResult["quality"]|null;stale:boolean}){
  if(summary?.score==null)return <MetricReadout label={label} state="unavailable" status={summary?"Incomplete evidence – no score":"No job description selected"}/>;
  const interval=summary.ambiguityInterval;
  return <MetricReadout label={label} value={summary.score} max={100} status={stale?"Historical revision":interval&&interval.low!==interval.high?`Supported range ${interval.low}–${interval.high}`:undefined} breakdown={{label:"Breakdown",items:summary.dimensions.map(d=>({label:dimensions[d.id]??d.id,value:displayDimension(d),explanation:`${dimensionStates[d.state]} · ${d.weight}% rubric weight. ${d.evidence.length} verified evidence span${d.evidence.length===1?"":"s"}.`}))}}/>;
}
export function ReviewReadout(props:ReviewReadoutState){
 if(props.state!=="complete")return <section aria-label="Review metrics" className="review-score-grid"><MetricReadout label="Resume quality" state={props.state} status={props.status}/><MetricReadout label="Job match" state={props.state} status={props.status}/></section>;
 const {result}=props,stale=result.revisionId!==props.currentRevision.id||result.resumeRevisionHash!==props.currentRevision.hash;
 const receipt={"hosted-credit":"1 credit used","guest-trial":"Free guest trial used",cached:"Cached review · no additional charge",local:"Local review · free"}[props.receipt];
 const evidence=Array.from(new Map([...result.quality.dimensions,...(result.match?.dimensions??[])].flatMap(d=>d.evidence.map(span=>[`${span.blockId}:${span.start}:${span.end}`,span] as const))).values());
 return <section className="stack" aria-label="Review metrics">
   <div className="row wrap"><Badge variant="outline">{props.source==="fixture"?"Synthetic fixture · not an actual review":props.source==="local"?"Local result":"Hosted result"}</Badge><Badge variant="secondary">{receipt}</Badge>{stale&&<Badge variant="outline">Stale · previous revision</Badge>}</div>
   <div className="review-score-grid"><Score label="Resume quality" summary={result.quality} stale={stale}/><Score label="Job match" summary={result.match} stale={stale}/></div>
   <div className="row wrap"><Badge variant={result.criticalRequirementStatus==="gap"?"destructive":"outline"}>{critical[result.criticalRequirementStatus]}</Badge><Badge variant="outline">{result.artifactIntegrity.status==="unverified"?"Export artifact unverified":"Export artifact: "+result.artifactIntegrity.status}</Badge></div>
   <small>Document evidence, not an ATS pass rate or probability of hire. Rubric {result.rubricVersion} · {result.providerId} / {result.modelId}</small>
   <Accordion type="single" collapsible><AccordionItem value="evidence"><AccordionTrigger>Verified evidence ({evidence.length})</AccordionTrigger><AccordionContent>
    {evidence.map(e=><div key={`${e.blockId}:${e.start}:${e.end}`} className="stack"><blockquote>{e.quote}</blockquote>{!stale&&props.onEvidence&&<Button size="sm" variant="link" onClick={()=>props.onEvidence?.(e.blockId)}>Go to block</Button>}
    {props.onIgnore&&<Button size="sm" variant="ghost" onClick={()=>props.onIgnore?.(e.blockId,!props.ignoredBlocks?.has(e.blockId))}>{props.ignoredBlocks?.has(e.blockId)?"Restore feedback":"Ignore feedback"}</Button>}</div>)}
    {stale&&<small>Evidence belongs to the reviewed revision. Open that revision to locate it.</small>}
   </AccordionContent></AccordionItem></Accordion>
 </section>;
}
export function ReviewCreditReadout({kind,available,resetAt,now,onSignIn}:{kind:"account"|"guest";available:number;resetAt:number|null;now:number;onSignIn?:()=>void}){
 const max=kind==="account"?5:1;
 const valid=Number.isSafeInteger(available)&&available>=0&&available<=max;
 if(!valid)return <p role="status">Credit balance unavailable.</p>;
 const seconds=resetAt===null?null:Math.max(0,Math.ceil((resetAt-now)/1000));
 return <section className="stack" aria-label="Review credits"><UsageDial label={kind==="guest"?"Guest trial":"Credits remaining"} value={available} max={max}/><p>{available}/{max} {kind==="guest"?"trial reviews left":"credits left"}</p>
 {kind==="guest"&&available===0&&<><p>Free trial used. Sign in for five free reviews each day.</p>{onSignIn&&<Button onClick={onSignIn}>Sign in and keep draft</Button>}</>}
 {kind==="account"&&seconds!==null&&<p>{seconds===0?"Refreshing balance…":`Refreshes at ${new Date(resetAt!).toLocaleTimeString([], {hour:"numeric",minute:"2-digit"})} local time · ${Math.floor(seconds/3600)}h ${Math.floor(seconds%3600/60)}m`}</p>}
 <small>Cached and free local checks do not use credits.</small></section>;
}
export function ReviewComparison({first,second}:{first:ReviewResult;second:ReviewResult}){
 const sameRubric=first.rubricVersion===second.rubricVersion&&first.providerId===second.providerId&&first.modelId===second.modelId;
 const sameLens=Boolean(first.jdLensHash)&&first.jdLensHash===second.jdLensHash;
 const metric=(label:string,a:number|null|undefined,b:number|null|undefined,comparable:boolean)=><div className="row wrap"><strong>{label}</strong><Badge variant="outline">{a??"—"} → {b??"—"}</Badge><span>{!comparable?"Different context · no delta":a==null||b==null?"Incomplete":`Change ${b-a>=0?"+":""}${b-a}`}</span></div>;
 return <section className="stack" aria-label="Compare reviews"><small>{first.revisionId} → {second.revisionId}</small>{metric("Resume quality",first.quality.score,second.quality.score,sameRubric)}{metric("Job match",first.match?.score,second.match?.score,sameRubric&&sameLens)}</section>;
}
