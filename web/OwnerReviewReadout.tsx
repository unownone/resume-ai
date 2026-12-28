import { reviewSuggestions } from "../packages/review/suggestions.ts";
import { useLayoutEffect,useMemo,useRef,useState } from "react";
import type { ResumeDraft } from "../packages/domain/types.ts";
import { evidenceKey,type EvidenceLocation } from "../packages/review/evidence-identity.ts";
import { ReviewReadout,type ReviewReadoutState } from "./ReviewReadout.tsx";
import { fetchReviewFeedback,writeReviewFeedback,type FeedbackItem,type ReviewFeedbackRef } from "./review-feedback-api.ts";
import type { ReviewTransport } from "./hosted-review-api.ts";

type Complete=Extract<ReviewReadoutState,{state:"complete"}>;
type Props=Omit<Complete,"ignoredEvidence"|"onIgnore"|"feedbackBusy"|"feedbackNote"> & {
  owner:string|null;transport?:ReviewTransport;draft:ResumeDraft;dirty:boolean;review:ReviewFeedbackRef;active?:boolean;
};
/** Mounted only for an explicitly opened/started saved account review, not
 * guest or offline preview. Private feedback is separate from its result. */
export function OwnerReviewReadout({owner,transport,draft,dirty,review,active=true,...props}:Props){
  const result=props.result;
  const revision=Number(result.revisionId.slice(draft.id.length+1));
  const targetMatches=Number.isSafeInteger(revision)&&revision>0&&result.revisionId===draft.id+":"+revision;
  const spans=useMemo(()=>new Set([...result.quality.dimensions,...(result.match?.dimensions??[])].flatMap(d=>d.evidence.map(evidenceKey))),[result]);
  const suggestions=useMemo(()=>new Map(reviewSuggestions(result).map(s=>[s.id,evidenceKey(s.span)])),[result]);
  const [items,setItems]=useState<Map<string,FeedbackItem>>(new Map());
  const [ready,setReady]=useState(false),[busy,setBusy]=useState(false),[note,setNote]=useState("");
  const generation=useRef(0),inFlight=useRef(false);
  const refresh=async(token:number)=>{
    if(!owner||!transport||!targetMatches||!active)return;
    try{
      const next=await fetchReviewFeedback(transport,review,{id:draft.id,revision},spans,suggestions.size?suggestions:undefined);
      if(token!==generation.current)return;
      if(!next.available){setReady(false);setItems(new Map());setNote("Saved evidence feedback is unavailable.");return}
      const loaded=new Map<string,FeedbackItem>(next.items.map(i=>[evidenceKey(i.span),i]));
      for(const i of next.suggestions??[])loaded.set(i.suggestionId,i);
      setItems(loaded);setReady(true);setNote("");
    }catch{if(token===generation.current){setReady(false);setNote("Could not load saved evidence feedback.")}}
  };
  useLayoutEffect(()=>{
    const token=++generation.current;
    inFlight.current=false;setItems(new Map());setReady(false);setBusy(false);setNote("");
    if(owner&&transport&&targetMatches&&active)void refresh(token);
    return()=>{generation.current++};
  },[owner,transport,review.source,review.id,draft.id,draft.revision,revision,result.resumeRevisionHash,spans,active]);
  const writable=ready&&active&&!!owner&&!!transport&&!dirty&&(draft.lockMode??"unlocked")==="unlocked"&&targetMatches&&
    props.currentRevision.id===result.revisionId&&props.currentRevision.hash===result.resumeRevisionHash;
  async function change(span:EvidenceLocation,ignored:boolean,suggestionId?:string){
    const key=suggestionId??evidenceKey(span);
    if(!writable||!transport||inFlight.current||!spans.has(evidenceKey(span))||(suggestionId&&suggestions.get(suggestionId)!==evidenceKey(span)))return;
    const token=generation.current;
    inFlight.current=true;setBusy(true);setNote("");
    try{
      const state=await writeReviewFeedback(transport,review,{id:draft.id,revision},span,ignored,items.get(key)?.eventId??null,crypto.randomUUID(),suggestionId);
      if(token===generation.current)setItems(old=>new Map(old).set(key,state));
    }catch(reason){
      if(token===generation.current){
        // No speculative state change or automatic write retry. Reconcile
        // server version before letting the owner make another action.
        setReady(false);
        await refresh(token);
        if(token===generation.current)setNote(reason instanceof Error&&reason.message==="FEEDBACK_CONFLICT"?"Feedback changed. Updated from the account.":"Could not save feedback. Check the current revision or try again.");
      }
    }finally{if(token===generation.current){inFlight.current=false;setBusy(false)}}
  }
  return <ReviewReadout {...props} ignoredEvidence={new Set([...items].filter(([,i])=>i.ignored).map(([key])=>key))}
    tagAccount={active&&owner&&transport&&targetMatches&&!dirty?{owner,transport,target:{id:draft.id,revision},review,writable:(draft.lockMode??"unlocked")==="unlocked"&&draft.revision===revision}:undefined}
    dismissedSuggestions={new Set([...suggestions.keys()].filter(id=>items.get(id)?.ignored))}
    onDismiss={writable?(s,ignored)=>void change(s.span,ignored,s.id):undefined}
    onIgnore={writable?(span,ignored)=>void change(span,ignored):undefined} feedbackBusy={busy} feedbackNote={note}/>;
}
