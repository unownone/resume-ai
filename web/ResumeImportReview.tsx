import { useEffect, useRef, useState } from "react";
import { Button, Checkbox, Input, Label, NativeDialog, Textarea } from "@unownone/destiny";
import Preview from "./Preview.tsx";
import type { ResumeDraft, ResumeNode } from "../packages/domain/types.ts";
import type { ImportStage, WorkspaceCall } from "./workspace-actions.ts";
import type { PdfEvidence } from "./pdf-import.ts";
import { proposePdfGeometry } from "./pdf-import-evidence.ts";
import { suggestPdfRoles } from "./pdf-role-suggestions.ts";

export function evidenceFromFile(value: unknown): Record<string, unknown> {
  const object = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
  const input = object(value) && object(value.evidence) ? value.evidence : value;
  if (!object(input) || !Array.isArray(input.rows) || typeof input.format !== "string")
    throw Error("Choose an extracted resume evidence JSON file.");
  return { format: input.format, rows: input.rows };
}

function sourceOrder(nodes:readonly ResumeNode[]):ResumeNode[] {
  return nodes.flatMap(node=>[node,...sourceOrder(node.children ?? [])]);
}

export default function ResumeImportReview({ call, folderId, target, design, close, apply }: {
  call: WorkspaceCall; folderId: string; design: ResumeDraft["design"]; target?: ResumeDraft; close: () => void;
  apply: (candidate: ResumeDraft, replacing: boolean) => Promise<void>;
}) {
  const generation = useRef(0);
  const extraction = useRef<AbortController | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [source, setSource] = useState("");
  const [pdfSource, setPdfSource] = useState<Pick<PdfEvidence, "pages" | "warnings"> | null>(null);
  const [reviewedSource, setReviewedSource] = useState("");
  const [candidate, setCandidate] = useState<ImportStage | null>(null);
  const [step, setStep] = useState("Choose file");
  const [name, setName] = useState("Imported resume");
  const [error, setError] = useState("");
  const [accepted, setAccepted] = useState(false);
  const [measuredSizes, setMeasuredSizes] = useState<ReadonlyMap<string,number>>(new Map());
  const [useMeasuredSizes, setUseMeasuredSizes] = useState(false);
  const [sectionChoices, setSectionChoices] = useState<Array<{sourceId:string;blockId:string}>>([]);
  const [originalCandidate,setOriginalCandidate] = useState<ImportStage|null>(null);
  const [useSuggestedSections,setUseSuggestedSections] = useState(false);
  function resetPdfChoices() {
    setMeasuredSizes(new Map()); setUseMeasuredSizes(false);
    setSectionChoices([]); setOriginalCandidate(null); setUseSuggestedSections(false);
  }
  const [replace, setReplace] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    dialog.current?.showModal();
    return () => { extraction.current?.abort(); generation.current++; };
  }, []);

  async function review(raw: string, token: number, localPdf?: PdfEvidence) {
    if (token !== generation.current) return;
    setStep("Match");
    try {
      const next = await call("import_stage", evidenceFromFile(JSON.parse(raw)));
      if (token !== generation.current) return;
      if (localPdf) {
        const proposal = proposePdfGeometry(localPdf,next.provenance ?? []);
        const sizes = new Map<string,number>();
        for (const {sourceId,blockId,sizePt} of proposal.typography) {
          const original = localPdf.evidence.rows.find(row=>row.sourceId===sourceId);
          const staged = next.children.find(node=>node.id===blockId);
          if (staged?.type==="paragraph" && original?.kind==="paragraph" &&
              staged.text===original.runs.map(run=>run.text).join("")) sizes.set(blockId,sizePt);
        }
        setMeasuredSizes(sizes);
        const sections = suggestPdfRoles(localPdf,next.provenance ?? []).suggestions
          .filter(item=>item.role==="section");
        if (sections.length) {
          setOriginalCandidate(next);
          setSectionChoices(sections);
        }
      }
      setCandidate(next);
      setReviewedSource(raw);
      setStep("Review");
    } catch (err) {
      if (token === generation.current) { setError(err instanceof Error ? err.message : "Import could not be staged."); setStep("Review"); }
    }
  }
  async function normalizeSections(enabled:boolean) {
    if (busy || replace || !originalCandidate || !sectionChoices.length || source!==reviewedSource) return;
    setAccepted(false);
    setError("");
    if (!enabled) {
      setUseSuggestedSections(false); setCandidate(originalCandidate); return;
    }
    const token=++generation.current;
    setBusy(true);
    try {
      const raw=evidenceFromFile(JSON.parse(source));
      const selectedIds=new Set(sectionChoices.map(choice=>choice.sourceId));
      const selectedBlocks=new Set(sectionChoices.map(choice=>choice.blockId));
      const next=await call("import_stage",{format:raw.format,rows:(raw.rows as Record<string,unknown>[]).map(row=>
        typeof row.sourceId==="string" && row.kind==="paragraph" && selectedIds.has(row.sourceId)
          ? {...row,kind:"heading"} : row)});
      if (token!==generation.current) return;
      const before=sourceOrder(originalCandidate.children), after=sourceOrder(next.children);
      if (before.length!==after.length || after.some((node,index)=>{
        const prior=before[index];
        return node.id!==prior.id || node.text!==prior.text ||
          node.type!==(selectedBlocks.has(prior.id) ? "section" : prior.type) ||
          JSON.stringify(node.richText)!==JSON.stringify(prior.richText);
      })) throw new Error("Suggested sections changed the extracted content or order. The original draft is still selected.");
      setCandidate(next); setUseSuggestedSections(true);
    } catch(err) {
      if (token===generation.current) { setCandidate(originalCandidate); setUseSuggestedSections(false);
        setError(err instanceof Error ? err.message : "Could not review suggested sections."); }
    } finally {
      if (token===generation.current) setBusy(false);
    }
  }

  async function read(file: File | undefined) {
    if (!file) return;
    extraction.current?.abort();
    const controller = new AbortController();
    extraction.current = controller;
    const token = ++generation.current;
    setCandidate(null);
    resetPdfChoices();
    setPdfSource(null);
    setSource("");
    setError("");
    setAccepted(false);
    setStep("Read");
    try {
      let evidence: Record<string, unknown>;
      let localPdf: PdfEvidence | undefined;
      if (/\.pdf$/iu.test(file.name) || file.type === "application/pdf") {
        const { extractBrowserPdfEvidence } = await import("./pdf-import.ts");
        const result = await extractBrowserPdfEvidence(file, { signal: controller.signal });
        if (token !== generation.current) return;
        localPdf = result;
        setPdfSource({ pages: result.pages, warnings: result.warnings });
        evidence = evidenceFromFile(result.evidence);
      } else {
        if (file.size > 1_000_000) throw Error("Evidence file must be under 1 MB.");
        const raw = await file.text();
        if (token !== generation.current) return;
        evidence = evidenceFromFile(JSON.parse(raw));
      }
      const parsed = JSON.stringify(evidence, null, 2);
      setSource(parsed);
      await review(parsed, token, localPdf);
    } catch (err) {
      if (token === generation.current) { setStep("Choose file"); setError(err instanceof Error ? err.message : "Could not read the file."); }
    } finally {
      if (extraction.current === controller) extraction.current = null;
    }
  }

  const applyMeasuredSizes = (nodes:ResumeNode[]):ResumeNode[] => nodes.map(node=>{
    const size=measuredSizes.get(node.id);
    return {...node,...(size===undefined ? {} : {typography:{...node.typography,size}}),
      ...(node.children ? {children:applyMeasuredSizes(node.children)} : {})};
  });
  const preview: ResumeDraft | null = candidate ? {
    id: "import-preview", folderId, revision: 0,
    children: useMeasuredSizes && !replace ? applyMeasuredSizes(candidate.children) : candidate.children,
    design: replace ? target?.design ?? design : design, name,
  } : null;
  function dismiss() { if (!busy) { extraction.current?.abort(); generation.current++; close(); } }
  return <NativeDialog ref={dialog} aria-label="Import resume" onCancel={(event) => { event.preventDefault(); dismiss(); }}>
    <h2>Import resume</h2>
    <p role="status">Choose file → Read → Match → Review · {step}</p>
    <Label>Extracted resume evidence or PDF<Input type="file" accept=".json,.pdf,application/json,application/pdf"
      disabled={busy} onChange={(event) => void read(event.currentTarget.files?.[0])} /></Label>
    <p>PDF files are read on this device. Only extracted evidence, such as text and links, is sent for review. The original file and geometry stay on this device.</p>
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
        generation.current++; resetPdfChoices(); setSource(event.currentTarget.value); setAccepted(false); setCandidate(null); setStep("Review");
      }} /></Label>
      <Button type="button" disabled={busy} onClick={() => { resetPdfChoices(); setAccepted(false); setCandidate(null); setError(""); void review(source, ++generation.current); }}>Review corrected evidence</Button>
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
      {!replace && sectionChoices.length > 0 && <Label>
        <Checkbox type="button" aria-label="Use suggested PDF section headings" checked={useSuggestedSections} disabled={busy}
          onCheckedChange={(value) => { void normalizeSections(value===true); }} />
        Use suggested PDF section headings ({sectionChoices.length}). This groups the following lines without changing their wording or links.
      </Label>}
      {!replace && measuredSizes.size > 0 && <Label>
        <Checkbox type="button" aria-label="Use measured PDF text sizes" checked={useMeasuredSizes} disabled={busy}
          onCheckedChange={(value) => { setUseMeasuredSizes(value===true); setAccepted(false); }} />
        Use measured PDF text sizes. Keeps the current font and page settings.
      </Label>}
      <div className="canvas" style={{ height: "min(54vh, 600px)" }}><Preview draft={preview} readonly /></div>
      <Label>Draft name<Input value={name} disabled={busy || replace} onChange={(event) => setName(event.currentTarget.value)} /></Label>
      {target && <Label><Checkbox type="button" aria-label={"Replace content in " + target.name} checked={replace} disabled={busy} onCheckedChange={(value) => { setReplace(value === true); setUseMeasuredSizes(false); setAccepted(false); if (value === true && originalCandidate) { setCandidate(originalCandidate); setUseSuggestedSections(false); } }} />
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
