import { useCallback, useState } from "react";
import { ArrowLeft, ArrowUpRight, Check, ChevronLeft, ChevronRight, Download, FileArchive, FileCode2, FileText, FileType2 } from "lucide-react";
import { Badge, Button, Checkbox, Label, RadioGroup, RadioGroupItem, Separator, Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle, DestinyPortalProvider } from "@unownone/destiny";
import { publicTemplateStyles } from "../../packages/templates/public-catalog.ts";
import { editorPresetHref } from "../../packages/templates/editor-presets.ts";
import type { PublishedTemplate,PublicFormat } from "../../packages/templates/published-catalog.ts";
export function TemplateDetail({template:t}:{template:PublishedTemplate}){
 const [page,setPage]=useState(0),[open,setOpen]=useState(false),[portal,setPortal]=useState<HTMLElement>();
 const availableZips=(["zip","zip-fonts","zip-assets","zip-fonts-assets"] as const).filter(key=>!!t.variants[key]);
 const initialZip=availableZips[0];
 const [format,setFormat]=useState<"tex"|"zip">(initialZip?"zip":"tex");
 const [fonts,setFonts]=useState(initialZip?.includes("-fonts")??false),[assets,setAssets]=useState(initialZip?.endsWith("-assets")??false);
 const portalRef=useCallback((el:HTMLDivElement|null)=>setPortal(el??undefined),[]);
 const zipVariant=("zip"+(fonts?"-fonts":"")+(assets?"-assets":"")) as PublicFormat;
 const chosen=t.variants[format==="tex"?"tex":zipVariant];
 const canFonts=!!t.variants[assets?"zip-fonts-assets":"zip-fonts"]&&!!t.variants[assets?"zip-assets":"zip"];
 const canAssets=!!t.variants[fonts?"zip-fonts-assets":"zip-assets"]&&!!t.variants[fonts?"zip-fonts":"zip"];
 const preview=t.preview[page];
 function direct(key:"pdf"|"docx"){
    const f=t.variants[key];if(!f)return null;
    return <Button asChild variant={key==="pdf"?"default":"outline"} className="tpl-format"><a href={f.url} download={f.filename}>{key==="pdf"?<FileType2 size={19} aria-hidden="true"/>:<FileText size={19} aria-hidden="true"/>}<span>{key==="pdf"?"Download PDF":"Download Word"}</span>{key==="docx"&&<small>.docx</small>}<Download size={17} aria-hidden="true"/></a></Button>;
 }
 const hasZip=availableZips.length>0;const hasTex=!!t.variants.tex;
 const parent=t.exampleOf?publicTemplateStyles.find(p=>p.slug===t.exampleOf):undefined;
 return <div ref={portalRef}><DestinyPortalProvider value={portal}><Button asChild variant="ghost" className="tpl-back"><a href="/templates/" onClick={e=>{try{const ref=new URL(document.referrer);if(ref.origin===location.origin&&ref.pathname==="/templates/"){e.preventDefault();history.back();}}catch{}}}><ArrowLeft size={17} aria-hidden="true"/> All templates</a></Button>
  <div className="tpl-detail">
   <section className="tpl-detail-preview" aria-label="Sample preview"><div className="tpl-viewer-tools"><span><FileText size={15} aria-hidden="true"/> Sample preview</span><div className="tpl-viewer-pagination">{t.preview.length>1&&<Button variant="ghost" size="icon-sm" aria-label="Previous page" disabled={page===0} onClick={()=>setPage(i=>i-1)}><ChevronLeft size={16}/></Button>}<span aria-live="polite">{page+1} / {t.preview.length} · {t.design.paper}</span>{t.preview.length>1&&<Button variant="ghost" size="icon-sm" aria-label="Next page" disabled={page===t.preview.length-1} onClick={()=>setPage(i=>i+1)}><ChevronRight size={16}/></Button>}</div></div><img className="tpl-detail-paper" src={preview.url} width={preview.width} height={preview.height} alt={t.title+" page "+(page+1)+" of "+t.preview.length}/><p className="tpl-preview-note">Fictional sample · <a href={t.variants.pdf!.url} target="_blank" rel="noreferrer">View PDF</a></p></section>
   <section className="tpl-detail-info"><h1>{t.title}</h1><p>{t.description}</p>{t.exampleOf&&<p className="tpl-example-origin"><Badge variant="secondary">Fictional role example</Badge> <span>· {t.preview.length} {t.preview.length===1?"page":"pages"} · </span>{parent?<a href={"/templates/"+parent.slug+"/"}>{parent.title} style</a>:<a href={editorPresetHref("preset-"+t.exampleOf)}>Executive editor preset</a>}</p>}<div className="tpl-tags tpl-detail-tags">{[...t.stages,...t.types,t.layout,t.style].map(v=><Badge key={v} variant="secondary">{v}</Badge>)}</div><div className="tpl-action-head"><h2>Download template</h2><Badge variant="outline"><Check size={12} aria-hidden="true"/> Free</Badge></div><div className="tpl-download-list">{direct("pdf")}{direct("docx")}{(hasZip||hasTex)&&<Button variant="outline" className="tpl-format" onClick={()=>setOpen(true)}><FileCode2 size={19} aria-hidden="true"/><span>LaTeX</span><small>{hasTex&&hasZip?".tex / .zip":hasZip?".zip":".tex"}</small><ChevronRight size={17} aria-hidden="true"/></Button>}</div>
   <p className="tpl-fine">No account needed. Only verified formats are listed.</p><Separator/><Button asChild variant="outline" className="tpl-editor-button"><a href={"/resumes/new?template="+encodeURIComponent(t.slug)}>Use in editor <ArrowUpRight size={16} aria-hidden="true"/></a></Button>
   <dl className="tpl-specs"><dt>Page size</dt><dd>{t.design.paper}</dd><dt>Layout</dt><dd>{t.layout}</dd><dt>Sample</dt><dd>Fictional</dd><dt>License</dt><dd>Apache-2.0</dd></dl></section>
  </div>
  <Sheet open={open} onOpenChange={setOpen}><SheetContent side="right" className="tpl-tex-sheet"><SheetHeader><SheetTitle>Download LaTeX</SheetTitle><SheetDescription>Choose how to edit your template.</SheetDescription></SheetHeader><div className="tpl-tex-options"><RadioGroup value={format} onValueChange={v=>setFormat(v==="tex"?"tex":"zip")}>{hasTex&&<Label className="tpl-radio-row"><RadioGroupItem value="tex"/><FileCode2 size={20} aria-hidden="true"/><span><strong>Single .tex file</strong><small>Uses installed fonts and packages</small></span></Label>}{hasZip&&<Label className="tpl-radio-row"><RadioGroupItem value="zip"/><FileArchive size={20} aria-hidden="true"/><span><strong>Portable ZIP</strong><small>Source, README and project assets</small></span>{hasTex&&<Badge variant="secondary">Recommended</Badge>}</Label>}</RadioGroup>{format==="zip"&&(canFonts||canAssets||fonts||assets)&&<div className="tpl-check-options">{canFonts?<Label><Checkbox checked={fonts} onCheckedChange={v=>setFonts(v===true)}/> Include licensed fonts</Label>:fonts?<span>Licensed fonts included</span>:null}{canAssets?<Label><Checkbox checked={assets} onCheckedChange={v=>setAssets(v===true)}/> Include supporting assets</Label>:assets?<span>Supporting assets included</span>:null}</div>}</div><SheetFooter>{chosen&&<Button asChild><a href={chosen.url} download={chosen.filename}><Download size={16} aria-hidden="true"/> Download {format==="tex"?".tex":"ZIP"}</a></Button>}</SheetFooter></SheetContent></Sheet>
 </DestinyPortalProvider></div>;
}
