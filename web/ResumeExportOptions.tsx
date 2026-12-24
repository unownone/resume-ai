import React, { useEffect, useMemo, useRef, useState } from "react";
import { Button, Checkbox, Input, Label, NativeDialog, NativeSelect, NativeSelectOption } from "@unownone/destiny";
import { layouts } from "../packages/templates/index.ts";
import type { ResumeDraft, PaperSize } from "../packages/domain/types.ts";
import type { ResumeExportFormat } from "../packages/domain/export-selection.ts";
import { ResumeWordExport } from "./ResumeWordExport.tsx";
import { ResumeLatexExport } from "./ResumeLatexExport.tsx";
import { requestedPortableFamilies, portableReferencedFamilies } from "../packages/latex/portable-fonts.ts";
import { selectResumeExport } from "../packages/domain/export-selection.ts";
import Preview, { capturePrintPages } from "./Preview.tsx";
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
  const [wordImages, setWordImages] = useState(false);
  const [latexFonts, setLatexFonts] = useState(false);
  const [latexMarkedKey,setLatexMarkedKey]=useState("");
  const canIncludeLatexPortrait = Boolean(draft.photo && draft.design.layout && layouts[draft.design.layout]?.photo);
  const [filename, setFilename] = useState("");
  const [paper, setPaper] = useState<PaperSize | undefined>();
  const [attempt, retryMeasurement] = useState(0);
  const [measurement, setMeasurement] = useState<{ snapshot: ReturnType<typeof selectResumeExport>; attempt: number; pages: number | "error" }>();
  const sections = useMemo(() => draft.children.filter(({type, hidden}) => type === "section" && !hidden), [draft.children]);
  const options=useMemo(()=>({
    format, sectionIds: sections.length ? sections.filter(({id}) => !excluded.has(id)).map(({id}) => id) : undefined,
    includeContact: contact, includeLinks: links, includeImages: format === "pdf" ? images : format==="docx" ? Boolean(draft.photo)&&wordImages : canIncludeLatexPortrait && latexImages, filename: filename || undefined, paper,
  }),[draft, format, sections, excluded, contact, links, images, canIncludeLatexPortrait, latexImages, wordImages, filename, paper]);
  const ordinary=useMemo(()=>selectResumeExport(draft,options),[draft,options]);
  const markedCandidate=useMemo(()=>format==="latex"?selectResumeExport(draft,{...options,useReviewedMarkedSpacing:true}):undefined,[draft,options,format]);
  const markedWitness=markedCandidate?.draft.design.nativeAdvanceWitnesses?.texMarkedGlue;
  const markedKey=markedWitness?JSON.stringify([markedCandidate?.revision,markedCandidate?.draft.design.nativeAdvanceWitnesses?.documentSha256,markedWitness]):"";
  const useReviewedMarkedSpacing=!!markedKey&&latexFonts&&latexMarkedKey===markedKey;
  const snapshot=useReviewedMarkedSpacing?markedCandidate!:ordinary;
  const licensedFamilies=requestedPortableFamilies(snapshot.draft);
  const fallbackFamilies=portableReferencedFamilies(snapshot.draft).filter(font=>!latexFonts||!licensedFamilies.includes(font));
  const pages = open && measurement?.snapshot === snapshot && measurement.attempt === attempt ? measurement.pages : null;
  useEffect(() => {
    if (!open || snapshot.empty) return;
    let live = true;
    // Measurement mounts a temporary React root with flushSync; start outside this effect.
    const pending = window.setTimeout(() => {
      void capturePrintPages(snapshot.draft).then(
        (result) => { if (live) setMeasurement({ snapshot, attempt, pages: result.length }); },
        () => { if (live) setMeasurement({ snapshot, attempt, pages: "error" }); },
      );
    }, 0);
    return () => { live = false; window.clearTimeout(pending); };
  }, [open, snapshot, attempt]);
  return <>
    <Button type="button" variant="outline" onClick={() => { ref.current?.showModal(); setOpen(true); }}>Export options</Button>
    <NativeDialog className="appearance-dialog" ref={ref} aria-label="Export options" onClose={() => { setOpen(false); setLatexImages(false); setLatexFonts(false); setLatexMarkedKey(""); setWordImages(false); setMeasurement(undefined); }}>
      {open && <div>
        <h2>Export options</h2>
        <p>{dirty ? `Includes unsaved edits to revision ${snapshot.revision}` : `Saved revision ${snapshot.revision}`}. Export does not save or publish.</p>
        <Label>Format <NativeSelect value={format} onChange={(event) => setFormat(event.target.value === "latex" || event.target.value==="docx" ? event.target.value : "pdf")}><NativeSelectOption value="pdf">PDF (.pdf)</NativeSelectOption><NativeSelectOption value="docx">Editable Word (.docx)</NativeSelectOption><NativeSelectOption value="latex">Editable LaTeX (.zip)</NativeSelectOption></NativeSelect></Label>
        {!!sections.length && <fieldset><legend>Include sections</legend>{sections.map(({id, text}) =>
          <Label key={id} style={{display:"block"}}><Checkbox checked={!excluded.has(id)} onClick={() => {
            setExcluded((prior) => {const next = new Set(prior); if (prior.has(id)) next.delete(id); else next.add(id); return next; });
          }}/>{text || "Untitled section"}</Label>
        )}</fieldset>}
        <fieldset><legend>Content</legend>
          <Label style={{display:"block"}}><Checkbox checked={contact} onClick={() => setContact((value) => !value)}/>Contact blocks</Label>
          <Label style={{display:"block"}}><Checkbox checked={links} onClick={() => setLinks((value) => !value)}/>Clickable link targets</Label>
          <Label style={{display:"block"}}><Checkbox checked={format === "pdf" ? images : format==="docx" ? Boolean(draft.photo)&&wordImages : canIncludeLatexPortrait && latexImages}
            disabled={(format === "latex" && !canIncludeLatexPortrait)||(format==="docx"&&!draft.photo)}
            onClick={() => format === "latex" ? setLatexImages((value) => !value) : format==="docx" ? setWordImages((value)=>!value) : setImages((value) => !value)}/>Portrait</Label>
          {format==="docx"&&<p>Portraits are optional; unsupported image data is omitted with a compatibility warning. Word fonts are not embedded unless you explicitly include available exact reviewed fonts.</p>}
          {format === "latex" && <p>Portraits are optional and must use a supported JPEG. Pagination may differ from the web preview.</p>}
          {format === "latex" && <>
            <Label style={{display:"block"}}><Checkbox checked={latexFonts&&licensedFamilies.length>0} disabled={!licensedFamilies.length}
              onClick={()=>{if(latexFonts)setLatexMarkedKey("");setLatexFonts(v=>!v);}}/>Include licensed fonts</Label>
            <p>{licensedFamilies.length?licensedFamilies.join(", ")+" · integrity-verified SIL OFL TrueType faces (regular, bold, referenced static weights and available italics).":"No verified redistributable font families in selected content."}</p>
            {markedKey&&<><Label style={{display:"block"}}><Checkbox checked={useReviewedMarkedSpacing} disabled={!latexFonts}
              onClick={()=>setLatexMarkedKey(useReviewedMarkedSpacing?"":markedKey)}/>Use reviewed source marked spacing</Label>
              <p>Separate optional source-modeled LaTeX spacing uses existing positive interword glue and requires the exact licensed font bundle. No line break is forced. Without the verified font, ordinary editable LaTeX spacing is retained.</p></>}
            {fallbackFamilies.length>0&&<p>Latin Modern fallback: {fallbackFamilies.join(", ")}. Unverified custom fonts are never bundled.</p>}
            {latexFonts&&licensedFamilies.includes("Space Grotesk")&&<p>Space Grotesk has no pinned italic; synthetic slant is used.</p>}
          </>}
        </fieldset>
        <Label>Page size <NativeSelect value={paper ?? ""} onChange={(event) => setPaper(event.target.value === "Letter" ? "Letter" : event.target.value === "A4" ? "A4" : undefined)}>
          <NativeSelectOption value="">Use resume setting</NativeSelectOption><NativeSelectOption value="A4">A4</NativeSelectOption><NativeSelectOption value="Letter">Letter</NativeSelectOption>
        </NativeSelect></Label>
        <Label>Filename <Input value={filename} placeholder={snapshot.filename} onChange={(event) => setFilename(event.target.value)}/></Label>
        <p role="status">{snapshot.empty ? "Select content to export" : pages === "error" ? "Could not measure preview pages." : pages === null ? "Measuring pages…" : `${pages} ${pages === 1 ? "page" : "pages"}${format !== "pdf" ? " in web preview" : ""}`}. Excluded: {snapshot.excluded.sections} sections, {snapshot.excluded.contactBlocks} contact blocks, {snapshot.excluded.linkTargets} link targets, {snapshot.excluded.images} images.</p>
        {pages === "error" && !snapshot.empty && <Button type="button" variant="outline" onClick={() => retryMeasurement((value) => value + 1)}>Retry page count</Button>}
        {!snapshot.empty && <>
          <details><summary>Preview selected content</summary><Preview draft={snapshot.draft} readonly /></details>
          {format === "pdf" ? <ResumePdfExport draft={snapshot.draft} filename={snapshot.filename}/> :
            format==="docx"?<ResumeWordExport snapshot={snapshot}/>:<ResumeLatexExport snapshot={snapshot} includeFonts={latexFonts&&licensedFamilies.length>0} useReviewedMarkedSpacing={useReviewedMarkedSpacing}/> }
        </>}
        <form method="dialog"><Button type="submit" variant="outline">Close</Button></form>
      </div>}
    </NativeDialog>
  </>;
}
