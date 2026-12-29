import { useCallback, useEffect, useState } from "react";
import { ArrowUpRight, ChevronRight, LayoutTemplate, Search, SlidersHorizontal, X } from "lucide-react";
import { Badge, Button, Card, Checkbox, Input, Label, Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle, DestinyPortalProvider } from "@unownone/destiny";
import { filterPublicTemplates, templateFacets } from "../../packages/templates/public-catalog.ts";
import type { PublishedTemplate } from "../../packages/templates/published-catalog.ts";
export function TemplateCatalog({templates}:{templates:PublishedTemplate[]}){
 const [query,setQuery]=useState("");
 const [active,setActive]=useState<string[]>([]);
 const [filterOpen,setFilterOpen]=useState(false);
 const [portal,setPortal]=useState<HTMLElement>();
 const portalRef=useCallback((el:HTMLDivElement|null)=>setPortal(el??undefined),[]);
 const results=filterPublicTemplates(templates,query,active);
 function toggle(value:string){setActive(p=>p.includes(value)?p.filter(v=>v!==value):[...p,value]);}
 const reset=()=>{setQuery("");setActive([]);};
 // History restores filters after visiting a detail; never filter until an explicit interaction or browser back restoration.
 useEffect(()=>{
  const state=history.state?.templateFilters;
  if(state && typeof state.query==="string" && Array.isArray(state.active)){
   setQuery(state.query.slice(0,200));
   setActive(state.active.filter((v:unknown)=>typeof v==="string"&&templateFacets.some(f=>(f.values as readonly string[]).includes(v))));
  }
 },[]);
 function saveFilters(){history.replaceState({...history.state,templateFilters:{query,active}},"");}
 const filterBody=templateFacets.map(f=><fieldset key={f.key}><legend>{f.label}</legend>{f.values.map(v=><Label className="tpl-filter-option" key={v}><Checkbox checked={active.includes(v)} onCheckedChange={()=>toggle(v)}/><span>{v}</span></Label>)}</fieldset>);
 return <div ref={portalRef}><DestinyPortalProvider value={portal}>
  <div className="tpl-intro"><span className="tpl-eyebrow"><LayoutTemplate size={15} aria-hidden="true"/> Template library</span><h1>Find a resume that fits.</h1><p>Free, editable templates. Download or make one yours in Resume AI.</p></div>
  <div className="tpl-library">
   <aside className="tpl-filters" aria-label="Template filters"><div className="tpl-filter-head"><h2>Filters</h2><Button variant="ghost" size="sm" onClick={reset}>Clear all</Button></div>{filterBody}</aside>
   <section className="tpl-gallery-region" aria-label="Templates">
    <div className="tpl-search-row"><div className="tpl-search"><Search size={18} aria-hidden="true"/><Input type="search" maxLength={200} value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search templates, roles, styles…" aria-label="Search templates"/></div><Button className="tpl-mobile-filter" variant="outline" onClick={()=>setFilterOpen(true)}><SlidersHorizontal size={17} aria-hidden="true"/> Filters{active.length>0?" ("+active.length+")":""}</Button></div>
    <div className="tpl-result-row"><span role="status">{results.length} {results.length===1?"template":"templates"}</span><span className="tpl-muted">All downloads free</span></div>
    {!!active.length&&<div className="tpl-chips">{active.map(v=><Button variant="outline" size="sm" key={v} onClick={()=>toggle(v)} aria-label={"Remove "+v+" filter"}>{v}<X size={12} aria-hidden="true"/></Button>)}<Button variant="ghost" size="sm" onClick={reset}>Clear all</Button></div>}
    <div className="tpl-gallery">{results.map(t=><Card className="tpl-card" key={t.slug}>
      <a className="tpl-preview-link" href={"/templates/"+t.slug+"/"} onClick={saveFilters} aria-label={"Preview "+t.title}><img className="tpl-thumbnail" src={t.preview[0].url} width={t.preview[0].width} height={t.preview[0].height} alt={t.title+" resume template preview"} loading="lazy" decoding="async"/></a>
      <div className="tpl-card-body"><a className="tpl-card-title" href={"/templates/"+t.slug+"/"} onClick={saveFilters}>{t.title}<ChevronRight size={16} aria-hidden="true"/></a><p>{t.description}</p><div className="tpl-tags"><Badge variant="secondary">{t.stages[0]}</Badge><Badge variant="outline">{t.layout}</Badge><Badge variant="outline">{t.types[0]}</Badge></div><div className="tpl-card-actions"><Button asChild variant="outline" size="sm"><a href={"/templates/"+t.slug+"/"} onClick={saveFilters}>Preview <ArrowUpRight size={13} aria-hidden="true"/></a></Button></div></div>
    </Card>)}</div>
    {!results.length&&<div className="tpl-empty"><Search size={32} aria-hidden="true"/><h2>{templates.length?"No templates found":"Templates are coming soon"}</h2>{templates.length?<><p>Try another search or remove a filter.</p><Button onClick={reset}>Clear search and filters</Button></>:<Button asChild><a href="/">Open editor</a></Button>}</div>}
   </section>
  </div>
  <Sheet open={filterOpen} onOpenChange={setFilterOpen}><SheetContent side="bottom" className="tpl-filter-sheet"><SheetHeader><SheetTitle>Filter templates</SheetTitle><SheetDescription className="sr-only">Choose experience, type, layout and style.</SheetDescription></SheetHeader><div className="tpl-sheet-filters">{filterBody}</div><SheetFooter><Button variant="outline" onClick={reset}>Clear all</Button><Button onClick={()=>setFilterOpen(false)}>Show {results.length} {results.length===1?"template":"templates"}</Button></SheetFooter></SheetContent></Sheet>
 </DestinyPortalProvider></div>;
}
