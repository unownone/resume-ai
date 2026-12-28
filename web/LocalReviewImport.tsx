import { LocalReviewLens } from "./LocalReviewLens.tsx";
import { Accordion, AccordionItem, AccordionTrigger, AccordionContent, Badge, Button, Input, Label } from "@unownone/destiny";
import { useLayoutEffect, useRef, useState } from "react";
import type { ResumeDraft } from "../packages/domain/types.ts";
import { ReviewReadout } from "./ReviewReadout.tsx";
import { LocalReviewHistory } from "./LocalReviewHistory.tsx";
import { localReviewAccountAvailable, saveLocalReview, type LocalReviewRecord } from "./local-review-account-api.ts";
import type { ReviewLens, ReviewTransport } from "./hosted-review-api.ts";
import { useReviewBinding } from "./review-binding.ts";
import {
  validateLocalReviewImport,
  type LocalReviewImport as ImportedReview,
} from "./review-local-import.ts";

const MAX_FILE_BYTES = 1_000_000;
type Props = {
  draft: ResumeDraft;
  dirty: boolean;
  selectBlock: (id: string) => void;
  owner?: string | null;
  transport?: ReviewTransport;
};
type Preview = {
  imported: ImportedReview;
  fileName: string;
  hasSelfReportedLens: boolean;
};

/** Explicit offline preview of a locally produced BYOK result. This component
 * reads a user-selected JSON file in memory; only an explicit account-save action uploads the validated result. */
export function LocalReviewImport({ draft, dirty, selectBlock, owner, transport }: Props) {
  const binding = useReviewBinding(draft, dirty);
  const [lens,setLens]=useState<ReviewLens>();
  const [preview, setPreview] = useState<Preview>();
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);
  const [saving,setSaving]=useState(false);
  const [saved,setSaved]=useState<LocalReviewRecord>();
  const [availability,setAvailability]=useState<"unknown"|"checking"|"ready"|"unavailable">("unknown");
  const generation = useRef(0);
  const availabilityGeneration=useRef(0);
  const input = useRef<HTMLInputElement>(null);

  useLayoutEffect(() => {
    generation.current++;
    availabilityGeneration.current++;
    setReading(false);
    setSaving(false);
    setSaved(undefined);
    setAvailability("unknown");
    setPreview(undefined);setLens(undefined);
    setError("");
    if (input.current) input.current.value = "";
    return()=>{generation.current++;availabilityGeneration.current++};
  }, [owner,transport,draft.id, draft.revision, dirty, binding.currentHash]);

  async function choose(file?: File) {
    const token = ++generation.current;
    setPreview(undefined);setLens(undefined);
    setSaved(undefined);
    setError("");
    if (!file) return;
    if (!binding.currentHash || dirty) {
      setError("Save this revision before previewing its local review.");
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setError("Choose a JSON review file smaller than 1 MB.");
      return;
    }
    setReading(true);
    try {
      const raw: unknown = JSON.parse(await file.text());
      const envelope =
        raw && typeof raw === "object" && !Array.isArray(raw)
          ? (raw as Record<string, unknown>)
          : {};
      const result = Object.hasOwn(envelope, "result") ? envelope.result : raw;
      const hasSelfReportedLens = Object.hasOwn(envelope, "jobLens");
      if (token !== generation.current) return;
      const candidate =
        result && typeof result === "object"
          ? (result as Record<string, unknown>)
          : {};
      const imported = validateLocalReviewImport(result, {
        revisionId: `${draft.id}:${draft.revision}`,
        revisionHash: binding.currentHash,
        // If a lens is not independently supplied and verified, retain the
        // result for transparent preview while withholding all evidence jumps.
        jdLensHash:
          typeof candidate.jdLensHash === "string"
            ? candidate.jdLensHash
            : undefined,
      });
      if (token === generation.current)
        setPreview({
          imported,
          // A lens shipped beside a result in the same untrusted file is
          // self-reported, never an independent binding for evidence jumps.
          fileName: file.name,
          hasSelfReportedLens,
        });
    } catch {
      if (token === generation.current)
        setError(
          "This file is not a valid local review for the current saved revision.",
        );
    } finally {
      if (token === generation.current) setReading(false);
    }
  }

  const verifiedCurrent = preview && binding.isBound(preview.imported.result);
  const matchedFile=!!preview?.imported.result.match;
  const bound=!matchedFile||!!lens;
  const canJump = !!verifiedCurrent && bound && !dirty;
  const writable=(draft.lockMode??"unlocked")==="unlocked";
  const canSave=Boolean(availability==="ready"&&owner&&transport&&preview&&verifiedCurrent&&bound&&writable&&!dirty&&!saved);
  async function checkAvailability(){
    if(!owner||!transport||availability==="checking")return;
    const token=availabilityGeneration.current;
    setAvailability("checking");
    try{
      const ready=await localReviewAccountAvailable(transport);
      if(token===availabilityGeneration.current)setAvailability(ready?"ready":"unavailable");
    }catch{if(token===availabilityGeneration.current)setAvailability("unavailable")}
  }
  async function save(){
    if(!canSave||saving||!preview||!transport)return;
    const token=++generation.current;
    setSaving(true);setError("");
    try{
      const record=await saveLocalReview(transport,{id:draft.id,revision:draft.revision},preview.imported.result,lens);
      if(token===generation.current)setSaved(record);
    }catch(reason){
      if(token===generation.current&&reason instanceof Error&&reason.message==="LOCAL_REVIEW_STORAGE_DISABLED")setAvailability("unavailable");
      if(token===generation.current)setError("Could not save this local result. Check the current revision, lock and account, then try again.");
    }finally{if(token===generation.current)setSaving(false)}
  }
  const readout=preview&&(<ReviewReadout
            state="complete"
            result={preview.imported.result}
            source="local"
            receipt="local"
            currentRevision={{
              id: `${draft.id}:${draft.revision}`,
              hash: binding.currentHash ?? "",
            }}
            onEvidence={
              canJump ? (id) => selectBlock(id.split(":")[0]) : undefined
            }
          />);
  return (
    <section className="stack" aria-label="Import local review">
      <div className="stack" hidden={matchedFile} style={matchedFile?{display:"none"}:undefined}>
      <header>
        <h2>Local review</h2>
        <p>
          Preview a JSON result created locally with your own BYOK setup. The
          file stays on this device; this preview does not save it.
        </p>
      </header>
      <Label htmlFor="local-review-file">Choose local review JSON</Label>
      <Input
        ref={input}
        id="local-review-file"
        type="file"
        accept="application/json,.json"
        disabled={reading || saving || dirty || !binding.currentHash}
        onChange={(event) => void choose(event.currentTarget.files?.[0])}
      />
      </div>
      {dirty && (
        <p role="status">
          Save the current edits before importing a result. Stale evidence
          cannot be opened in the editor.
        </p>
      )}
      {reading && <p role="status">Reading local file…</p>}
      {error && <p role="alert">{error}</p>}
      {preview && (
        <>
          {matchedFile?<LocalReviewLens result={preview.imported.result} fileName={preview.fileName} revision={draft.revision}
            bundled={preview.hasSelfReportedLens} lens={lens} onChange={value=>{setError("");setLens(value)}}
            current={!!verifiedCurrent} saving={saving} saved={!!saved}/>:
          <div className="row wrap">
            <Badge variant="outline">Local BYOK · untrusted import</Badge>
            <Badge variant="secondary">{saved?"Saved to account":"Not saved"}</Badge>
          </div>}
            {!verifiedCurrent && (
              <Badge variant="secondary">
                Stale evidence · navigation disabled
              </Badge>
            )}
          {matchedFile?<Accordion type="single" collapsible><AccordionItem value="scores"><AccordionTrigger>Review scores and evidence</AccordionTrigger><AccordionContent>{readout}</AccordionContent></AccordionItem></Accordion>:readout}
          {!matchedFile&&<small className="review-result-note">Imported scores are self-reported. Saving stores a private copy.</small>}
          {matchedFile&&bound&&!saved&&owner&&writable&&<div className="local-lens-save">
            <strong>Save to your private history?</strong>
            <p className="job-review-note">Saving sends the job text for a one-time check. Only the review and a fingerprint of the job description are kept.</p>
          </div>}
          {availability==="ready"&&owner&&transport&&bound&&(!matchedFile||!saved)&&<div className={matchedFile?"job-review-fields":"row wrap"}>
            <Button type="button" size="sm" disabled={!canSave||saving} onClick={()=>void save()}>{saving?"Saving…":saved?"Saved":matchedFile?"Save privately":"Save to account"}</Button>
            {!matchedFile&&<small>No hosted credit used. Private copy only.</small>}
          </div>}
          {owner&&!writable&&<small>Unlock the resume before saving a local result.</small>}
          {!owner&&<small>Sign in to save a private copy.</small>}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={reading||saving}
            onClick={() => {
              generation.current++;
              setPreview(undefined);setLens(undefined);
              setSaved(undefined);
              setError("");
              if (input.current) input.current.value = "";
            }}
          >
            Clear preview
          </Button>
        </>
      )}
      {bound&&owner&&transport&&availability!=="ready"&&<div className="stack">
        <Button size="sm" variant="outline" type="button" disabled={availability==="checking"||reading||saving} onClick={()=>void checkAvailability()}>
          {availability==="checking"?"Checking account storage…":availability==="unavailable"?"Check again":"Check account saving"}
        </Button>
        {availability==="unavailable"&&<small role="status">Account saving is unavailable. Local preview still works.</small>}
      </div>}
      {bound&&availability==="ready"&&owner&&transport&&<LocalReviewHistory {...{draft,dirty,owner,transport,selectBlock}} onDeleted={id=>setSaved(old=>old?.id===id?undefined:old)} onUnavailable={()=>setAvailability("unavailable")}/>}
    </section>
  );
}
