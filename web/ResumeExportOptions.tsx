import React, { useEffect, useMemo, useRef, useState } from "react";
import { Button, Checkbox, Input, Label, NativeDialog, NativeSelect, NativeSelectOption } from "@unownone/destiny";
import { layouts } from "../packages/templates/index.ts";
import type { ResumeDraft, PaperSize } from "../packages/domain/types.ts";
import type { ResumeExportFormat } from "../packages/domain/export-selection.ts";
import { ResumeLatexExport } from "./ResumeLatexExport.tsx";
import { selectResumeExport } from "../packages/domain/export-selection.ts";
import Preview, { capturePrintPages } from "./Preview.tsx";
import ResumeDocxExport from "./ResumeDocxExport.tsx";
import ResumePdfExport from "./ResumePdfExport.tsx";

export function ResumeExportOptions({ draft, dirty }: { draft: ResumeDraft; dirty: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [format, setFormat] = useState<ResumeExportFormat>("pdf");
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(() => new Set());
  const [contact, setContact] = useState(true);
  const [links, setLinks] = useState(true);
  const [images, setImages] = useState(true);
  const [latexImages, setLatexImages] = useState(false);
  const canIncludeLatexPortrait = Boolean(draft.photo && draft.design.layout && layouts[draft.design.layout]?.photo);
  const [filename, setFilename] = useState("");
  const [paper, setPaper] = useState<PaperSize | undefined>();
  const [pages, setPages] = useState<number | "error" | null>(null);
  const sections = useMemo(() => draft.children.filter(({type, hidden}) => type === "section" && !hidden), [draft.children]);
  const snapshot = useMemo(() => selectResumeExport(draft, {
    format, sectionIds: sections.length ? sections.filter(({id}) => !excluded.has(id)).map(({id}) => id) : undefined,
    includeContact: contact, includeLinks: links, includeImages: format === "pdf" ? images : format === "latex" && canIncludeLatexPortrait && latexImages, filename: filename || undefined, paper,
  }), [draft, format, sections, excluded, contact, links, images, canIncludeLatexPortrait, latexImages, filename, paper]);
  useEffect(() => {
    setPages(null);
    if (!open || snapshot.empty) return;
    let live = true;
    // Measurement mounts a temporary React root with flushSync; start outside this effect.
    const pending = window.setTimeout(() => {
      void capturePrintPages(snapshot.draft).then(
        (result) => { if (live) setPages(result.length); },
        () => { if (live) setPages("error"); },
      );
    }, 0);
    return () => { live = false; window.clearTimeout(pending); };
  }, [open, snapshot]);
  return <>
    <Button type="button" variant="outline" onClick={() => { ref.current?.showModal(); setOpen(true); }}>Export options</Button>
    <NativeDialog className="appearance-dialog" ref={ref} aria-label="Export options" onClose={() => { setOpen(false); setLatexImages(false); }}>
      {open && <div>
        <h2>Export options</h2>
        <p>{dirty ? "Includes unsaved edits" : `Saved revision ${snapshot.revision}`}. Export does not save or publish.</p>
        <Label>Format <NativeSelect value={format} onChange={(event) => setFormat(event.target.value === "latex" || event.target.value === "docx" ? event.target.value : "pdf")}><NativeSelectOption value="pdf">PDF (.pdf)</NativeSelectOption><NativeSelectOption value="docx">Editable Word (.docx)</NativeSelectOption><NativeSelectOption value="latex">Editable LaTeX (.zip)</NativeSelectOption></NativeSelect></Label>
        {!!sections.length && <fieldset><legend>Include sections</legend>{sections.map(({id, text}) =>
          <Label key={id} style={{display:"block"}}><Checkbox checked={!excluded.has(id)} onClick={() => {
            setExcluded((prior) => {const next = new Set(prior); if (prior.has(id)) next.delete(id); else next.add(id); return next; });
          }}/>{text || "Untitled section"}</Label>
        )}</fieldset>}
        <fieldset><legend>Content</legend>
          <Label style={{display:"block"}}><Checkbox checked={contact} onClick={() => setContact((value) => !value)}/>Contact blocks</Label>
          <Label style={{display:"block"}}><Checkbox checked={links} onClick={() => setLinks((value) => !value)}/>Clickable link targets</Label>
          <Label style={{display:"block"}}><Checkbox checked={format === "pdf" ? images : format === "latex" && canIncludeLatexPortrait && latexImages}
            disabled={format === "docx" || (format === "latex" && !canIncludeLatexPortrait)}
            onClick={() => format === "latex" ? setLatexImages((value) => !value) : setImages((value) => !value)}/>Portrait</Label>
          {format === "docx" && <p>Word uses local fonts and does not include portraits. Pagination may differ from the web preview.</p>}
          {format === "latex" && <p>LaTeX uses Latin Modern and does not include custom font files. Portraits are optional and must use a supported JPEG. Pagination may differ from the web preview.</p>}
        </fieldset>
        <Label>Page size <NativeSelect value={paper ?? ""} onChange={(event) => setPaper(event.target.value === "Letter" ? "Letter" : event.target.value === "A4" ? "A4" : undefined)}>
          <NativeSelectOption value="">Use resume setting</NativeSelectOption><NativeSelectOption value="A4">A4</NativeSelectOption><NativeSelectOption value="Letter">Letter</NativeSelectOption>
        </NativeSelect></Label>
        <Label>Filename <Input value={filename} placeholder={snapshot.filename} onChange={(event) => setFilename(event.target.value)}/></Label>
        <p role="status">{snapshot.empty ? "Select content to export" : pages === "error" ? "Could not measure pages. You can retry export." : pages === null ? "Measuring pages…" : `${pages} ${pages === 1 ? "page" : "pages"}${format !== "pdf" ? " in web preview" : ""}`}. Excluded: {snapshot.excluded.sections} sections, {snapshot.excluded.contactBlocks} contact blocks, {snapshot.excluded.linkTargets} link targets, {snapshot.excluded.images} images.</p>
        {!snapshot.empty && <>
          <details><summary>Preview selected content</summary><Preview draft={snapshot.draft} readonly /></details>
          {format === "pdf" ? <ResumePdfExport draft={snapshot.draft} filename={snapshot.filename}/> :
            format === "docx" ? <ResumeDocxExport snapshot={snapshot}/> : <ResumeLatexExport snapshot={snapshot}/> }
        </>}
        <form method="dialog"><Button type="submit" variant="outline">Close</Button></form>
      </div>}
    </NativeDialog>
  </>;
}
