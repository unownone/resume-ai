import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, AlertDescription, Badge, Button, Checkbox, Collapsible, CollapsibleContent, CollapsibleTrigger,
  Field, FieldContent, FieldDescription, FieldGroup, FieldLabel, FieldLegend, FieldSet, Input, Label,
  NativeSelect, NativeSelectOption, RadioGroup, RadioGroupItem, Separator, Sheet, SheetContent,
  SheetDescription, SheetFooter, SheetHeader, SheetTitle, SheetTrigger, Spinner } from "@unownone/destiny";
import { ChevronDown, Download, Link2 } from "lucide-react";
import { loadPortableFonts, requestedPortableFamilies } from "../packages/latex/portable-fonts.ts";
import { layouts } from "../packages/templates/index.ts";
import { inspectResumeDocx } from "../packages/word/export.ts";
import type { ResumeDraft, PaperSize } from "../packages/domain/types.ts";
import { selectResumeExport, type ResumeExportFormat } from "../packages/domain/export-selection.ts";
import type { PrivatePdfReceipt } from "./workspace-actions.ts";
import Preview, { capturePrintPages } from "./Preview.tsx";
import "./export-sheet.css";

const formats: readonly {value: ResumeExportFormat; title:string; description:string}[] = [
  {value:"pdf",title:"PDF (.pdf)",description:"Ready to send · fixed layout"},
  {value:"docx",title:"Word (.docx)",description:"Editable document · reflows naturally"},
  {value:"latex",title:"LaTeX (.zip)",description:"Editable source project"},
];

export function ResumeExportOptions({draft,dirty,save,guest,hosted,hostingError,onHost,copyHosted,downloadHosted,portal}: {
  portal?:HTMLElement; draft:ResumeDraft; dirty:boolean; save:()=>Promise<ResumeDraft|undefined>; guest:boolean;
  hosted:PrivatePdfReceipt|null; hostingError:string; onHost:()=>Promise<void>; copyHosted:(r:PrivatePdfReceipt)=>void; downloadHosted:(r:PrivatePdfReceipt)=>Promise<Blob|null>;
}) {
  const [open,setOpen]=useState(false),[format,setFormat]=useState<ResumeExportFormat>("pdf");
  const [excluded,setExcluded]=useState<ReadonlySet<string>>(()=>new Set());
  const [contact,setContact]=useState(true),[links,setLinks]=useState(true),[images,setImages]=useState(true);
  const [latexImages,setLatexImages]=useState(false),[latexFonts,setLatexFonts]=useState(false),[advanced,setAdvanced]=useState(false);
  const [filename,setFilename]=useState(""),[paper,setPaper]=useState<PaperSize>();
  const [busy,setBusy]=useState(false),[error,setError]=useState(""),[warnings,setWarnings]=useState<string[]>([]);
  const [download,setDownload]=useState<{url:string;name:string;revision:number}|null>(null);
  const [pages,setPages]=useState<number|"error"|null>(null);
  const objectUrl=useRef<string | undefined>(undefined), alive=useRef(true), running=useRef(false), generation=useRef(0);
  const canIncludeLatexPortrait=Boolean(draft.photo && draft.design.layout && layouts[draft.design.layout]?.photo);
  const sections=useMemo(()=>draft.children.filter(n=>n.type==="section"&&!n.hidden),[draft.children]);
  const snapshot=useMemo(()=>selectResumeExport(draft,{
    format,sectionIds:sections.length?sections.filter(n=>!excluded.has(n.id)).map(n=>n.id):undefined,
    includeContact:contact,includeLinks:links,
    includeImages:format==="latex"?canIncludeLatexPortrait&&latexImages:images,
    filename:filename||undefined,paper
  }),[draft,format,sections,excluded,contact,links,images,canIncludeLatexPortrait,latexImages,filename,paper]);
  const wordPreflight=useMemo(()=>format==="docx"&&!dirty&&!snapshot.empty?inspectResumeDocx(snapshot.draft):[],[format,dirty,snapshot]);
  const current=useRef(snapshot);current.current=snapshot;
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;if(objectUrl.current)URL.revokeObjectURL(objectUrl.current);}},[]);
  useEffect(()=>{
    ++generation.current;
    if(objectUrl.current)URL.revokeObjectURL(objectUrl.current);
    objectUrl.current=undefined;setDownload(null);setWarnings([]);setError("");
    if(!open||dirty||snapshot.empty||format!=="pdf"){setPages(null);return;}
    let active=true;setPages(null);
    const timer=setTimeout(()=>{void capturePrintPages(snapshot.draft).then(result=>{if(active)setPages(result.length)},()=>{if(active)setPages("error")});},0);
    return ()=>{active=false;clearTimeout(timer)};
  },[snapshot,open,dirty,format,latexFonts]);
  async function prepare(){
    if(dirty||busy||running.current||snapshot.empty)return;
    running.current=true;const request=++generation.current;setBusy(true);setError("");setWarnings([]);
    try{
      let blob:Blob;let resultWarnings:string[]=[];
      if(format==="pdf"){
        const reuse = hosted?.id === draft.id && hosted.revision === draft.revision &&
          excluded.size === 0 && contact && links && images && paper === undefined;
        const savedBlob = reuse ? await downloadHosted(hosted) : null;
        if(savedBlob) blob=savedBlob;
        else {
          const {resumePdfBlob}=await import("./resume-pdf.tsx");blob=await resumePdfBlob(snapshot.draft);
        }
        if(blob.type!=="application/pdf"||(await blob.slice(0,5).text())!=="%PDF-")throw Error("The PDF is invalid.");
      } else if(format==="docx"){
        const {encodeResumeDocx}=await import("../packages/word/export.ts");
        const result=encodeResumeDocx(snapshot.draft);resultWarnings=result.warnings;
        blob=new Blob([Uint8Array.from(result.bytes)],{type:snapshot.mime});
      } else {
        const {latexZip}=await import("../packages/latex/index.ts");
        const fonts=latexFonts?await loadPortableFonts(snapshot.draft):undefined;
        blob=new Blob([latexZip(snapshot.draft,fonts)],{type:snapshot.mime});
      }
      if(!alive.current||current.current!==snapshot||generation.current!==request)return;
      if(objectUrl.current)URL.revokeObjectURL(objectUrl.current);
      const url=URL.createObjectURL(blob);objectUrl.current=url;
      setDownload({url,name:snapshot.filename,revision:snapshot.revision});setWarnings(resultWarnings);
      // The browser may require a direct user tap for asynchronous downloads.
      // Retain one real download anchor as the fallback, never a second action.
      const anchor=document.createElement("a");anchor.href=url;anchor.download=snapshot.filename;
      document.body.append(anchor);anchor.click();anchor.remove();
    }catch(e){if(alive.current&&generation.current===request)setError(e instanceof Error?e.message:"Could not export. Try again.");}
    finally{running.current=false;if(alive.current)setBusy(false);}
  }
  return <Sheet open={open} onOpenChange={next=>{if(!busy){setOpen(next);if(!next){setLatexImages(false);setLatexFonts(false);setAdvanced(false)}}}}>
    <SheetTrigger asChild><Button type="button" variant="outline" className="line export" aria-label="Export"><Download size={16} aria-hidden="true"/><span>Export</span></Button></SheetTrigger>
    <SheetContent container={portal} className="resume-export-sheet" side="right" showCloseButton={false}>
      <SheetHeader><SheetTitle>Export resume</SheetTitle><SheetDescription>{draft.name} · {dirty?"Unsaved changes":guest?"Guest draft":"Saved revision "+draft.revision}</SheetDescription></SheetHeader>
      <div className="resume-export-scroll">
        {dirty ? <><Alert><AlertDescription>Save your changes before exporting. Your exported file will use the saved revision.</AlertDescription></Alert>{error&&<Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}</> : <>
          <FieldSet><FieldLegend>Format</FieldLegend><RadioGroup value={format} onValueChange={v=>setFormat(v as ResumeExportFormat)}>
            {formats.map(f=><Label className="resume-export-format" key={f.value} htmlFor={"export-format-"+f.value}>
              <RadioGroupItem id={"export-format-"+f.value} value={f.value}/><span><strong>{f.title}</strong><small>{f.description}</small></span>
            </Label>)}
          </RadioGroup></FieldSet>
          <Separator/>
          <Collapsible open={advanced} onOpenChange={setAdvanced}>
            <CollapsibleTrigger asChild><Button className="resume-export-content-toggle" variant="ghost"><span>Content <small>{sections.length-excluded.size} sections selected</small></span><ChevronDown size={16}/></Button></CollapsibleTrigger>
            <CollapsibleContent><FieldGroup>
              {sections.map(({id,text})=><Field orientation="horizontal" key={id}><Checkbox id={"export-section-"+id} checked={!excluded.has(id)} onCheckedChange={checked=>setExcluded(prior=>{const next=new Set(prior);if(checked)next.delete(id);else next.add(id);return next})}/><FieldLabel htmlFor={"export-section-"+id}>{text||"Untitled section"}</FieldLabel></Field>)}
              <Field orientation="horizontal"><Checkbox id="export-contact" checked={contact} onCheckedChange={v=>setContact(v===true)}/><FieldLabel htmlFor="export-contact">Contact details</FieldLabel></Field>
              <Field orientation="horizontal"><Checkbox id="export-links" checked={links} onCheckedChange={v=>setLinks(v===true)}/><FieldLabel htmlFor="export-links">Clickable links</FieldLabel></Field>
              {format!=="latex"&&<Field orientation="horizontal"><Checkbox id="export-images" checked={images} onCheckedChange={v=>setImages(v===true)}/><FieldLabel htmlFor="export-images">Portrait and images</FieldLabel></Field>}
            </FieldGroup></CollapsibleContent>
          </Collapsible>
          <FieldGroup>
            <Field><FieldLabel htmlFor="export-paper">Paper size</FieldLabel><NativeSelect id="export-paper" value={paper??""} onChange={e=>setPaper(e.target.value==="Letter"?"Letter":e.target.value==="A4"?"A4":undefined)}><NativeSelectOption value="">As designed · {draft.design.paper||"A4"}</NativeSelectOption><NativeSelectOption value="A4">A4</NativeSelectOption><NativeSelectOption value="Letter">Letter</NativeSelectOption></NativeSelect></Field>
            <Field><FieldLabel htmlFor="export-filename">Filename</FieldLabel><Input id="export-filename" value={filename} placeholder={snapshot.filename} onChange={e=>setFilename(e.target.value)}/></Field>
          </FieldGroup>
          {format==="latex"&&<FieldSet><FieldLegend>Project assets</FieldLegend><Field orientation="horizontal"><Checkbox id="latex-images" disabled={!canIncludeLatexPortrait} checked={canIncludeLatexPortrait&&latexImages} onCheckedChange={v=>setLatexImages(v===true)}/><FieldContent><FieldLabel htmlFor="latex-images">Include portrait</FieldLabel><FieldDescription>Supported JPEG portrait only.</FieldDescription></FieldContent></Field><Field orientation="horizontal"><Checkbox id="latex-fonts" disabled={!requestedPortableFamilies(snapshot.draft).length} checked={latexFonts&&requestedPortableFamilies(snapshot.draft).length>0} onCheckedChange={v=>setLatexFonts(v===true)}/><FieldContent><FieldLabel htmlFor="latex-fonts">Include licensed fonts</FieldLabel><FieldDescription>{requestedPortableFamilies(snapshot.draft).length?requestedPortableFamilies(snapshot.draft).join(", ")+" · SIL OFL, offline TrueType files":"No verified redistributable fonts used in this resume."}</FieldDescription></FieldContent></Field><FieldDescription>Other font families use Latin Modern. Native pagination may differ.</FieldDescription></FieldSet>}
          {format==="docx"&&<Alert><AlertDescription><strong>Word compatibility</strong><ul className="resume-word-warnings">{wordPreflight.map(w=><li key={w}>{w}</li>)}</ul></AlertDescription></Alert>}
          <p role="status" className="muted">{snapshot.empty?"Select content to export":format==="pdf"?(pages==="error"?"Page count unavailable":pages===null?"Measuring pages…":pages+" "+(pages===1?"page":"pages")):"Native pagination varies"} · Excluded: {snapshot.excluded.sections} sections, {snapshot.excluded.contactBlocks} contact blocks, {snapshot.excluded.linkTargets} links, {snapshot.excluded.images} images.</p>
          {!snapshot.empty&&<Collapsible><CollapsibleTrigger asChild><Button variant="ghost" className="resume-export-content-toggle">Preview selected content <ChevronDown size={16}/></Button></CollapsibleTrigger><CollapsibleContent className="resume-export-preview"><Preview draft={snapshot.draft} readonly/></CollapsibleContent></Collapsible>}
          {!guest&&<><Separator/><FieldGroup><Field><FieldLabel>Private saved PDF</FieldLabel>{hosted?<div className="row between"><Badge variant="secondary">Rev {hosted.revision}{hosted.revision!==draft.revision?" · Older":""}</Badge><Button variant="outline" type="button" onClick={()=>copyHosted(hosted)}><Link2 size={16}/>Copy link</Button></div>:<FieldDescription>No hosted copy yet.</FieldDescription>}{(!hosted||hosted.revision!==draft.revision)&&<Button variant="outline" disabled={busy} onClick={()=>void onHost()}>Prepare saved PDF</Button>}{hostingError&&<Alert variant="destructive"><AlertDescription>{hostingError}</AlertDescription></Alert>}<FieldDescription>Only you can open this link. Public publishing stays separate.</FieldDescription></Field></FieldGroup></>}
          {download&&<Alert><AlertDescription>File ready. If your browser did not download it, use the download link below.</AlertDescription></Alert>}
          {warnings.filter(w=>!wordPreflight.includes(w)).map(w=><p className="muted" key={w}>{w}</p>)}
          {error&&<Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
        </>}
      </div>
      <SheetFooter><Button variant="ghost" disabled={busy} onClick={()=>setOpen(false)}>Close</Button>{dirty?<Button disabled={busy} onClick={()=>{setBusy(true);void save().then(result=>{if(!result)setError("Save did not complete. Check your changes and try again.")}).catch(e=>setError(e instanceof Error?e.message:"Could not save.")).finally(()=>setBusy(false))}}>Save &amp; continue</Button>:download?<Button asChild><a href={download.url} type={snapshot.mime} download={download.name}>Download again</a></Button>:<Button disabled={busy||snapshot.empty} onClick={()=>void prepare()}>{busy?<><Spinner/>Preparing…</>:"Download "+(format==="pdf"?"PDF":format==="docx"?"DOCX":"ZIP")}</Button>}</SheetFooter>
    </SheetContent>
  </Sheet>;
}
