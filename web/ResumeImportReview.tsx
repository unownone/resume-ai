import { literalTexPaper, uniformPdfPaper } from "./import-paper.ts";
import {confirmedSourceContinuation} from "../packages/domain/source-continuation-evidence.ts";
import { useEffect, useRef, useState } from "react";
import { Button, Checkbox, Input, Label, Textarea } from "@unownone/destiny";
import { TransferDialog, TransferFileTile, TransferFinding, TransferPaper, TransferSteps, TransferSummary, type TransferState } from "./TransferUI.tsx";
import Preview from "./Preview.tsx";
import { describeImportWarning, indexReviewBlocks, omitImportWarning, reviewSectionCounts, type WarningReview } from "./import-warning-review.ts";
import { layouts } from "../packages/templates/index.ts";
import { acceptKnownSectionBoundaries } from "./source-section-break.ts";
import type { PdfEvidence } from "./pdf-import.ts";
import { proposePdfGeometry } from "./pdf-import-evidence.ts";
import { suggestPdfRoles } from "./pdf-role-suggestions.ts";
import type { TexProjectIssue } from "../packages/latex/project-import.ts";
import type { PaperSize, ResumeDraft, ResumeNode } from "../packages/domain/types.ts";
import type { ImportStage, WorkspaceCall } from "./workspace-actions.ts";

export function evidenceFromFile(value: unknown): Record<string, unknown> {
  const object = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
  const input = object(value) && object(value.evidence) ? value.evidence : value;
  if (!object(input) || !Array.isArray(input.rows) || typeof input.format !== "string")
    throw Error("Choose an extracted resume evidence JSON file.");
  return { format: input.format, rows: input.rows };
}

type PdfChoices = {
  original: ImportStage;
  sizes: ReadonlyMap<string, number>;
  sections: Array<{ sourceId: string; blockId: string }>;
};

function sourceOrder(nodes: readonly ResumeNode[]): ResumeNode[] {
  return nodes.flatMap(node => [node, ...sourceOrder(node.children ?? [])]);
}
function pdfReviewChoices(source: PdfEvidence, candidate: ImportStage): PdfChoices {
  const sizes = new Map<string, number>();
  const rows = sourceOrder(candidate.children);
  for (const { sourceId, blockId, sizePt } of proposePdfGeometry(source, candidate.provenance).typography) {
    const original = source.evidence.rows.find(row => row.sourceId === sourceId);
    const staged = rows.find(node => node.id === blockId);
    if (staged?.type === "paragraph" && original?.kind === "paragraph" &&
        staged.text === original.runs.map(run => run.text).join("")) sizes.set(blockId, sizePt);
  }
  return { original: candidate, sizes,
    sections: suggestPdfRoles(source, candidate.provenance).suggestions.filter(item => item.role === "section") };
}

export default function ResumeImportReview({ call, folderId, target, design, close, apply }: {
  call: WorkspaceCall; folderId: string; design: ResumeDraft["design"]; target?: ResumeDraft; close: () => void;
  apply: (candidate: ResumeDraft, replacing: boolean, continuation?: {format:unknown;rows:unknown}) => Promise<void>;
}) {
  const operation = useRef<AbortController | null>(null);
  const evidenceDetails = useRef<HTMLDetailsElement>(null);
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
  const [sourcePaper, setSourcePaper] = useState<PaperSize>();
  const [preservePaper, setPreservePaper] = useState(false);
  const [pdfChoices, setPdfChoices] = useState<PdfChoices | null>(null);
  const [useMeasuredSizes, setUseMeasuredSizes] = useState(false);
  const [useSuggestedSections, setUseSuggestedSections] = useState(false);
  const [stagingHeadings, setStagingHeadings] = useState(false);
  const [corrected, setCorrected] = useState(false);
  const [preserveBreaks, setPreserveBreaks] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => () => { operation.current?.abort(); }, []);

  function beginOperation() {
    operation.current?.abort();
    const controller = new AbortController();
    operation.current = controller;
    return controller;
  }

  function discardSourceChoices() {
    setSourcePaper(undefined);
    setPreservePaper(false);
    setPdfChoices(null);
    setUseMeasuredSizes(false);
    setUseSuggestedSections(false);
    setStagingHeadings(false);
    setPreserveBreaks(false);
    setPreserveContinuation(false);
  }

  async function review(raw: string, signal: AbortSignal, localPdf?: PdfEvidence) {
    if (signal.aborted) return;
    setStep("Match");
    try {
      const next = await call("import_stage", evidenceFromFile(JSON.parse(raw)), signal);
      if (signal.aborted) return;
      setCandidate(next);
      setPdfChoices(localPdf ? pdfReviewChoices(localPdf, next) : null);
      setUseMeasuredSizes(false);
      setUseSuggestedSections(false);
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

  async function normalizeSections(enabled: boolean) {
    if (busy || stagingHeadings || replace || !pdfChoices?.sections.length || source !== reviewedSource || corrected) return;
    setAccepted(false);
    setError("");
    setPreserveBreaks(false);
    setPreserveContinuation(false);
    setUseMeasuredSizes(false);
    const original = pdfChoices.original;
    if (!enabled) {
      setUseSuggestedSections(false);
      setCandidate(original);
      return;
    }
    const { signal } = beginOperation();
    setStagingHeadings(true);
    setStep("Match");
    try {
      const raw = evidenceFromFile(JSON.parse(source));
      const selectedIds = new Set(pdfChoices.sections.map(choice => choice.sourceId));
      const selectedBlocks = new Set(pdfChoices.sections.map(choice => choice.blockId));
      const next = await call("import_stage", { format: raw.format, rows: (raw.rows as Record<string, unknown>[]).map(row =>
        typeof row.sourceId === "string" && row.kind === "paragraph" && selectedIds.has(row.sourceId)
          ? { ...row, kind: "heading" } : row) }, signal);
      signal.throwIfAborted();
      const before = sourceOrder(original.children), after = sourceOrder(next.children);
      if (before.length !== after.length || after.some((node, index) => {
        const prior = before[index];
        return node.id !== prior.id || node.text !== prior.text || node.dates !== prior.dates ||
          node.type !== (selectedBlocks.has(prior.id) ? "section" : prior.type) ||
          JSON.stringify(node.typography) !== JSON.stringify(prior.typography) ||
          JSON.stringify(node.richText) !== JSON.stringify(prior.richText);
      })) throw Error("Suggested sections changed the extracted content or order. The original draft is still selected.");
      setCandidate(next);
      setUseSuggestedSections(true);
    } catch (err) {
      if (!signal.aborted) {
        setCandidate(original);
        setUseSuggestedSections(false);
        setError(err instanceof Error ? err.message : "Could not review suggested sections.");
      }
    } finally {
      if (!signal.aborted) {
        setStagingHeadings(false);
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
    discardSourceChoices();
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
      let localPdf: PdfEvidence | undefined;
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
          const text = await file.text();
          signal.throwIfAborted();
          setSourcePaper(literalTexPaper(text));
        }
        evidence = evidenceFromFile(project.evidence);
      } else if (/\.pdf$/iu.test(file.name) || file.type === "application/pdf") {
        const { extractBrowserPdfEvidence } = await import("./pdf-import.ts");
        const result = await extractBrowserPdfEvidence(file, { signal });
        signal.throwIfAborted();
        localPdf = result;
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
      await review(parsed, signal, localPdf);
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

  const paperOption = !replace && !corrected && reviewedSource === source && sourcePaper !== design.paper
    ? sourcePaper : undefined;
  const paperSelected = preservePaper && !!paperOption;
  const currentDesign = replace ? target?.design ?? design : preservePaper && paperOption ? { ...design, paper: paperOption } : design;
  const columns = currentDesign.layout && layouts[currentDesign.layout]?.side ? 2 : 1;
  const withBreaks = candidate && reviewedSource === source && !corrected && !useSuggestedSections
    ? acceptKnownSectionBoundaries(candidate.children, candidate.children, candidate.provenance, columns) : null;
  const canPreserve = !!withBreaks?.some((node, i) => node.pageBreakBefore && !candidate?.children[i]?.pageBreakBefore);
  const currentEvidence = candidate && reviewedSource === source && !corrected && source
    ? evidenceFromFile(JSON.parse(source)) : undefined;
  // Private continuation is issued only for the unchanged confirmed candidate and layout.
  const continuation = !replace && !paperSelected && !useMeasuredSizes && !useSuggestedSections && !preserveBreaks &&
    columns === 1 && currentEvidence?.format === "pdf" && candidate
    ? confirmedSourceContinuation(candidate.children, candidate.provenance) : null;
  function applyMeasuredSizes(nodes: ResumeNode[]): ResumeNode[] {
    return nodes.map(node => {
      const size = node.type === "paragraph" ? pdfChoices?.sizes.get(node.id) : undefined;
      return { ...node, ...(size === undefined ? {} : { typography: { ...node.typography, size } }),
        ...(node.children ? { children: applyMeasuredSizes(node.children) } : {}) };
    });
  }
  const chosenChildren = candidate && (preserveBreaks && canPreserve && withBreaks ? withBreaks : candidate.children);
  const preview: ResumeDraft | null = chosenChildren ? {
    id: "import-preview", folderId, revision: 0,
    children: useMeasuredSizes && !replace ? applyMeasuredSizes(chosenChildren) : chosenChildren,
    design: currentDesign, name,
  } : null;
  const sourceEvidence = candidate ? evidenceFromFile(JSON.parse(reviewedSource)) : null;
  const rows = sourceEvidence?.rows as Record<string, unknown>[] | undefined;
  const blocks = preview ? indexReviewBlocks(preview.children) : null;
  const counts = preview ? reviewSectionCounts(preview.children) : [];

  function focusEvidence() {
    const details = evidenceDetails.current;
    if (!details) return;
    details.open = true;
    details.querySelector("textarea")?.focus();
  }
  function editEvidence(value: string) {
    operation.current?.abort();
    setSource(value);
    setAccepted(false);
    setCandidate(null);
    setCorrected(true);
    discardSourceChoices();
    setError("");
    setStep("Review");
  }
  function omit(warning: ImportStage["warnings"][number], omission: NonNullable<WarningReview["omission"]>) {
    if (!sourceEvidence || reviewedSource !== source) return;
    try {
      editEvidence(JSON.stringify(omitImportWarning(sourceEvidence, warning, omission.kind), null, 2));
      focusEvidence();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not omit the source evidence.");
    }
  }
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
      {preview && candidate && <Button type="button" disabled={!accepted || busy || stagingHeadings || !name.trim() || reviewedSource !== source}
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
    {selected.current && <TransferFileTile name={selected.current.name} detail={`${Math.max(1, Math.ceil(selected.current.size / 1024))} KB`} />}
    <p>Original files are read on this device. Only extracted evidence is sent for review. PDF geometry and original project files stay on this device.</p>
    {rawProject && entries.length > 1 && <section aria-label="TeX document entry">
      <p>{entry ? "Document entry: " + entry : "Choose the document entry"}</p>
      {entries.map((option) => <Button type="button" disabled={busy || entry === option} key={option}
        onClick={() => { if (selected.current) void read(selected.current, option); }}>{option}</Button>)}
    </section>}
    {rawProject && issues.length > 0 && <section aria-label="TeX project issues">
      <ul>{issues.map((issue, index) => <li key={index}>
        <TransferFinding severity={issue.kind === "missing-content" ? "blocked" : "warning"} title={`${issue.file}:${issue.line}`}>{issue.message}</TransferFinding>
      </li>)}</ul>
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
    {source && <details ref={evidenceDetails}><summary>Correct or omit extracted evidence</summary>
      <p>Correct only facts supported by the source, then review again. Do not guess a date or link.</p>
      <Label>Evidence JSON<Textarea value={source} rows={12} disabled={busy}
        onChange={(event) => editEvidence(event.currentTarget.value)} /></Label>
      <Button type="button" disabled={busy} onClick={() => { editEvidence(source); void review(source, beginOperation().signal); }}>Review corrected evidence</Button>
    </details>}
    {preview && candidate && <section aria-label="Candidate review">
      <TransferSummary items={[{ label: "Contents", value: `${counts.length} sections` }]} />
      {counts.length > 0 && <details><summary>Blocks per section</summary>
        <ul>{counts.map(({ id, label, count }) => <li key={id}>{label}: {count} {count === 1 ? "block" : "blocks"}</li>)}</ul>
      </details>}
      {candidate.warnings.length > 0 && <ul aria-label="Import warnings">{candidate.warnings.map((warning, index) => {
        const row = rows?.find((item) => item.sourceId === warning.sourceId);
        const details = describeImportWarning(warning, row, blocks?.get(warning.blockId), currentDesign.font ?? "default");
        const location = (warning.page ? "Page " + warning.page + " · " : "") + warning.sourceId +
          (warning.runIndex === undefined ? "" : " · text run " + (warning.runIndex + 1));
        const omission = details.omission;
        return <li key={index}>
          <details>
            <summary>{location}: {warning.code.replaceAll("_", " ")}.</summary>
            <dl>
              <div><dt>Original</dt><dd>{details.original}</dd></div>
              <div><dt>Proposed</dt><dd>{details.proposed}</dd></div>
              <div><dt>Impact</dt><dd>{details.impact}</dd></div>
            </dl>
            <Button type="button" disabled={busy} onClick={focusEvidence}>Edit this source evidence</Button>
            {omission && <Button type="button" disabled={busy || (omission.kind === "row" && (rows?.length ?? 0) <= 1)}
              onClick={() => omit(warning, omission)}>{omission.label}</Button>}
          </details>
        </li>;
      })}</ul>}
      <Label>Draft name<Input value={name} disabled={busy || replace} onChange={(event) => setName(event.currentTarget.value)} /></Label>
      {target && <Label><Checkbox type="button" aria-label={"Replace content in " + target.name}
        checked={replace} disabled={busy || stagingHeadings} onCheckedChange={(value) => {
          if (value === true && useSuggestedSections && pdfChoices) setCandidate(pdfChoices.original);
          setReplace(value === true); setUseMeasuredSizes(false); setUseSuggestedSections(false);
          setPreservePaper(false); setPreserveContinuation(false); setPreserveBreaks(false); setAccepted(false);
        }} />Replace content in {target.name} (staged for undo and explicit save)</Label>}
      {paperOption && <Label><Checkbox type="button" aria-label={"Use source paper size: " + paperOption}
        checked={preservePaper} disabled={busy || stagingHeadings} onCheckedChange={(value) => {
          setPreservePaper(value === true); setPreserveContinuation(false); setAccepted(false);
        }} />Use source paper size: {paperOption} (margins stay as configured)</Label>}
      {!replace && !!pdfChoices?.sections.length && <Label>
        <Checkbox type="button" aria-label="Use suggested PDF section headings" checked={useSuggestedSections}
          disabled={busy || stagingHeadings} onCheckedChange={(value) => void normalizeSections(value === true)} />
        Use suggested PDF section headings ({pdfChoices.sections.length}). This groups the following lines without changing their wording or links.
      </Label>}
      {!replace && !!pdfChoices?.sizes.size && <Label>
        <Checkbox type="button" aria-label="Use measured PDF text sizes" checked={useMeasuredSizes}
          disabled={busy || stagingHeadings} onCheckedChange={(value) => {
            setUseMeasuredSizes(value === true); setPreserveContinuation(false); setAccepted(false);
          }} />Use measured PDF text sizes. Keeps the current font and page settings.
      </Label>}
      {continuation && <Label><Checkbox type="button" aria-label="Keep confirmed source continuation"
        checked={preserveContinuation} disabled={busy} onCheckedChange={(value) => {
          setPreserveContinuation(value === true); setAccepted(false);
        }} />Keep confirmed source continuation (private editor and direct PDF only)</Label>}
      {canPreserve && <Label><Checkbox type="button" aria-label="Keep confirmed source section breaks"
        checked={preserveBreaks} disabled={busy || stagingHeadings} onCheckedChange={(value) => {
          setPreserveBreaks(value === true); setPreserveContinuation(false); setAccepted(false);
        }} />Keep confirmed source section breaks (editable; other content can reflow)</Label>}
      <Label><Checkbox type="button" aria-label="I reviewed the candidate and its warnings" checked={accepted} disabled={busy} onCheckedChange={(value) => setAccepted(value === true)} />
        I reviewed the candidate and its warnings.</Label>

    </section>}
  </TransferDialog>;
}
