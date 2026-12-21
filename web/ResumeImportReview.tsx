import { useEffect, useRef, useState } from "react";
import { Button, Checkbox, Input, Label, NativeDialog, Textarea } from "@unownone/destiny";
import Preview from "./Preview.tsx";
import { prepareTexImport } from "./tex-import-evidence.ts";
import type { TexProjectIssue } from "../packages/latex/project-import.ts";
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
  const dialog = useRef<HTMLDialogElement>(null);
  const [source, setSource] = useState("");
  const [reviewedSource, setReviewedSource] = useState("");
  const [candidate, setCandidate] = useState<ImportStage | null>(null);
  const [step, setStep] = useState("Choose file");
  const [name, setName] = useState("Imported resume");
  const [error, setError] = useState("");
  const [accepted, setAccepted] = useState(false);
  const [replace, setReplace] = useState(false);
  const [busy, setBusy] = useState(false);
  const selected = useRef<File | null>(null);
  const extras = useRef(new Map<string, Uint8Array>());
  const [entries, setEntries] = useState<string[]>([]);
  const [entry, setEntry] = useState("");
  const [issues, setIssues] = useState<TexProjectIssue[]>([]);
  const [assetPath, setAssetPath] = useState("");
  const [rawProject, setRawProject] = useState(false);
  useEffect(() => {
    dialog.current?.showModal();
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
  async function read(file: File | undefined, choice?: string, retry = false) {
    if (!file) return;
    const token = ++generation.current;
    setCandidate(null);
    setSource("");
    setIssues([]);
    if (!retry) {
      selected.current = file;
      extras.current = new Map();
      setEntries([]);
      setEntry("");
      setAssetPath("");
      setRawProject(/\.(tex|zip)$/i.test(file.name));
    }
    setError("");
    setAccepted(false);
    setStep("Read");
    try {
      if (/\.(tex|zip)$/i.test(file.name)) {
        const project = await prepareTexImport(file, { entry: choice, additionalFiles: extras.current });
        if (token !== generation.current) return;
        setEntries(project.entries);
        setEntry(project.entry ?? "");
        setIssues(project.issues);
        setStep("Review");
        if (!project.entries.length) throw Error("No TeX document entry was found.");
        if (project.evidence) {
          const staged = JSON.stringify(project.evidence, null, 2);
          setSource(staged);
          await review(staged, token);
        }
        return;
      }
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
  return <NativeDialog ref={dialog} aria-label="Import resume" onCancel={(event) => { event.preventDefault(); dismiss(); }}>
    <h2>Import resume</h2>
    <p role="status">Choose file → Read → Match → Review · {step}</p>
    <p>Choose extracted resume evidence, a TeX source, or a ZIP project.</p>
    <Label>Extracted resume evidence<Input type="file" accept=".json,.tex,.zip,application/json,application/zip"
      disabled={busy} onChange={(event) => void read(event.currentTarget.files?.[0])} /></Label>
    {rawProject && entries.length > 1 && <section aria-label="TeX document entry">
      <p>{entry ? "Document entry: " + entry : "Choose the document entry"}</p>
      {entries.map((option) => <Button type="button" disabled={busy || entry === option} key={option}
        onClick={() => { if (selected.current) void read(selected.current, option, true); }}>{option}</Button>)}
    </section>}
    {rawProject && issues.length > 0 && <section aria-label="TeX project issues">
      <ul>{issues.map((issue, index) => <li key={index}>{issue.file}:{issue.line} · {issue.message}</li>)}</ul>
      {issues.some((issue) => issue.kind === "missing-content") &&
        <p role="alert">Add missing content before continuing.</p>}
      {issues.some((issue) => issue.kind !== "unsupported") && <>
        <Label>Project-relative recovery path (optional)<Input value={assetPath} disabled={busy}
          onChange={(event) => setAssetPath(event.currentTarget.value)} /></Label>
        <Label>Add project asset and retry<Input type="file" disabled={busy} onChange={async (event) => {
          const additional = event.currentTarget.files?.[0];
          const initial = selected.current;
          if (!additional || !initial) return;
          const token = ++generation.current;
          const explicitPath = assetPath.trim();
          const choice = entry;
          if (additional.size > 24 * 1024 * 1024) { setError("Project asset exceeds the size limit."); return; }
          setCandidate(null); setSource(""); setAccepted(false); setStep("Read");
          try {
            const bytes = new Uint8Array(await additional.arrayBuffer());
            if (token !== generation.current || initial !== selected.current) return;
            extras.current.set(explicitPath || additional.name, bytes);
            void read(initial, choice || undefined, true);
          } catch (err) {
            if (token === generation.current) { setStep("Review"); setError(err instanceof Error ? err.message : "Could not read project asset."); }
          }
        }} /></Label>
      </>}
    </section>}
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
      <div className="canvas" style={{ height: "min(54vh, 600px)" }}><Preview draft={preview} readonly /></div>
      <Label>Draft name<Input value={name} disabled={busy || replace} onChange={(event) => setName(event.currentTarget.value)} /></Label>
      {target && <Label><Checkbox type="button" aria-label={"Replace content in " + target.name} checked={replace} disabled={busy} onCheckedChange={(value) => { setReplace(value === true); setAccepted(false); }} />
        Replace content in {target.name} (staged for undo and explicit save)</Label>}
      <Label><Checkbox type="button" aria-label="I reviewed the candidate and its warnings" checked={accepted} disabled={busy} onCheckedChange={(value) => setAccepted(value === true)} />
        I reviewed the candidate and its warnings.</Label>
      <Button type="button" disabled={!accepted || busy || !name.trim() || reviewedSource !== source}
        onClick={async () => {
          setBusy(true); setError("");
          try { await apply({ ...preview, name: name.trim() }, replace); close(); }
          catch (err) { setError(err instanceof Error ? err.message : "Could not apply import."); }
          finally { setBusy(false); }
        }}>{replace ? "Stage replacement" : "Create private draft"}</Button>
    </section>}
    <Button type="button" disabled={busy} onClick={dismiss}>Cancel</Button>
  </NativeDialog>;
}
