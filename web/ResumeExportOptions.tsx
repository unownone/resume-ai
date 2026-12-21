import React, { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@unownone/destiny";
import type { ResumeDraft, PaperSize } from "../packages/domain/types.ts";
import { selectResumeExport } from "../packages/domain/export-selection.ts";
import Preview, { capturePrintPages } from "./Preview.tsx";
import ResumePdfExport from "./ResumePdfExport.tsx";

export function ResumeExportOptions({ draft, dirty }: { draft: ResumeDraft; dirty: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(() => new Set());
  const [contact, setContact] = useState(true);
  const [links, setLinks] = useState(true);
  const [images, setImages] = useState(true);
  const [filename, setFilename] = useState("");
  const [paper, setPaper] = useState<PaperSize | undefined>();
  const [pages, setPages] = useState<number | "error" | null>(null);
  const sections = useMemo(() => draft.children.filter(({type, hidden}) => type === "section" && !hidden), [draft.children]);
  const snapshot = useMemo(() => selectResumeExport(draft, {
    format: "pdf", sectionIds: sections.length ? sections.filter(({id}) => !excluded.has(id)).map(({id}) => id) : undefined,
    includeContact: contact, includeLinks: links, includeImages: images, filename: filename || undefined, paper,
  }), [draft, sections, excluded, contact, links, images, filename, paper]);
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
    <dialog ref={ref} aria-label="Export options" onClose={() => setOpen(false)}>
      {open && <div>
        <h2>Export options</h2>
        <p>{dirty ? "Includes unsaved edits" : `Saved revision ${snapshot.revision}`}. Export does not save or publish.</p>
        <label>Format <select defaultValue="pdf"><option value="pdf">PDF (.pdf)</option></select></label>
        {!!sections.length && <fieldset><legend>Include sections</legend>{sections.map(({id, text}) =>
          <label key={id} style={{display:"block"}}><input type="checkbox" checked={!excluded.has(id)} onChange={(event) => {
            const checked = event.target.checked;
            setExcluded((prior) => {const next = new Set(prior); if (checked) next.delete(id); else next.add(id); return next; });
          }}/>{text || "Untitled section"}</label>
        )}</fieldset>}
        <fieldset><legend>Content</legend>
          <label style={{display:"block"}}><input type="checkbox" checked={contact} onChange={(event) => setContact(event.target.checked)}/>Contact blocks</label>
          <label style={{display:"block"}}><input type="checkbox" checked={links} onChange={(event) => setLinks(event.target.checked)}/>Clickable link targets</label>
          <label style={{display:"block"}}><input type="checkbox" checked={images} onChange={(event) => setImages(event.target.checked)}/>Portrait</label>
        </fieldset>
        <label>Page size <select value={paper ?? ""} onChange={(event) => setPaper(event.target.value === "Letter" ? "Letter" : event.target.value === "A4" ? "A4" : undefined)}>
          <option value="">Use resume setting</option><option value="A4">A4</option><option value="Letter">Letter</option>
        </select></label>
        <label>Filename <input value={filename} placeholder={snapshot.filename} onChange={(event) => setFilename(event.target.value)}/></label>
        <p role="status">{snapshot.empty ? "Select content to export" : pages === "error" ? "Could not measure pages. You can retry export." : pages === null ? "Measuring pages…" : `${pages} ${pages === 1 ? "page" : "pages"}`}. Excluded: {snapshot.excluded.sections} sections, {snapshot.excluded.contactBlocks} contact blocks, {snapshot.excluded.linkTargets} link targets, {snapshot.excluded.images} images.</p>
        {!snapshot.empty && <>
          <details><summary>Preview selected content</summary><Preview draft={snapshot.draft} readonly /></details>
          <ResumePdfExport draft={snapshot.draft} filename={snapshot.filename}/>
        </>}
        <form method="dialog"><Button type="submit" variant="outline">Close</Button></form>
      </div>}
    </dialog>
  </>;
}
