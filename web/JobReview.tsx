import { Button, ResponsiveInspector } from "@unownone/destiny";
import { useState, type RefObject } from "react";
import type { ResumeDraft } from "../packages/domain/types.ts";
import { useHostedReview } from "./HostedReview.tsx";
import type { ReviewTransport } from "./hosted-review-api.ts";
import { useReviewCapability } from "./review-capability.ts";
import { ReviewHistory } from "./ReviewHistory.tsx";
import "./job-review.css";

export default function JobReview({ draft, dirty, open, onOpenChange, returnFocusRef, selectBlock, owner, transport }: {
  draft: ResumeDraft; dirty: boolean; open: boolean; onOpenChange: (open:boolean)=>void;
  returnFocusRef: RefObject<HTMLElement|null>; selectBlock: (id: string) => void; owner:string|null; transport?:ReviewTransport;
}) {
  const [history,setHistory]=useState(false);
  const capability=useReviewCapability(open&&!history&&!!owner);
  const hosted=useHostedReview({draft,dirty,owner,transport,enabled:open&&!history,selectBlock,capability});
  return <ResponsiveInspector open={open} onOpenChange={onOpenChange} title="Resume review" description="" returnFocusRef={returnFocusRef} className="resume-review-inspector" footer={!history?hosted.footer:undefined}>
    <section className="job-review" aria-label="Job review">
      <div className="job-review-context"><span>{dirty?"Unsaved draft":`r${draft.revision} · Private`}{draft.lockMode==="resume"?" · Locked":""}</span>
        {owner&&transport&&<Button type="button" variant="ghost" size="sm" onClick={()=>setHistory(v=>!v)}>{history?"Back to review":"History"}</Button>}
      </div>
      {history&&owner&&transport?<ReviewHistory {...{draft,dirty,selectBlock,owner,transport}}/>:hosted.content}
    </section>
  </ResponsiveInspector>;
}
