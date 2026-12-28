// Development-only fictional fixture; not included in the Vite production entrypoint.
import "@unownone/destiny/style.css";
import { evidenceKey } from "../packages/review/evidence-identity.ts";
import { Button } from "@unownone/destiny";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { ReviewReadout, ReviewCreditReadout, ReviewComparison } from "./ReviewReadout.tsx";
import { reviewResume, type ReviewInput, type CriterionJudge } from "../server/review-engine.ts";
const input:ReviewInput={revision:{id:"fictional-revision-1",hash:"synthetic:rev1",blocks:[{id:"sample",section:"Experience",text:"Built a reporting tool that reduced cycle time by 20%.",visible:true}]},job:{hash:"synthetic:jd",criteria:[{id:"required-reporting",text:"Own reporting workflows",dimension:"mandatory_requirements",mandatory:true}]}};
const span={blockId:"sample",start:0,end:5,quote:"Built"};
const judge:CriterionJudge={evaluateQuality:async()=>({providerId:"fixture",modelId:"fixture-v1",quality:[{id:"evidence_and_outcomes",rating:3,evidence:[span]},{id:"clarity_and_prioritization",rating:4,evidence:[span]},{id:"structure_and_coherence",rating:2,evidence:[span]},{id:"internal_consistency_and_completeness",rating:3,evidence:[span]}]}),evaluateMatch:async()=>({providerId:"fixture",modelId:"fixture-v1",match:[{id:"required-reporting",rating:2,evidence:[span]}]})};
const result=await reviewResume(input,judge);
function Fixture(){
 const [state,setState]=useState<"complete"|"pending"|"unavailable">("complete"),[stale,setStale]=useState(false),[guest,setGuest]=useState(false),[ignored,setIgnored]=useState<ReadonlySet<string>>(new Set());
 const dark=matchMedia("(prefers-color-scheme: dark)").matches;
 return <main className={`destiny${dark?" dark":""}`} style={{maxWidth:380,margin:"auto",padding:12,display:"grid",gap:12}}><h1>Fictional review UI fixture</h1><p>Offline synthetic engine result. Not an actual review or credit balance.</p><div className="row wrap">{(["complete","pending","unavailable"] as const).map(mode=><Button key={mode} size="sm" variant="outline" onClick={()=>setState(mode)}>{mode}</Button>)}<Button size="sm" variant="ghost" onClick={()=>setStale(!stale)}>Toggle stale</Button><Button size="sm" variant="ghost" onClick={()=>setGuest(!guest)}>Toggle guest</Button></div>
 {state==="complete"?<ReviewReadout state="complete" source="fixture" result={result} currentRevision={{id:result.revisionId,hash:stale?"synthetic:old":result.resumeRevisionHash}} receipt="local" ignoredEvidence={ignored} onEvidence={()=>{}} onIgnore={(span,flag)=>setIgnored(old=>{let next=new Set(old);if(flag)next.add(evidenceKey(span));else next.delete(evidenceKey(span));return next;})}/>:<ReviewReadout state={state} status={state==="pending"?"Calculating":"Review unavailable"}/>}
 <ReviewCreditReadout kind={guest?"guest":"account"} available={0} resetAt={guest?null:Date.UTC(2026,11,29)} now={Date.UTC(2026,11,28,20)}/><ReviewComparison first={result} second={{...result,jdLensHash:"synthetic:other-jd"}}/></main>
}
createRoot(document.getElementById("review-example")!).render(<Fixture/>);
