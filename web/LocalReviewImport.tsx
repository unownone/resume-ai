import { Badge, Button, Input, Label } from "@unownone/destiny";
import { useEffect, useRef, useState } from "react";
import type { ResumeDraft } from "../packages/domain/types.ts";
import { ReviewReadout } from "./ReviewReadout.tsx";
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
};
type Preview = {
  imported: ImportedReview;
  jobBound: boolean;
  hasSelfReportedLens: boolean;
};

/** Explicit offline preview of a locally produced BYOK result. This component
 * reads a user-selected JSON file in memory and never saves or uploads it. */
export function LocalReviewImport({ draft, dirty, selectBlock }: Props) {
  const binding = useReviewBinding(draft, dirty);
  const [preview, setPreview] = useState<Preview>();
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);
  const generation = useRef(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    generation.current++;
    setReading(false);
    setPreview(undefined);
    setError("");
    if (input.current) input.current.value = "";
  }, [draft.id, draft.revision, dirty, binding.currentHash]);

  async function choose(file?: File) {
    const token = ++generation.current;
    setPreview(undefined);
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
          jobBound: imported.result.match === null,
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
  const canJump = !!verifiedCurrent && preview.jobBound && !dirty;
  return (
    <section className="stack" aria-label="Import local review">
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
        disabled={reading || dirty || !binding.currentHash}
        onChange={(event) => void choose(event.currentTarget.files?.[0])}
      />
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
          <div className="row wrap">
            <Badge variant="outline">Local BYOK · untrusted import</Badge>
            <Badge variant="secondary">Not saved</Badge>
            {!preview.jobBound && (
              <Badge variant="outline">
                {preview.hasSelfReportedLens
                  ? "Job lens self-reported · unbound · no evidence navigation"
                  : "Job lens unbound · no evidence navigation"}
              </Badge>
            )}
            {!verifiedCurrent && (
              <Badge variant="secondary">
                Stale evidence · navigation disabled
              </Badge>
            )}
          </div>
          <ReviewReadout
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
          />
          <small className="review-result-note">
            Imported scores and claims are untrusted. They are shown as supplied
            and are not recalculated, authenticated, or persisted.
          </small>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={reading}
            onClick={() => {
              generation.current++;
              setPreview(undefined);
              setError("");
              if (input.current) input.current.value = "";
            }}
          >
            Clear preview
          </Button>
        </>
      )}
    </section>
  );
}
