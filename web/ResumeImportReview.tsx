import {literalTexPaper,uniformPdfPaper} from "./import-paper.ts";
import {confirmedSourceContinuation} from "../packages/domain/source-continuation-evidence.ts";
import { useEffect, useRef, useState } from "react";
import { Button, Checkbox, Input, Label, Textarea } from "@unownone/destiny";
import { TransferDialog, TransferPaper, TransferSteps, type TransferState } from "./TransferUI.tsx";
import Preview from "./Preview.tsx";
import { layouts } from "../packages/templates/index.ts";
import { acceptKnownSectionBoundaries } from "./source-section-break.ts";
import type { PdfEvidence } from "./pdf-import.ts";
import type { TexProjectIssue } from "../packages/latex/project-import.ts";
import type { PaperSize, ResumeDraft } from "../packages/domain/types.ts";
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
  apply: (candidate: ResumeDraft, replacing: boolean, continuation?: {format:unknown;rows:unknown}) => Promise<void>;
}) {
  const operation = useRef<AbortController | null>(null);
  const selected = useRef<File | null>(null);
  const extras = useRef(new Map<string, Uint8Array>());
  const [source, setSource] = useState("");
  const [reviewedSource, setReviewedSource] = useState("");
  const [pdfSource, setPdfSource] = useState<Pick<PdfEvidence, "pages" | "warnings"> | null>(null);
  const [entries, setEntries] = useState<string[]>([]);
  const [entry, setEntry] = useState("");
  const [issues, setIssues] = useState<TexProjectIssue[]>([]);
  const [assetPath, setAssetPath] = useState("");
  const [rawProject, setRawProject] = useState(false);
  const [candidate, setCandidate] = useState<ImportStage | null>(null);
  const [step, setStep] = useState("Choose file");
  const [name, setName] = useState("Imported resume");
  const [error, setError] = useState("");
  const [accepted, setAccepted] = useState(false);
  const [replace, setReplace] = useState(false);
  const [preserveContinuation, setPreserveContinuation] = useState(false);
  const [corrected, setCorrected] = useState(false);
  const [sourcePaper,setSourcePaper]=useState<PaperSize>();
  const [preservePaper,setPreservePaper]=useState(false);
  const [preserveBreaks, setPreserveBreaks] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => () => { operation.current?.abort(); }, []);

  function beginOperation() {
    operation.current?.abort();
    const controller = new AbortController();
    operation.current = controller;
    return controller;
  }

  async function review(raw: string, signal: AbortSignal) {
    if (signal.aborted) return;
    setStep("Match");
    try {
      const next = await call("import_stage", evidenceFromFile(JSON.parse(raw)), signal);
      if (signal.aborted) return;
      setCandidate(next);
      setPreserveBreaks(false);
      setPreserveContinuation(false);
      setReviewedSource(raw);
      setStep("Review");
    } catch (err) {
      if (!signal.aborted) {
        setError(err instanceof Error ? err.message : "Import could not be staged.");
        setStep("Review");
      }
    }
  }

  async function read(file: File | undefined, choice?: string, recovery?: AbortController) {
    if (!file) return;
    const { signal } = recovery ?? beginOperation();
    if (signal.aborted) return;
    const projectFile = /\.(tex|zip)$/iu.test(file.name);
    setCandidate(null);
    setPdfSource(null);
    setSourcePaper(undefined);
    setPreservePaper(false);
    setSource("");
    setIssues([]);
    if (!recovery && choice === undefined) {
      setCorrected(false);
      selected.current = file;
      extras.current = new Map();
      setEntries([]);
      setEntry("");
      setAssetPath("");
      setRawProject(projectFile);
    }
    setError("");
    setAccepted(false);
    setStep("Read");
    try {
      let evidence: Record<string, unknown>;
      if (projectFile) {
        const { prepareTexImport } = await import("./tex-import-evidence.ts");
        const project = await prepareTexImport(file, { entry: choice, additionalFiles: extras.current, signal });
        signal.throwIfAborted();
        setEntries(project.entries);
        setEntry(project.entry ?? "");
        setIssues(project.issues);
        setStep("Review");
        if (!project.entries.length) throw Error("No TeX document entry was found.");
        if (!project.evidence) return;
        if (/\.tex$/iu.test(file.name) && !recovery && !extras.current.size) {
          const text=await file.text(); signal.throwIfAborted(); setSourcePaper(literalTexPaper(text));
        }
        evidence = evidenceFromFile(project.evidence);
      } else if (/\.pdf$/iu.test(file.name) || file.type === "application/pdf") {
        const { extractBrowserPdfEvidence } = await import("./pdf-import.ts");
        const result = await extractBrowserPdfEvidence(file, { signal });
        signal.throwIfAborted();
        setPdfSource({ pages: result.pages, warnings: result.warnings });
        setSourcePaper(uniformPdfPaper(result.pages));
        evidence = evidenceFromFile(result.evidence);
      } else {
        if (file.size > 1_000_000) throw Error("Evidence file must be under 1 MB.");
        const raw = await file.text();
        signal.throwIfAborted();
        evidence = evidenceFromFile(JSON.parse(raw));
      }
      const parsed = JSON.stringify(evidence, null, 2);
      setSource(parsed);
      await review(parsed, signal);
    } catch (err) {
      if (!signal.aborted) {
        setStep("Choose file");
        setError(err instanceof Error ? err.message : "Could not read the file.");
      }
    }
  }

  async function recover(additional: File | undefined) {
    const initial = selected.current;
    if (!additional || !initial) return;
    if (additional.size > 24 * 1024 * 1024) { setError("Project asset exceeds the size limit."); return; }
    // One cancellation scope covers reading the extra file, retrying the project, and staging evidence.
    const controller = beginOperation();
    const explicitPath = assetPath.trim();
    const choice = entry || undefined;
    setCandidate(null);
    setSource("");
    setAccepted(false);
    setError("");
    setStep("Read");
    try {
      const bytes = new Uint8Array(await additional.arrayBuffer());
      controller.signal.throwIfAborted();
      extras.current.set(explicitPath || additional.name, bytes);
      await read(initial, choice, controller);
    } catch (err) {
      if (!controller.signal.aborted) {
        setStep("Review");
        setError(err instanceof Error ? err.message : "Could not read project asset.");
      }
    }
  }

  const paperOption=!replace&&!corrected&&reviewedSource===source&&sourcePaper!==design.paper?sourcePaper:undefined;
  const currentDesign=replace?target?.design??design:preservePaper&&paperOption?{...design,paper:paperOption}:design;
  const columns = currentDesign.layout && layouts[currentDesign.layout]?.side ? 2 : 1;
  const withBreaks = candidate && reviewedSource === source
    ? acceptKnownSectionBoundaries(candidate.children, candidate.children, candidate.provenance, columns) : null;
  const canPreserve = !!withBreaks?.some((node, i) => node.pageBreakBefore && !candidate?.children[i]?.pageBreakBefore);
  const currentEvidence = candidate && reviewedSource === source && !corrected && source
    ? evidenceFromFile(JSON.parse(source)) : undefined;
  const continuation = !replace && columns===1 && currentEvidence?.format==="pdf" && candidate
    ? confirmedSourceContinuation(candidate.children,candidate.provenance) : null;
  const preview: ResumeDraft | null = candidate ? {
    id: "import-preview", folderId, revision: 0, children: preserveBreaks && canPreserve && withBreaks ? withBreaks : candidate.children,
    design: currentDesign, name,
  } : null;
  function dismiss() { if (!busy) { operation.current?.abort(); close(); } }
  const steps = ["Choose file", "Read", "Match", "Review"];
  const state: TransferState = busy || step === "Read" || step === "Match" ? "loading"
    : error ? "retry" : issues.some((issue) => issue.kind === "missing-content") ? "blocked"
    : candidate?.warnings.length || issues.length || pdfSource?.warnings.length || (!entry && entries.length > 1) ? "warning"
    : candidate ? "success" : "empty";
  return <TransferDialog open title="Import resume" stage={`Import resume · ${step}`} state={state} onClose={dismiss}
    dismissible={!busy} dismissOnOutside={false}
    preview={preview
      ? <div className="canvas" style={{ height: "min(54dvh, 600px)" }}><Preview draft={preview} readonly sourceContinuation={preserveContinuation && continuation ? {revision:0,...continuation} : undefined} /></div>
      : <TransferPaper working={state === "loading"}>No page to preview</TransferPaper>}
    actions={<><Button type="button" disabled={busy} onClick={dismiss}>Cancel</Button>
      {preview && candidate && <Button type="button" disabled={!accepted || busy || !name.trim() || reviewedSource !== source}
        onClick={async () => {
          setBusy(true); setError("");
          try { await apply({ ...preview, name: name.trim() }, replace, preserveContinuation && continuation && currentEvidence
            ? {format:currentEvidence.format,rows:currentEvidence.rows} : undefined); close(); }
          catch (err) { setError(err instanceof Error ? err.message : "Could not apply import."); }
          finally { setBusy(false); }
        }}>{replace ? "Stage replacement" : "Create private draft"}</Button>}</>}>
    <TransferSteps labels={steps} current={steps.indexOf(step)} />
    <Label>Extracted resume evidence or PDF, TeX, ZIP<Input type="file" accept=".json,.pdf,.tex,.zip,application/json,application/pdf,application/zip"
      disabled={busy} onChange={(event) => void read(event.currentTarget.files?.[0])} /></Label>
    <p>Original files are read on this device. Only extracted evidence is sent for review. PDF geometry and original project files stay on this device.</p>
    {rawProject && entries.length > 1 && <section aria-label="TeX document entry">
      <p>{entry ? "Document entry: " + entry : "Choose the document entry"}</p>
      {entries.map((option) => <Button type="button" disabled={busy || entry === option} key={option}
        onClick={() => { if (selected.current) void read(selected.current, option); }}>{option}</Button>)}
    </section>}
    {rawProject && issues.length > 0 && <section aria-label="TeX project issues">
      <ul>{issues.map((issue, index) => <li key={index}>{issue.file}:{issue.line} · {issue.message}</li>)}</ul>
      {issues.some((issue) => issue.kind === "missing-content") &&
        <p role="alert">Add missing content before continuing.</p>}
      {issues.some((issue) => issue.kind !== "unsupported") && <>
        <Label>Project-relative recovery path (optional)<Input value={assetPath} disabled={busy}
          onChange={(event) => setAssetPath(event.currentTarget.value)} /></Label>
        <Label>Add project asset and retry<Input type="file" disabled={busy}
          onChange={(event) => void recover(event.currentTarget.files?.[0])} /></Label>
      </>}
    </section>}
    {error && <p role="alert">{error}</p>}
    {pdfSource && <details><summary>Original PDF page geometry and warnings</summary>
      <p>Page dimensions and text positions are evidence only. The editable draft can reflow.</p>
      <ul>{pdfSource.pages.map((page) => <li key={page.page}><span>Page {page.page}: {page.widthPt} × {page.heightPt} pt</span>
        <ol>{page.rows.map((row) => <li key={row.sourceId}>{row.sourceId}: {row.bbox.join(", ")} pt</li>)}</ol>
      </li>)}</ul>
      {pdfSource.warnings.length > 0 && <ul>{pdfSource.warnings.map((warning) => <li key={warning.page + ":" + warning.code}>
        Page {warning.page}: {warning.code.replaceAll("_", " ")}</li>)}</ul>}
    </details>}
    {source && <details><summary>Correct or omit extracted evidence</summary>
      <Label>Evidence JSON<Textarea value={source} rows={12} disabled={busy} onChange={(event) => {
        operation.current?.abort(); setSource(event.currentTarget.value); setAccepted(false); setCandidate(null); setCorrected(true); setPreserveContinuation(false); setStep("Review");
      }} /></Label>
      <Button type="button" disabled={busy} onClick={() => { setAccepted(false); setError(""); void review(source, beginOperation().signal); }}>Review corrected evidence</Button>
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
      {target && <Label><Checkbox type="button" aria-label={"Replace content in " + target.name} checked={replace} disabled={busy} onCheckedChange={(value) => { setReplace(value === true); setPreservePaper(false); setPreserveContinuation(false); setPreserveBreaks(false); setAccepted(false); }} />
        Replace content in {target.name} (staged for undo and explicit save)</Label>}
      {paperOption && <Label><Checkbox type="button" aria-label={"Use source paper size: "+paperOption}
        checked={preservePaper} disabled={busy} onCheckedChange={(value)=>{setPreservePaper(value===true);setAccepted(false);}}/>
        Use source paper size: {paperOption} (margins stay as configured)</Label>}
      {continuation && <Label><Checkbox type="button" aria-label="Keep confirmed source continuation"
        checked={preserveContinuation} disabled={busy} onCheckedChange={(value) => {
          setPreserveContinuation(value === true); setAccepted(false);
        }} />Keep confirmed source continuation (private editor and direct PDF only)</Label>}
      {canPreserve && <Label><Checkbox type="button" aria-label="Keep confirmed source section breaks"
        checked={preserveBreaks} disabled={busy} onCheckedChange={(value) => {
          setPreserveBreaks(value === true); setAccepted(false);
        }} />Keep confirmed source section breaks (editable; other content can reflow)</Label>}
      <Label><Checkbox type="button" aria-label="I reviewed the candidate and its warnings" checked={accepted} disabled={busy} onCheckedChange={(value) => setAccepted(value === true)} />
        I reviewed the candidate and its warnings.</Label>

    </section>}
  </TransferDialog>;
}
