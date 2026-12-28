import { Badge, Button, Checkbox, Label, Textarea, ResponsiveInspector } from "@unownone/destiny";
import { useId, useMemo, useState, type RefObject } from "react";
import type { ResumeDraft } from "../packages/domain/types.ts";
import {
  jobReviewEvidenceKey, reviewAgainstJob, suggestReviewCriteria, type LocalJobReview,
} from "../packages/job-review/index.ts";
import "./job-review.css";

type Prepared = { description: string; skills: ReturnType<typeof suggestReviewCriteria> };
type ReviewSnapshot = { result: LocalJobReview; signature: string };
const labels = {
  shown: "Shown in experience or projects",
  mentioned: "Mentioned elsewhere",
  "not-visible": "Not visible in this draft",
} as const;

export default function JobReview({ draft, open, onOpenChange, returnFocusRef, selectBlock }: {
  draft: ResumeDraft;
  open: boolean;
  onOpenChange: (open:boolean)=>void;
  returnFocusRef: RefObject<HTMLElement|null>;
  selectBlock: (id: string) => void;
}) {
  const fieldId = useId();
  const [description, setDescription] = useState("");
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [confirmed, setConfirmed] = useState<ReadonlySet<string>>(() => new Set());
  const [review, setReview] = useState<ReviewSnapshot | null>(null);
  const [error, setError] = useState("");
  const current = prepared?.description === description.trim() ? prepared : null;
  const evidenceKey = useMemo(() => jobReviewEvidenceKey(draft), [draft.id, draft.revision, draft.children]);
  const signature = JSON.stringify([evidenceKey, description.trim(), [...confirmed].sort()]);
  const results = review?.signature === signature ? review.result : null;
  function prepare() {
    setError("");
    try {
      setPrepared({ description: description.trim(), skills: suggestReviewCriteria(description) });
      setConfirmed(new Set());
      setReview(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not read the job description.");
    }
  }
  function compare() {
    if (!current || !confirmed.size) return;
    setError("");
    try {
      setReview({ result: reviewAgainstJob(draft, current.description, [...confirmed]), signature });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not compare the draft.");
    }
  }

  return <ResponsiveInspector open={open} onOpenChange={onOpenChange} title="Review against a job" description="Free local evidence check" returnFocusRef={returnFocusRef} className="resume-review-inspector">
  <section className="job-review stack" aria-label="Job review">
    <div className="row wrap">
      <p className="grow">Check what this draft shows. No score, credit or network request.</p>
      <Badge variant="outline">On this device · Free</Badge>
    </div>
    <Label htmlFor={fieldId}>Job description</Label>
    <Textarea id={fieldId} data-focus rows={5} maxLength={24_000} value={description}
      placeholder="Paste the job description"
      onChange={(event) => { setDescription(event.currentTarget.value); setError(""); }} />
    <div><Button type="button" variant="outline" disabled={!description.trim()} onClick={prepare}>Find criteria</Button></div>
    {error && <p role="alert">{error}</p>}
    {current && (current.skills.length ? <div className="stack" aria-label="Suggested criteria">
      <h3>Confirm the criteria to check</h3>
      <p>These are suggestions. Select only what the job actually asks for.</p>
      {(["expected", "good_to_have"] as const).map((category) => {
        const skills = current.skills.filter((skill) => skill.expectation === category);
        const title = category === "expected" ? "Requirements" : "Nice to have";
        return skills.length > 0 && <div key={category} role="group" aria-label={title}>
          <h4>{title}</h4>
          <div className="job-review-criteria">
            {skills.map(({ id, name }) => <Label key={id} className="job-review-criterion">
              <Checkbox type="button" aria-label={name} checked={confirmed.has(name)} onCheckedChange={(checked) => {
                setConfirmed((previous) => {
                  const next = new Set(previous);
                  if (checked === true) next.add(name);
                  else next.delete(name);
                  return next;
                });
              }} />
              {name}
            </Label>)}
          </div>
        </div>;
      })}
      <div><Button type="button" disabled={!confirmed.size} onClick={compare}>Check selected evidence</Button></div>
    </div> : <p role="status">No clear skill terms found. Try pasting the requirements section.</p>)}
    {review && !results && <p role="status">The draft, job description, or criteria changed. Run the review again.</p>}
    {results && <section className="stack" aria-label="Review results">
      <h3>Evidence in this draft</h3>
      <p role="status">{results.findings.length} criteria checked. A missing mention doesn’t mean you lack the skill.</p>
      <ul className="job-review-findings">
        {results.findings.map(({ skill, expectation, evidenceLevel, blockId, excerpt }) =>
          <li key={skill} className="stack">
            <div className="row wrap">
              <strong>{skill}</strong>
              <Badge variant="outline">{expectation === "expected" ? "Requirement" : "Nice to have"}</Badge>
              <Badge variant="secondary">{labels[evidenceLevel]}</Badge>
            </div>
            {excerpt && <p>{excerpt}</p>}
            {blockId && <div><Button type="button" variant="link" aria-label={"View evidence for " + skill}
              onClick={() => selectBlock(blockId)}>Go to block</Button></div>}
          </li>)}
      </ul>
      <small>This checks evidence, not your ATS score or hiring chances.</small>
    </section>}
  </section>
  </ResponsiveInspector>;
}
