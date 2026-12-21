import { useEffect, useRef, useState } from "react";
import { Button, Checkbox, Input, Label, Textarea } from "@unownone/destiny";
import { TransferDialog, TransferPaper, TransferSteps, type TransferState } from "./TransferUI.tsx";
import Preview from "./Preview.tsx";
import type { ResumeDraft } from "../packages/domain/types.ts";
import type { ImportStage, WorkspaceCall } from "./workspace-actions.ts";

export function evidenceFromFile(value: unknown): Record<string, unknown> {
  const object = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
  const input = object(value) && object(value.evidence) ? value.evidence : value;
  if (!object(input) || !Array.isArray(input.rows) || typeof input.format !== "string")
    throw Error("Choose an extracted resume evidence JSON file.");
  return { format: input.format, rows: input.rows };
}

export default function ResumeImportReview({ call, folderId, target, design, close, apply }: {
  call: WorkspaceCall; folderId: string; design: ResumeDraft["design"]; target?: ResumeDraft; close: () => void;
  apply: (candidate: ResumeDraft, replacing: boolean) => Promise<void>;
}) {
  const generation = useRef(0);
  const [source, setSource] = useState("");
  const [reviewedSource, setReviewedSource] = useState("");
  const [candidate, setCandidate] = useState<ImportStage | null>(null);
  const [step, setStep] = useState("Choose file");
  const [name, setName] = useState("Imported resume");
  const [error, setError] = useState("");
  const [accepted, setAccepted] = useState(false);
  const [replace, setReplace] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    return () => { generation.current++; };
  }, []);

  async function review(raw: string, token: number) {
    if (token !== generation.current) return;
    setStep("Match");
    try {
      const next = await call("import_stage", evidenceFromFile(JSON.parse(raw)));
      if (token !== generation.current) return;
      setCandidate(next);
      setReviewedSource(raw);
      setStep("Review");
    } catch (err) {
      if (token === generation.current) { setError(err instanceof Error ? err.message : "Import could not be staged."); setStep("Review"); }
    }
  }
  async function read(file: File | undefined) {
    if (!file) return;
    const token = ++generation.current;
    setCandidate(null);
    setSource("");
    setError("");
    setAccepted(false);
    setStep("Read");
    try {
      if (file.size > 1_000_000) throw Error("Evidence file must be under 1 MB.");
      const raw = await file.text();
      if (token !== generation.current) return;
      const parsed = JSON.stringify(evidenceFromFile(JSON.parse(raw)), null, 2);
      setSource(parsed);
      await review(parsed, token);
    } catch (err) {
      if (token === generation.current) { setStep("Choose file"); setError(err instanceof Error ? err.message : "Could not read the file."); }
    }
  }

  const preview: ResumeDraft | null = candidate ? {
    id: "import-preview", folderId, revision: 0, children: candidate.children,
    design: replace ? target?.design ?? design : design, name,
  } : null;
  function dismiss() { if (!busy) { generation.current++; close(); } }
  const steps = ["Choose file", "Read", "Match", "Review"];
  const state: TransferState = busy || step === "Read" || step === "Match" ? "loading"
    : error ? "retry" : candidate?.warnings.length ? "warning" : candidate ? "success" : "empty";
  return <TransferDialog open title="Import resume" stage={`Import resume · ${step}`} state={state} onClose={dismiss}
    dismissible={!busy} dismissOnOutside={false}
    preview={preview
      ? <div className="canvas" style={{ height: "min(54dvh, 600px)" }}><Preview draft={preview} readonly /></div>
      : <TransferPaper working={state === "loading"}>No page to preview</TransferPaper>}
    actions={<><Button type="button" disabled={busy} onClick={dismiss}>Cancel</Button>
      {preview && candidate && <Button type="button" disabled={!accepted || busy || !name.trim() || reviewedSource !== source}
        onClick={async () => {
          setBusy(true); setError("");
          try { await apply({ ...preview, name: name.trim() }, replace); close(); }
          catch (err) { setError(err instanceof Error ? err.message : "Could not apply import."); }
          finally { setBusy(false); }
        }}>{replace ? "Stage replacement" : "Create private draft"}</Button>}</>}>
    <TransferSteps labels={steps} current={steps.indexOf(step)} />
    <Label>Extracted resume evidence<Input type="file" accept=".json,application/json"
      disabled={busy} onChange={(event) => void read(event.currentTarget.files?.[0])} /></Label>
    {error && <p role="alert">{error}</p>}
    {source && <details><summary>Correct or omit extracted evidence</summary>
      <Label>Evidence JSON<Textarea value={source} rows={12} disabled={busy} onChange={(event) => {
        generation.current++; setSource(event.currentTarget.value); setAccepted(false); setCandidate(null); setStep("Review");
      }} /></Label>
      <Button type="button" disabled={busy} onClick={() => { setAccepted(false); setError(""); void review(source, ++generation.current); }}>Review corrected evidence</Button>
    </details>}
    {preview && candidate && <section>
      <p>{candidate.children.filter((node) => node.type === "section").length} sections</p>
      {candidate.warnings.length > 0 && <ul>{candidate.warnings.map((warning, index) => {
        const original = evidenceFromFile(JSON.parse(reviewedSource)).rows as Array<Record<string, unknown>>;
        const row = original.find((item) => item.sourceId === warning.sourceId);
        return <li key={index}>
          {warning.page ? `Page ${warning.page} · ` : ""}{warning.sourceId}: {warning.code.replaceAll("_", " ")}.
          <details><summary>Original evidence and proposed treatment</summary><pre>{JSON.stringify(row, null, 2)}</pre>
          <p>{warning.code.startsWith("link") ? "Link omitted from the candidate." :
            warning.code.includes("font") ? "Original font is not applied; the preview uses its configured font." :
            "Evidence remains visible where safe; unsupported structure or field association is not asserted."}</p></details>
        </li>;
      })}</ul>}
      <Label>Draft name<Input value={name} disabled={busy || replace} onChange={(event) => setName(event.currentTarget.value)} /></Label>
      {target && <Label><Checkbox type="button" aria-label={"Replace content in " + target.name} checked={replace} disabled={busy} onCheckedChange={(value) => { setReplace(value === true); setAccepted(false); }} />
        Replace content in {target.name} (staged for undo and explicit save)</Label>}
      <Label><Checkbox type="button" aria-label="I reviewed the candidate and its warnings" checked={accepted} disabled={busy} onCheckedChange={(value) => setAccepted(value === true)} />
        I reviewed the candidate and its warnings.</Label>

    </section>}
  </TransferDialog>;
}
