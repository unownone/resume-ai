import { LocalReviewImport } from "./LocalReviewImport.tsx";
import { Badge, Button, Checkbox, Label, Input, Textarea, ResponsiveInspector, Accordion, AccordionItem, AccordionTrigger, AccordionContent } from "@unownone/destiny";
import { useId, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { ResumeDraft } from "../packages/domain/types.ts";
import { jobReviewEvidenceKey, reviewAgainstJob, suggestReviewCriteria, type LocalJobReview } from "../packages/job-review/index.ts";
import { useHostedReview } from "./HostedReview.tsx";
import type { ReviewTransport } from "./hosted-review-api.ts";
import { ReviewReadout } from "./ReviewReadout.tsx";
import { GuestReview } from "./GuestReview.tsx";
import { ReviewHistory } from "./ReviewHistory.tsx";
import "./job-review.css";

type Prepared = { description: string; skills: ReturnType<typeof suggestReviewCriteria> };
type ReviewSnapshot = { result: LocalJobReview; signature: string };
const labels = { shown:"Shown in experience or projects", mentioned:"Mentioned elsewhere", "not-visible":"Not visible in this draft" } as const;

/** Local matcher remains free and deterministic. Hosted evaluation uses the authenticated IKR-83 lifecycle, not generated local scores. */
export default function JobReview({ draft, dirty, open, onOpenChange, returnFocusRef, selectBlock, owner, transport, signIn }: {
  draft: ResumeDraft; dirty: boolean; open: boolean; onOpenChange: (open:boolean)=>void;
  returnFocusRef: RefObject<HTMLElement|null>; selectBlock: (id: string) => void; owner:string|null; transport?:ReviewTransport; signIn?:()=>void;
}) {
  const fieldId=useId(); const contentRef=useRef<HTMLElement|null>(null);
  const [mode,setMode]=useState<"local"|"hosted"|"history"|"import">("local");
  const hosted=useHostedReview({draft,dirty,owner,transport,signIn,enabled:open&&mode==="hosted",selectBlock});
  const [started,setStarted]=useState(false);
  const [description,setDescription]=useState("");
  const [prepared,setPrepared]=useState<Prepared|null>(null);
  const [confirmed,setConfirmed]=useState<ReadonlySet<string>>(()=>new Set());
  const [criterionQuery,setCriterionQuery]=useState("");
  const [criterionGroups,setCriterionGroups]=useState<string[]>(["expected"]);
  const criterionSearchId=useId();
  const [review,setReview]=useState<ReviewSnapshot|null>(null);
  const [error,setError]=useState("");
  const [criteriaExpanded,setCriteriaExpanded]=useState(true);
  const [selectedSkill,setSelectedSkill]=useState<string|null>(null);
  const [ignored,setIgnored]=useState<ReadonlySet<string>>(()=>new Set());
  const current=prepared?.description===description.trim()?prepared:null;
  const evidenceKey=useMemo(()=>jobReviewEvidenceKey(draft),[draft.id,draft.revision,draft.children]);
  const signature=JSON.stringify([evidenceKey,description.trim(),[...confirmed].sort()]);
  const results=review?.signature===signature?review.result:null;
  const selected=results?.findings.find(f=>f.skill===selectedSkill)??results?.findings[0];
  const editingCriteria=started&&(!results||criteriaExpanded);
  const visibleCriteria=current?.skills.filter(skill=>skill.name.toLocaleLowerCase().includes(criterionQuery.trim().toLocaleLowerCase()))??[];
  // Footer actions can leave the body near the old criteria bottom. Show
  // cards and selected evidence from the top after a result or reopen.
  useLayoutEffect(()=>{if(open&&results&&!criteriaExpanded)contentRef.current?.closest<HTMLElement>('[data-slot="inspector-body"]')?.scrollTo({top:0});},[open,results,criteriaExpanded]);
  function prepare(){setError("");try{setPrepared({description:description.trim(),skills:suggestReviewCriteria(description)});setConfirmed(new Set());setCriterionQuery("");setCriterionGroups(["expected"]);setReview(null);setIgnored(new Set());}catch(reason){setError(reason instanceof Error?reason.message:"Could not read the job description.");}}
  function compare(){if(!current||!confirmed.size)return;setError("");try{const result=reviewAgainstJob(draft,current.description,[...confirmed]);setReview({result,signature});setSelectedSkill(result.findings.find(f=>f.blockId)?.skill??result.findings[0]?.skill??null);setIgnored(new Set());setCriteriaExpanded(false);}catch(reason){setError(reason instanceof Error?reason.message:"Could not compare the draft.");}}
  const footer=!started?<Button type="button" onClick={()=>setStarted(true)}>Check evidence locally · free</Button>:
    editingCriteria?<Button type="button" disabled={current?!confirmed.size:!description.trim()} onClick={current?compare:prepare}>{current?"Check selected evidence":"Find criteria"}</Button>:
    <Button type="button" variant="outline" onClick={()=>setCriteriaExpanded(true)}>Edit criteria</Button>;
  return <ResponsiveInspector open={open} onOpenChange={onOpenChange} title="Resume review" description="" returnFocusRef={returnFocusRef} className="resume-review-inspector" footer={mode==="local"?footer:mode==="hosted"&&owner?hosted.footer:undefined}>
    <section ref={contentRef} className="job-review" aria-label="Job review">
      <div className="job-review-context"><span>{dirty?"Unsaved draft":`r${draft.revision} · Private`}{draft.lockMode==="resume"?" · Locked":""}</span>
        {mode==="local"&&<Button type="button" variant="ghost" size="sm" onClick={()=>setMode("import")}>Import local result</Button>}
        {owner&&transport&&mode!=="history"&&<Button type="button" variant="ghost" size="sm" onClick={()=>setMode("history")}>History</Button>}
        <Button type="button" variant="ghost" size="sm" onClick={()=>setMode(mode==="local"?"hosted":"local")}>{mode==="local"?"Hosted review →":"← Local evidence"}</Button></div>
      {mode==="import"?<LocalReviewImport {...{draft,dirty,selectBlock,owner,transport}}/>:
       mode==="history"&&owner&&transport?<ReviewHistory key={owner} {...{draft,dirty,selectBlock,owner,transport}}/>:
       mode==="hosted"?(owner?hosted.content:<GuestReview {...{draft,dirty,selectBlock,signIn}}/>):<>
      <ReviewReadout state="unavailable" status="Not reviewed" />
      <p className="job-review-note">Local checks are free and stay on this device. Hosted scoring requires explicit consent.</p>
      {started&&<>
        <div className="job-review-section-heading"><strong>Local evidence</strong><Badge variant="outline">On this device · Free</Badge></div>
        {review&&!results&&<p role="status" className="job-review-note">The draft, job description, or criteria changed. Run the review again.</p>}
        {editingCriteria&&<div className="job-review-fields">
          <Label htmlFor={fieldId}>Job description</Label><Textarea id={fieldId} rows={4} maxLength={24_000} value={description} placeholder="Paste the job description" onChange={event=>{setDescription(event.currentTarget.value);setError("");}}/>
          {error&&<p role="alert">{error}</p>}
          {current&&(current.skills.length?<div className="job-review-fields" aria-label="Suggested criteria"><h3>Confirm the criteria to check</h3><p className="job-review-note">Select only what the job asks for. {confirmed.size} selected.</p><Label htmlFor={criterionSearchId}>Find a criterion</Label><Input id={criterionSearchId} type="search" placeholder="Search all criteria" value={criterionQuery} onChange={event=>{setCriterionQuery(event.currentTarget.value);if(event.currentTarget.value.trim())setCriterionGroups(["expected","good_to_have"]);}}/><small className="job-review-note" role="status">{visibleCriteria.length} of {current.skills.length} criteria</small><Accordion type="multiple" value={criterionGroups} onValueChange={setCriterionGroups}>
            {(["expected","good_to_have"] as const).map(category=>{const skills=visibleCriteria.filter(s=>s.expectation===category),title=category==="expected"?"Requirements":"Nice to have";return skills.length>0&&<AccordionItem value={category} key={category}><AccordionTrigger>{title} · {skills.length}</AccordionTrigger><AccordionContent><div role="group" aria-label={title} className="job-review-criteria">{skills.map(({id,name})=><Label key={id} className="job-review-criterion"><Checkbox type="button" aria-label={name} checked={confirmed.has(name)} onCheckedChange={checked=>setConfirmed(previous=>{const next=new Set(previous);if(checked===true)next.add(name);else next.delete(name);return next;})}/><span>{name}</span></Label>)}</div></AccordionContent></AccordionItem>})}
          </Accordion></div>:<p role="status">No clear skill terms found. Try pasting the requirements section.</p>)}
        </div>}
        {review&&!results&&current&&<p role="status">This check is out of date. Check the selected evidence again.</p>}
        {results&&!criteriaExpanded&&<section className="job-review-result" aria-label="Review results">
          <div className="job-review-section-heading"><strong>{results.findings.length} criteria checked</strong><Button type="button" variant="ghost" size="sm" onClick={()=>setCriteriaExpanded(true)}>Change</Button></div>
          <p role="status" className="job-review-note">A missing mention doesn’t mean you lack the skill.</p>
          <Accordion type="single" collapsible><AccordionItem value="findings"><AccordionTrigger>Evidence in this draft · {results.findings.length}</AccordionTrigger><AccordionContent><ul className="job-review-findings">{results.findings.map(f=><li key={f.skill}><Button type="button" variant="ghost" aria-pressed={selected?.skill===f.skill} className="job-review-finding" onClick={()=>setSelectedSkill(f.skill)}><span>{f.skill}</span><Badge variant="secondary">{ignored.has(f.skill)?"Ignored":labels[f.evidenceLevel]}</Badge></Button></li>)}</ul></AccordionContent></AccordionItem></Accordion>
          {selected&&<article className="job-review-selected" aria-label="Selected evidence"><small>{selected.expectation==="expected"?"Requirement":"Nice to have"}</small><h3>{selected.skill}</h3><Badge variant="outline">{labels[selected.evidenceLevel]}</Badge>
            {selected.excerpt&&<blockquote>{selected.excerpt}</blockquote>}{!selected.excerpt&&<p className="job-review-note">No matching evidence in this revision.</p>}
            <div className="job-review-actions">{selected.blockId&&<Button type="button" size="sm" variant="outline" aria-label={"View evidence for "+selected.skill} onClick={()=>selectBlock(selected.blockId!)}>Go to block</Button>}<Button type="button" size="sm" variant="ghost" onClick={()=>setIgnored(previous=>{const next=new Set(previous);if(next.has(selected.skill))next.delete(selected.skill);else next.add(selected.skill);return next;})}>{ignored.has(selected.skill)?"Restore":"Ignore"}</Button></div>
          </article>}
          <small className="job-review-note">Evidence only. Not an ATS score or hiring prediction.</small>
        </section>}
      </>}
      </>}
    </section>
  </ResponsiveInspector>;
}
