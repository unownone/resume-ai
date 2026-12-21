import { useEffect, useRef, useState } from "react";
import { Button, Checkbox, Input, Label, NativeDialog, Textarea } from "@unownone/destiny";
import Preview from "./Preview.tsx";
import type { ResumeDraft } from "../packages/domain/types.ts";
import type { ImportStage, WorkspaceCall } from "./workspace-actions.ts";
import type { PdfEvidence } from "./pdf-import.ts";
import { proposePdfGeometry } from "./pdf-import-evidence.ts";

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
  function clearMeasuredSizes() { setMeasuredSizes(new Map()); setUseMeasuredSizes(false); }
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
        const {provenance} = next as ImportStage & {
          provenance?: Array<{sourceId:string;blockId:string;page?:number}>;
        };
        const proposal = proposePdfGeometry(localPdf,Array.isArray(provenance) ? provenance : []);
        const sizes = new Map<string,number>();
        for (const {sourceId,blockId,sizePt} of proposal.typography) {
          const original = localPdf.evidence.rows.find(row=>row.sourceId===sourceId);
          const staged = next.children.find(node=>node.id===blockId);
          if (staged?.type==="paragraph" && original?.kind==="paragraph" &&
              staged.text===original.runs.map(run=>run.text).join("")) sizes.set(blockId,sizePt);
        }
        setMeasuredSizes(sizes);
      }
      setCandidate(next);
      setReviewedSource(raw);
      setStep("Review");
    } catch (err) {
      if (token === generation.current) { setError(err instanceof Error ? err.message : "Import could not be staged."); setStep("Review"); }
    }
  }
  async function read(file: File | undefined) {
    if (!file) return;
    extraction.current?.abort();
    const controller = new AbortController();
    extraction.current = controller;
    const token = ++generation.current;
    setCandidate(null);
    clearMeasuredSizes();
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

  const preview: ResumeDraft | null = candidate ? {
    id: "import-preview", folderId, revision: 0,
    children: useMeasuredSizes && !replace ? candidate.children.map(node=>{
      const size=measuredSizes.get(node.id);
      return size===undefined ? node : {...node,typography:{...node.typography,size}};
    }) : candidate.children,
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
        generation.current++; clearMeasuredSizes(); setSource(event.currentTarget.value); setAccepted(false); setCandidate(null); setStep("Review");
      }} /></Label>
      <Button type="button" disabled={busy} onClick={() => { clearMeasuredSizes(); setAccepted(false); setCandidate(null); setError(""); void review(source, ++generation.current); }}>Review corrected evidence</Button>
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
      {!replace && measuredSizes.size > 0 && <Label>
        <Checkbox type="button" aria-label="Use measured PDF text sizes" checked={useMeasuredSizes} disabled={busy}
          onCheckedChange={(value) => { setUseMeasuredSizes(value===true); setAccepted(false); }} />
        Use measured PDF text sizes. Keeps the current font and page settings.
      </Label>}
      <div className="canvas" style={{ height: "min(54vh, 600px)" }}><Preview draft={preview} readonly /></div>
      <Label>Draft name<Input value={name} disabled={busy || replace} onChange={(event) => setName(event.currentTarget.value)} /></Label>
      {target && <Label><Checkbox type="button" aria-label={"Replace content in " + target.name} checked={replace} disabled={busy} onCheckedChange={(value) => { setReplace(value === true); setUseMeasuredSizes(false); setAccepted(false); }} />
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
