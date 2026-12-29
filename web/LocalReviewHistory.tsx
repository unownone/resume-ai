import {ReviewTags} from "./ReviewTags.tsx";
import { Button, Badge } from "@unownone/destiny";
import { useLayoutEffect,useRef,useState } from "react";
import type { ResumeDraft } from "../packages/domain/types.ts";
import type { ReviewTransport } from "./hosted-review-api.ts";
import type { ReviewResult } from "../server/review-engine.ts";
import { deleteLocalReview,getLocalReview,listLocalReviews,type LocalReviewRecord } from "./local-review-account-api.ts";
import { useReviewBinding } from "./review-binding.ts";
import { OwnerReviewReadout } from "./OwnerReviewReadout.tsx";

/** Explicitly opened private sidecar list; offline preview never calls it. */
export function LocalReviewHistory({draft,dirty,owner,transport,selectBlock,onDeleted,onUnavailable}:{
  draft:ResumeDraft;dirty:boolean;owner:string;transport:ReviewTransport;selectBlock:(id:string)=>void;onDeleted:(id:string)=>void;onUnavailable:()=>void;
}) {
  const [items,setItems]=useState<LocalReviewRecord[]|null>(null),[selected,setSelected]=useState<{id:string;result:ReviewResult}|null>(null);
  const [confirm,setConfirm]=useState<string|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState("");
  const scope=useRef(0);
  const binding=useReviewBinding(draft,dirty);
  const writable=!dirty&&(draft.lockMode??"unlocked")==="unlocked";
  useLayoutEffect(()=>{
    scope.current++;setItems(null);setSelected(null);setConfirm(null);setBusy(false);setError("");
    return()=>{scope.current++};
  },[owner,draft.id,draft.revision,transport,dirty]);
  async function action(task:(live:()=>boolean)=>Promise<void>) {
    const token=scope.current;
    const live=()=>scope.current===token;
    setBusy(true);setError("");
    try{await task(live)}catch(reason){if(live()){if(reason instanceof Error&&reason.message==="LOCAL_REVIEW_STORAGE_DISABLED")onUnavailable();else setError("Could not verify the saved local review. Refresh or try again.")}}
    finally{if(live())setBusy(false)}
  }
  const open=()=>action(async live=>{const data=await listLocalReviews(transport,draft.id);if(live()){setItems(data);setSelected(null);setConfirm(null)}});
  return <section className="stack" aria-label="Saved local reviews">
    <Button variant="outline" size="sm" type="button" disabled={busy} onClick={()=>void open()}>{items===null?"Saved local reviews":"Refresh saved reviews"}</Button>
    {busy&&<p role="status">Loading saved reviews…</p>}
    {error&&<p role="alert">{error}</p>}
    {items?.length===0&&<p>No saved local reviews for this resume.</p>}
    {items&&!selected&&!dirty&&<ReviewTags account={{owner,transport,target:{id:draft.id,revision:draft.revision},writable}}/>}
    {items?.map(item=><article key={item.id} className="review-history-item">
      <div className="row wrap"><Badge variant="outline">Local BYOK · self-reported</Badge><Badge variant="secondary">r{item.revision}</Badge><strong>Quality {item.qualityScore}</strong>{item.matchScore!==null&&<span>Match {item.matchScore}</span>}</div>
      <small>{new Date(item.createdAt).toLocaleString()} · {item.modelId}</small>
      <div className="row wrap">
        <Button size="sm" variant="outline" type="button" disabled={busy} onClick={()=>void action(async live=>{const result=await getLocalReview(transport,item);if(live())setSelected({id:item.id,result})})}>Open local result</Button>
        <Button size="sm" variant="ghost" type="button" disabled={busy||!writable} onClick={()=>setConfirm(item.id)}>Delete local result</Button>
      </div>
      {confirm===item.id&&writable&&<div role="group" aria-label="Confirm local review deletion">
        <p>Delete this saved local result?</p><Button size="sm" variant="destructive" type="button" disabled={busy} onClick={()=>void action(async live=>{
          await deleteLocalReview(transport,{id:draft.id,revision:draft.revision},item.id);
          if(live()){setItems(old=>old?.filter(r=>r.id!==item.id)??[]);setSelected(old=>old?.id===item.id?null:old);setConfirm(null);onDeleted(item.id)}
        })}>Delete saved result</Button><Button size="sm" variant="ghost" type="button" onClick={()=>setConfirm(null)}>Keep result</Button>
      </div>}
      {selected?.id===item.id&&<OwnerReviewReadout owner={owner} transport={transport} draft={draft} dirty={dirty} review={{source:"local",id:item.id}} state="complete" result={selected.result} source="local" receipt="local" currentRevision={{id:draft.id+":"+draft.revision,hash:binding.isBound(selected.result)?binding.currentHash:""}} onEvidence={binding.isBound(selected.result)?id=>selectBlock(id.split(":")[0]):undefined}/>}
    </article>)}
    {items&& !writable&&<small>Save edits and unlock the resume before deleting saved results.</small>}
  </section>;
}
