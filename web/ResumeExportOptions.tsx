import { hasPrivateUseText } from "./pdf-private-use.ts";
import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { Button, Checkbox, ChoiceCards, Collapsible, CollapsibleContent, CollapsibleTrigger, CompactField, FieldLegend, FieldSet, Input, Label, NativeSelect, NativeSelectOption, ResponsiveActionDialog } from "@unownone/destiny";
import { ChevronRight, FileCode, FileDown, FileText, FileType, SlidersHorizontal } from "lucide-react";
import { layouts } from "../packages/templates/index.ts";
import type { ResumeDraft, PaperSize } from "../packages/domain/types.ts";
import type { ResumeExportFormat } from "../packages/domain/export-selection.ts";
import { ResumeWordExport } from "./ResumeWordExport.tsx";
import { ResumeLatexExport } from "./ResumeLatexExport.tsx";
import { requestedPortableFamilies, portableReferencedFamilies } from "../packages/latex/portable-fonts.ts";
import { selectResumeExport } from "../packages/domain/export-selection.ts";
import Preview, { capturePrintPages } from "./Preview.tsx";
import ResumePdfExport from "./ResumePdfExport.tsx";
import { captureAnalyticsEvent } from "./analytics.ts";
import "./resume-export-ui.css";

const choices = [
  { value: "pdf", label: "PDF", description: ".pdf", icon: <FileText size={22}/> },
  { value: "docx", label: "Word", description: ".docx", icon: <FileType size={22}/> },
  { value: "latex", label: "LaTeX", description: ".zip", icon: <FileCode size={22}/> },
];

function ExportDisclosure({ label, open, onOpenChange, children, detail, icon }: {
  label: string; open: boolean; onOpenChange: (open: boolean) => void;
  children: React.ReactNode; detail?: string; icon?: React.ReactNode;
}) {
  return <Collapsible open={open} onOpenChange={onOpenChange} className="resume-export-disclosure">
    <CollapsibleTrigger asChild>
      <Button type="button" variant="ghost" className="resume-export-disclosure-trigger">
        {icon}<span>{label}</span>{detail && <small>{detail}</small>}
        <ChevronRight className="resume-export-chevron" size={16} aria-hidden="true"/>
      </Button>
    </CollapsibleTrigger>
    <CollapsibleContent animated className="resume-export-disclosure-content">{children}</CollapsibleContent>
  </Collapsible>;
}

function CheckRow({ checked, disabled, onChange, children }: {
  checked: boolean; disabled?: boolean; onChange: () => void; children: React.ReactNode;
}) {
  return <Label className="resume-export-check">
    <Checkbox checked={checked} disabled={disabled} onClick={onChange}/><span>{children}</span>
  </Label>;
}

export function ResumeExportOptions({
  draft, dirty, variant = "default", className, onSaveBeforeExport, saving = false,
}: {
  draft: ResumeDraft; dirty: boolean; variant?: "default" | "outline"; className?: string;
  /** Optional explicit owner save. Never called by download/preparation.
   * Guest flows omit it. The parent still owns revision and dirty state. */
  onSaveBeforeExport?: () => Promise<void> | void;
  saving?: boolean;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [format, setFormat] = useState<ResumeExportFormat>("pdf");
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(() => new Set());
  const [contact, setContact] = useState(true);
  const [links, setLinks] = useState(true);
  const [images, setImages] = useState(true);
  const [latexImages, setLatexImages] = useState(false);
  const [wordImages, setWordImages] = useState(false);
  const [latexFonts, setLatexFonts] = useState(false);
  const [latexMarkedKey, setLatexMarkedKey] = useState("");
  const [customize, setCustomize] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [saveRequested, setSaveRequested] = useState(false);
  const [saveFailure, setSaveFailure] = useState(false);
  const [actionTarget, setActionTarget] = useState<HTMLDivElement | null>(null);
  const [viewTarget, setViewTarget] = useState<HTMLDivElement | null>(null);
  const exportBody = useRef<HTMLDivElement | null>(null);
  const canIncludeLatexPortrait = Boolean(draft.photo && draft.design.layout && layouts[draft.design.layout]?.photo);
  const [filename, setFilename] = useState("");
  const [paper, setPaper] = useState<PaperSize | undefined>();
  const [attempt, retryMeasurement] = useState(0);
  const [measurement, setMeasurement] = useState<{ snapshot: ReturnType<typeof selectResumeExport>; attempt: number; pages: number | "error" }>();
  const sections = useMemo(() => draft.children.filter(({ type, hidden }) => type === "section" && !hidden), [draft.children]);
  const options = useMemo(() => ({
    format, sectionIds: sections.length ? sections.filter(({ id }) => !excluded.has(id)).map(({ id }) => id) : undefined,
    includeContact: contact, includeLinks: links,
    includeImages: format === "pdf" ? images : format === "docx" ? Boolean(draft.photo) && wordImages : canIncludeLatexPortrait && latexImages,
    filename: filename || undefined, paper,
  }), [draft, format, sections, excluded, contact, links, images, canIncludeLatexPortrait, latexImages, wordImages, filename, paper]);
  const ordinary = useMemo(() => selectResumeExport(draft, options), [draft, options]);
  const markedCandidate = useMemo(() => format === "latex" ? selectResumeExport(draft, { ...options, useReviewedMarkedSpacing: true }) : undefined, [draft, options, format]);
  const markedWitness = markedCandidate?.draft.design.nativeAdvanceWitnesses?.texMarkedGlue;
  const markedKey = markedWitness ? JSON.stringify([markedCandidate?.revision, markedCandidate?.draft.design.nativeAdvanceWitnesses?.documentSha256, markedWitness]) : "";
  const useReviewedMarkedSpacing = !!markedKey && latexFonts && latexMarkedKey === markedKey;
  const snapshot = useReviewedMarkedSpacing ? markedCandidate! : ordinary;
  const licensedFamilies = requestedPortableFamilies(snapshot.draft);
  const fallbackFamilies = portableReferencedFamilies(snapshot.draft).filter(font => !latexFonts || !licensedFamilies.includes(font));
  const pages = open && measurement?.snapshot === snapshot && measurement.attempt === attempt ? measurement.pages : null;
  const waitingToSave = saving || saveRequested;
  const selectedSections = sections.filter(({ id }) => !excluded.has(id)).length;
  const paperLabel = snapshot.draft.design.paper === "Letter" ? "Letter" : "A4";

  useEffect(() => {
    if (!open || !exportBody.current) return;
    const root = exportBody.current;
    const seen = new WeakSet<Element>();
    const observer = new MutationObserver(() => {
      for (const alert of root.querySelectorAll("[role=alert]")) {
        if (seen.has(alert) || alert.textContent?.includes("Could not save the draft")) continue;
        seen.add(alert);
        captureAnalyticsEvent("export_failed", { format: format === "docx" ? "word" : format, actor: "owner", reason: "prepare" });
      }
    });
    observer.observe(root, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [open, format]);
  useEffect(() => {
    if (!open || snapshot.empty) return;
    let live = true;
    // Measurement mounts a temporary React root with flushSync; start outside this effect.
    const pending = window.setTimeout(() => {
      void capturePrintPages(snapshot.draft).then(
        result => { if (live) setMeasurement({ snapshot, attempt, pages: result.length }); },
        () => { if (live) setMeasurement({ snapshot, attempt, pages: "error" }); },
      );
    }, 0);
    return () => { live = false; window.clearTimeout(pending); };
  }, [open, snapshot, attempt]);

  function changeOpen(next: boolean) {
    if (!next && waitingToSave) return;
    setOpen(next);
    if (next) captureAnalyticsEvent("export_opened", { actor: "owner" });
    if (!next) {
      // Format-specific resource opt-ins never carry over to a new dialog.
      setLatexImages(false);
      setLatexFonts(false);
      setLatexMarkedKey("");
      setWordImages(false);
      setMeasurement(undefined);
      setFormat("pdf");
      setCustomize(false);
      setPreviewOpen(false);
      setSaveFailure(false);
    }
  }
  async function saveFirst() {
    if (!onSaveBeforeExport || waitingToSave) return;
    setSaveRequested(true);
    setSaveFailure(false);
    try { await onSaveBeforeExport(); }
    catch { setSaveFailure(true); }
    finally { setSaveRequested(false); }
  }

  const summary = snapshot.empty ? "Select content to export"
    : pages === "error" ? "Could not measure preview pages"
    : pages === null ? "Measuring pages…"
    : `${pages} ${pages === 1 ? "page" : "pages"}${format !== "pdf" ? " in web preview" : ""}`;
  return <ResponsiveActionDialog
    open={open}
    onOpenChange={changeOpen}
    title="Export resume"
    description={`${dirty ? `Includes unsaved edits to revision ${snapshot.revision}` : `Saved revision ${snapshot.revision}`}. Export does not save or publish.`}
    trigger={<Button type="button" variant={variant} size="sm" className={`resume-export-trigger ${className ?? ""}`}
      aria-label="Export resume" title="Export resume"><FileDown size={16} aria-hidden="true"/><span>Export</span></Button>}
    footer={<>
      <div className="resume-export-footer-summary">
        <p role="status"><strong>{paperLabel} · </strong>{summary}.{" "}<small>Excluded: {snapshot.excluded.sections} sections, {snapshot.excluded.contactBlocks} contact blocks, {snapshot.excluded.linkTargets} link targets, {snapshot.excluded.images} images.</small></p>
      </div>
      <div className="resume-export-primary" ref={setActionTarget}>
        {snapshot.empty && <Button type="button" disabled variant="default">Download</Button>}
      </div>
    </>}
  >
    {open && <div className="resume-export-body" ref={exportBody}>
      {dirty && onSaveBeforeExport && <div className="resume-export-save">
        <div><strong>Unsaved changes</strong><p>Save first, or download your current private working copy.</p></div>
        <Button type="button" variant="outline" size="sm" disabled={waitingToSave} onClick={() => void saveFirst()}>{waitingToSave ? "Saving…" : "Save draft first"}</Button>
        {saveFailure && <p role="alert">Could not save the draft. Your edits remain local; try again or download the working copy.</p>}
      </div>}
      <ChoiceCards label="Format" choices={choices} value={format} onValueChange={value => {
        setFormat(value === "latex" || value === "docx" ? value : "pdf");
      }}/>
      {format === "pdf" && hasPrivateUseText(snapshot.draft.children) && (
        <p className="resume-export-note" role="status">Some symbols depend on the original font. The PDF may show or copy them incorrectly. Check bullets and icons before sharing, or replace them in the editor.</p>
      )}
      <CompactField label="Filename" htmlFor={id + "-filename"}>
        <Input id={id + "-filename"} value={filename} placeholder={snapshot.filename} onChange={event => setFilename(event.target.value)}/>
      </CompactField>
      {format !== "pdf" && <FieldSet className="resume-export-group">
        <FieldLegend>Include in {format === "docx" ? "Word" : "ZIP"}</FieldLegend>
        <CheckRow checked={format === "docx" ? Boolean(draft.photo) && wordImages : canIncludeLatexPortrait && latexImages}
          disabled={format === "docx" ? !draft.photo : !canIncludeLatexPortrait}
          onChange={() => format === "docx" ? setWordImages(value => !value) : setLatexImages(value => !value)}>Portrait</CheckRow>
        {format === "docx"
          ? <p className="resume-export-note">Portraits are optional; unsupported image data is omitted with a compatibility warning. Word fonts are not embedded unless you explicitly include available exact reviewed fonts.</p>
          : <>
            <p className="resume-export-note">Portraits are optional and must use a supported JPEG. Pagination may differ from the web preview.</p>
            <CheckRow checked={latexFonts && licensedFamilies.length > 0} disabled={!licensedFamilies.length}
              onChange={() => { if (latexFonts) setLatexMarkedKey(""); setLatexFonts(v => !v); }}>Include licensed fonts</CheckRow>
            <p className="resume-export-note">{licensedFamilies.length ? licensedFamilies.join(", ") + " · integrity-verified SIL OFL TrueType faces (regular, bold, referenced static weights and available italics)." : "No verified redistributable font families in selected content."}</p>
            {markedKey && <>
              <CheckRow checked={useReviewedMarkedSpacing} disabled={!latexFonts}
                onChange={() => setLatexMarkedKey(useReviewedMarkedSpacing ? "" : markedKey)}>Use reviewed source marked spacing</CheckRow>
              <p className="resume-export-note">Separate optional source-modeled LaTeX spacing uses existing positive interword glue and requires the exact licensed font bundle. No line break is forced. Without the verified font, ordinary editable LaTeX spacing is retained.</p>
            </>}
            {fallbackFamilies.length > 0 && <p className="resume-export-note">Latin Modern fallback: {fallbackFamilies.join(", ")}. Unverified custom fonts are never bundled.</p>}
            {latexFonts && licensedFamilies.includes("Space Grotesk") && <p className="resume-export-note">Space Grotesk has no pinned italic; synthetic slant is used.</p>}
          </>}
      </FieldSet>}
      <ExportDisclosure label="Customize" open={customize} onOpenChange={setCustomize}
        detail={sections.length ? `${selectedSections}/${sections.length} sections` : undefined}
        icon={<SlidersHorizontal size={15} aria-hidden="true"/>}>
        {!!sections.length && <FieldSet className="resume-export-group">
          <FieldLegend>Include sections</FieldLegend>
          {sections.map(({ id: sectionId, text }) => <CheckRow key={sectionId} checked={!excluded.has(sectionId)} onChange={() => {
            setExcluded(prior => { const next = new Set(prior); if (prior.has(sectionId)) next.delete(sectionId); else next.add(sectionId); return next; });
          }}>{text || "Untitled section"}</CheckRow>)}
        </FieldSet>}
        <FieldSet className="resume-export-group">
          <FieldLegend>Content</FieldLegend>
          <CheckRow checked={contact} onChange={() => setContact(value => !value)}>Contact blocks</CheckRow>
          <CheckRow checked={links} onChange={() => setLinks(value => !value)}>Clickable link targets</CheckRow>
          {format === "pdf" && <CheckRow checked={images} onChange={() => setImages(value => !value)}>Portrait</CheckRow>}
        </FieldSet>
        <CompactField label="Page size" htmlFor={id + "-paper"}>
          <NativeSelect id={id + "-paper"} value={paper ?? ""} onChange={event => setPaper(event.target.value === "Letter" ? "Letter" : event.target.value === "A4" ? "A4" : undefined)}>
            <NativeSelectOption value="">Use resume setting</NativeSelectOption><NativeSelectOption value="A4">A4</NativeSelectOption><NativeSelectOption value="Letter">Letter</NativeSelectOption>
          </NativeSelect>
        </CompactField>
      </ExportDisclosure>
      {pages === "error" && !snapshot.empty && <Button type="button" size="sm" variant="outline" onClick={() => retryMeasurement(value => value + 1)}>Retry page count</Button>}
      {!snapshot.empty && <>
        <ExportDisclosure label="Preview selected content" open={previewOpen} onOpenChange={setPreviewOpen}>
          {previewOpen && <div className="resume-export-preview">
            <Preview draft={snapshot.draft} readonly/>
            {format === "pdf" && <div className="resume-export-final-preview" ref={setViewTarget}/>}
          </div>}
        </ExportDisclosure>
        {format === "pdf"
          ? <ResumePdfExport draft={snapshot.draft} filename={snapshot.filename} autoPrepare disabled={waitingToSave} actionTarget={actionTarget} viewTarget={viewTarget}/>
          : format === "docx"
            ? <ResumeWordExport snapshot={snapshot} disabled={waitingToSave} actionTarget={actionTarget}/>
            : <ResumeLatexExport snapshot={snapshot} includeFonts={latexFonts && licensedFamilies.length > 0} useReviewedMarkedSpacing={useReviewedMarkedSpacing} autoPrepare disabled={waitingToSave} actionTarget={actionTarget}/>}
      </>}
    </div>}
  </ResponsiveActionDialog>;
}
