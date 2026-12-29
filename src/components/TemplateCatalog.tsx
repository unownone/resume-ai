import { useCallback, useEffect, useState, type MouseEvent } from "react";
import { ArrowUpRight, Download, Folder, PanelsTopLeft, Search, SlidersHorizontal, X } from "lucide-react";
import { Badge, Button, Card, Checkbox, Input, Label, Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle, DestinyPortalProvider } from "@unownone/destiny";
import { templateFacets } from "../../packages/templates/public-catalog.ts";
import { editorPresetHref, filterEditorPresetFamilies, filterVerifiedDownloads, type EditorPresetFamily, type VerifiedCollection } from "../../packages/templates/editor-presets.ts";
import type { PublishedTemplate, PublicFormat } from "../../packages/templates/published-catalog.ts";

type Mode = "downloads" | "presets";
const formatLabels: Record<PublicFormat,string>={pdf:"PDF",docx:"DOCX",tex:"TEX",zip:"ZIP","zip-fonts":"ZIP","zip-assets":"ZIP","zip-fonts-assets":"ZIP"};

export type TemplateCatalogProps = {
 templates:PublishedTemplate[];
 families:EditorPresetFamily[];
 onMyTemplates?:()=>void;
 onUseTemplate?:(slug:string)=>void;
 onUsePreset?:(id:string)=>void;
 onPreview?:(slug:string)=>void;
};
export function TemplateCatalog({templates,families,onMyTemplates,onUseTemplate,onUsePreset,onPreview}:TemplateCatalogProps){
 const [mode,setMode]=useState<Mode>("downloads");
 const [query,setQuery]=useState("");
 const [collection,setCollection]=useState<VerifiedCollection>("all");
 const [active,setActive]=useState<string[]>([]);
 const [filterOpen,setFilterOpen]=useState(false);
 const [variantSlug,setVariantSlug]=useState("");
 const [portal,setPortal]=useState<HTMLElement>();
 const portalRef=useCallback((el:HTMLDivElement|null)=>setPortal(el??undefined),[]);
 const downloads=filterVerifiedDownloads(templates,families,query,active,collection);
 const presetResults=filterEditorPresetFamilies(families,query,active);
 const styleResults=downloads.filter(t=>!t.exampleOf),exampleResults=downloads.filter(t=>t.exampleOf);
 const familyBySlug=new Map(families.map(f=>[f.slug,f]));
 const downloadCards=downloads.map(t=>({...t,preview:t.preview[0],variants:familyBySlug.get(t.slug)?.variants??[],representativeId:familyBySlug.get(t.slug)?.representativeId??"",verified:true}));
 const results=mode==="downloads"?downloadCards:presetResults;
 const variant=families.find(f=>f.slug===variantSlug);
 const downloadCount=[collection!=="examples"?styleResults.length+" template "+(styleResults.length===1?"style":"styles"):null,collection!=="styles"?exampleResults.length+" richer "+(exampleResults.length===1?"example":"examples"):null].filter(Boolean).join(" · ");
 const presetCount=families.reduce((sum,f)=>sum+f.variants.length,0);
 function toggle(value:string){setActive(p=>p.includes(value)?p.filter(v=>v!==value):[...p,value]);}
 const reset=()=>{setQuery("");setActive([]);setCollection("all");};
 // The server renders meaningful verified links. Restore the last explicit
 // browsing context only when returning through this history entry.
 useEffect(()=>{
  const state=history.state?.templateFilters;
  if(state && typeof state.query==="string" && Array.isArray(state.active)){
   setQuery(state.query.slice(0,200));
   setActive(state.active.filter((v:unknown)=>typeof v==="string"&&templateFacets.some(f=>(f.values as readonly string[]).includes(v))));
   if(state.mode==="presets"||state.mode==="downloads")setMode(state.mode);
   if(state.collection==="all"||state.collection==="styles"||state.collection==="examples")setCollection(state.collection);
  }
 },[]);
 function saveFilters(){history.replaceState({...history.state,templateFilters:{query,active,mode,collection}},"");}
 // A workspace host may navigate without discarding the memory-only guest
 // draft. Real URLs remain in SSR markup and modifier/new-tab clicks work.
 function follow(event:MouseEvent<HTMLAnchorElement>,action?:()=>void){
  saveFilters();
  if(action&&!event.defaultPrevented&&event.button===0&&!event.metaKey&&!event.ctrlKey&&!event.shiftKey&&!event.altKey){
   event.preventDefault();
   action();
  }
 }
 const filterBody=templateFacets.map(f=><fieldset key={f.key}><legend>{f.label}</legend>{f.values.map(v=><Label className="tpl-filter-option" key={v}><Checkbox checked={active.includes(v)} onCheckedChange={()=>toggle(v)}/><span>{v}</span></Label>)}</fieldset>);
 const drawCard=(t:EditorPresetFamily & {exampleOf?:string})=>{
  const verified=templates.find(v=>v.slug===t.slug);
  const detailHref="/templates/"+t.slug+"/";
  const labels=verified?[...new Set((Object.keys(verified.variants) as PublicFormat[]).map(f=>formatLabels[f]))]:[];
  const Frame=mode==="downloads"?"div":"span";
  const content=<>
   <Frame className="tpl-preview-link">
    <img className="tpl-thumbnail" src={t.preview.url} width={t.preview.width} height={t.preview.height} alt={t.title+" fictional resume preview"} loading="lazy" decoding="async"/>
    {mode==="presets"&&<span className="tpl-variant-count">{t.variants.length} presets</span>}
   </Frame>
   <Frame className="tpl-card-body">
    <Frame className="tpl-card-heading">
     {mode==="downloads"?<h3>{t.title}</h3>:<span role="heading" aria-level={2} className="tpl-card-preset-heading">{t.title}</span>}
     {mode==="downloads"&&<Frame className="tpl-format-chips" aria-label="Verified formats">{labels.map(f=><Badge variant="outline" key={f}>{f}</Badge>)}</Frame>}
    </Frame>
    <Frame className="tpl-card-description">{t.description}</Frame>
    <Frame className="tpl-tags"><Badge variant="secondary">{t.stages[0]}</Badge><Badge variant="outline">{t.layout}</Badge><Badge variant="outline">{t.types[0]}</Badge></Frame>
   </Frame>
  </>;
  return <Card className="tpl-card" key={t.slug}>
    {mode==="downloads"?
     <a className="tpl-card-main" href={detailHref} target={onPreview?"_blank":undefined} rel={onPreview?"noopener":undefined} onClick={event=>follow(event,onPreview?()=>onPreview(t.slug):undefined)} aria-label={"Open "+t.title+" template details"}>{content}</a>:
     <Button type="button" variant="ghost" className="tpl-card-main tpl-preset-preview" onClick={()=>setVariantSlug(t.slug)} aria-label={"Browse "+t.title+" variants"}>{content}</Button>}
    <div className="tpl-use-row">
     <Button asChild variant="ghost" size="sm" className="tpl-use-template">
      <a href={mode==="downloads"?"/resumes/new?template="+t.slug:editorPresetHref(t.representativeId)}
       onClick={event=>follow(event,mode==="downloads"?(onUseTemplate?()=>onUseTemplate(t.slug):undefined):(onUsePreset?()=>onUsePreset(t.representativeId):undefined))}
       aria-label={"Use template: "+t.title} title={"Use template: "+t.title}>Use template <ArrowUpRight size={15} aria-hidden="true"/></a>
     </Button>
    </div>
   </Card>;
 };
 return <div ref={portalRef} className="tpl-explore"><DestinyPortalProvider value={portal}>
  <div className="tpl-page-title"><h1>Templates</h1><p>Find a layout, make it yours, or download a verified file.</p></div>
  <nav className="tpl-scope-tabs" aria-label="Templates">
   <Button asChild variant="ghost"><a href="/templates/" aria-current="page" onClick={event=>follow(event,onMyTemplates?()=>{}:undefined)}><PanelsTopLeft size={16} aria-hidden="true"/>Explore</a></Button>
   <Button asChild variant="ghost"><a href="/resumes/templates" onClick={event=>follow(event,onMyTemplates)}><Folder size={16} aria-hidden="true"/>My templates</a></Button>
  </nav>
  <section className="tpl-gallery-region" aria-label="Explore templates">
   <div className="tpl-search-row">
    <div className="tpl-search"><Search size={18} aria-hidden="true"/><Input type="search" maxLength={200} value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search templates, roles, styles…" aria-label="Search templates"/></div>
    <Button className="tpl-filter-button" variant="outline" onClick={()=>setFilterOpen(true)}><SlidersHorizontal size={17} aria-hidden="true"/> Filters{active.length>0?" · "+active.length:""}</Button>
   </div>
   <div className="tpl-dataset">
    <div className="tpl-mode-switch" role="group" aria-label="Template collection">
     <Button variant={mode==="downloads"?"secondary":"ghost"} aria-pressed={mode==="downloads"} onClick={()=>setMode("downloads")}><Download size={15} aria-hidden="true"/>Verified downloads</Button>
     <Button variant={mode==="presets"?"secondary":"ghost"} aria-pressed={mode==="presets"} onClick={()=>setMode("presets")}><PanelsTopLeft size={15} aria-hidden="true"/>Editor presets</Button>
    </div>
    <span role="status" className="tpl-muted tpl-count">{mode==="downloads"?downloadCount:results.length+" "+(results.length===1?"style":"styles")+" · "+presetCount+" presets total"}</span>
   </div>
   {mode==="downloads"&&<div className="tpl-example-switch" role="group" aria-label="Verified download collection">{([["all","All"],["styles","Template styles"],["examples","Role examples"]] as const).map(([key,label])=><Button key={key} variant={collection===key?"secondary":"ghost"} size="sm" aria-pressed={collection===key} onClick={()=>setCollection(key)}>{label}</Button>)}</div>}
   {!!active.length&&<div className="tpl-chips">{active.map(v=><Button variant="outline" size="sm" key={v} onClick={()=>toggle(v)} aria-label={"Remove "+v+" filter"}>{v}<X size={12} aria-hidden="true"/></Button>)}<Button variant="ghost" size="sm" onClick={reset}>Clear all</Button></div>}
   {mode==="presets"&&<p className="tpl-preset-note">Use any preset in the editor. Role and color variants are grouped by layout; download availability belongs to verified templates.</p>}
   <div className="tpl-gallery">{mode==="presets"?results.map(drawCard):<>
    {styleResults.length>0&&<h2 className="tpl-group-label">Template styles</h2>}
    {downloadCards.filter(t=>!t.exampleOf).map(drawCard)}
    {exampleResults.length>0&&<h2 className="tpl-group-label">Role examples</h2>}
    {downloadCards.filter(t=>!!t.exampleOf).map(drawCard)}
   </>}</div>
   {!results.length&&<div className="tpl-empty"><Search size={26} aria-hidden="true"/><h2>No templates found</h2><Button variant="outline" onClick={reset}>Clear search and filters</Button></div>}
  </section>
  <Sheet open={filterOpen} onOpenChange={setFilterOpen}><SheetContent side="right" className="tpl-explore-sheet tpl-filter-sheet"><SheetHeader><SheetTitle>Filter templates</SheetTitle><SheetDescription className="sr-only">Choose experience, type, layout and style.</SheetDescription></SheetHeader><div className="tpl-sheet-filters">{filterBody}</div><SheetFooter><Button variant="outline" onClick={reset}>Clear all</Button><Button onClick={()=>setFilterOpen(false)}>Show {results.length} {mode==="downloads"?"templates":"styles"}</Button></SheetFooter></SheetContent></Sheet>
  <Sheet open={!!variant} onOpenChange={open=>{if(!open)setVariantSlug("");}}><SheetContent side="right" className="tpl-explore-sheet tpl-variant-sheet"><SheetHeader><SheetTitle>{variant?.title} variants</SheetTitle><SheetDescription>Editor presets</SheetDescription></SheetHeader><div className="tpl-variant-list">{variant?.variants.map(v=><div className="tpl-variant-row" key={v.id}><span className="tpl-swatch" style={{background:v.color}} aria-hidden="true"/><div><strong>{v.name}</strong><small>{variant.title} layout</small></div><Button asChild variant="outline" size="sm"><a href={editorPresetHref(v.id)} onClick={event=>follow(event,onUsePreset?()=>{setVariantSlug("");onUsePreset(v.id);}:undefined)} aria-label={"Use "+v.name+" editor preset"}>Use</a></Button></div>)}</div></SheetContent></Sheet>
 </DestinyPortalProvider></div>;
}
