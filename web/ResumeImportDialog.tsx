import { useEffect, useRef, useState } from "react";
import { Button, Field, FieldLabel, Input, Checkbox, FieldDescription, Spinner, NativeSelect,NativeSelectOption, Collapsible,CollapsibleTrigger,CollapsibleContent } from "@unownone/destiny";

import { TransferDialog, TransferFileTile, TransferFinding, TransferPaper,TransferSteps,TransferSummary } from "./TransferUI.tsx";
import type { ResumeDraft, ResumeDesign, ResumeNode } from "../packages/domain/types.ts";
import { stageImport,importEvidence } from "../server/import-evidence.ts";
import { z } from "zod";
import { uniformPdfPaper } from "./import-paper.ts";
import Preview from "./Preview.tsx";
type Candidate = { children:ResumeNode[]; design:Partial<ResumeDesign>; notices:string[]; detail:string };
const schema=z.strictObject(importEvidence);
type Evidence=z.infer<typeof schema>;
const stages=["Choose file","Read","Match","Review"] as const;
export function ResumeImportDialog({folderId,folderName,design,close,apply,dark,scheme}:{
  folderId:string;folderName:string;design:Partial<ResumeDesign>;close:()=>void;
  apply:(input:Pick<ResumeDraft,"name"|"children"|"design"|"folderId">)=>Promise<void>;dark:boolean;scheme:string
}){
  const active=useRef<AbortController|null>(null);
  const committing=useRef(false);
  const [file,setFile]=useState<File|null>(null),[candidate,setCandidate]=useState<Candidate|null>(null);
  const [name,setName]=useState(""),[stage,setStage]=useState(0),[error,setError]=useState(""),[accept,setAccept]=useState(false);
  const [busy,setBusy]=useState(false),[entries,setEntries]=useState<string[]>([]),[entry,setEntry]=useState("");
  const [preservePaper,setPreservePaper]=useState(false);
  const [reviewEvidence,setReviewEvidence]=useState<Evidence|null>(null);
  const [sourceNotices,setSourceNotices]=useState<string[]>([]);
  const [reviewFont,setReviewFont]=useState(design.font||"Inter");
  useEffect(()=>()=>active.current?.abort(),[]);
  function reset(next:File|null){
    active.current?.abort();setFile(next);setCandidate(null);setError("");setAccept(false);setStage(0);setEntries([]);setEntry("");setPreservePaper(false);setReviewEvidence(null);setReviewFont(design.font||"Inter");
    setName(next?.name.replace(/\.(pdf|tex|zip|json)$/iu,"").slice(0,150)||"");
  }
  async function read(){
    if(!file||busy)return;active.current?.abort();const controller=new AbortController();active.current=controller;
    setBusy(true);setError("");setStage(1);setCandidate(null);setAccept(false);
    const signal=controller.signal;const notices:string[]=[];let nextDesign={...design};
    try{
      let evidence:unknown;let detail="Evidence file";
      if(/\.pdf$/iu.test(file.name)){
        const {extractBrowserPdfEvidence}=await import("./pdf-import.ts");const pdf=await extractBrowserPdfEvidence(file,{signal});
        detail=pdf.pages.length+" source pages";evidence=pdf.evidence;
        const paper=uniformPdfPaper(pdf.pages);if(paper)nextDesign={...nextDesign,paper};
        notices.push(...pdf.warnings.map(w=>"Page "+w.page+": "+w.code.replaceAll("_"," ")));
        notices.push("PDF text and links are extracted locally. Layout, font and page breaks require review.");
      }else if(/\.(tex|zip)$/iu.test(file.name)){
        const {prepareTexImport}=await import("./tex-import-evidence.ts");
        const result=await prepareTexImport(file,{entry:entry||undefined,signal});
        if(!result.evidence){setEntries(result.entries);throw Error(result.entries.length>1?"Choose the main TeX document and retry.":"Required TeX source content could not be recovered.");}
        evidence=result.evidence;detail="Editable TeX source";
        notices.push(...result.issues.map(w=>w.file+": "+w.message));
        notices.push("TeX is parsed without running it. Unsupported formatting and assets must be reviewed.");
      }else if(/\.json$/iu.test(file.name)){
        if(file.size>500000)throw Error("Evidence file is too large.");
        const input=JSON.parse(await file.text());evidence=input.evidence??input;
      }else throw Error("Choose a PDF, TeX, ZIP or extracted evidence JSON file.");
      signal.throwIfAborted();setStage(2);
      const parsed=schema.parse(evidence);const result=stageImport(parsed);signal.throwIfAborted();setReviewEvidence(parsed);setSourceNotices([...notices]);
      notices.push(...result.warnings.map(w=>"Source "+w.sourceId+": "+w.code.replaceAll("_"," ")));
      setCandidate({children:result.children,design:nextDesign,notices:[...new Set(notices)],detail});setStage(3);
    }catch(e){if(!signal.aborted)setError(e instanceof Error?e.message:"Unable to read this file.");}
    finally{if(!signal.aborted)setBusy(false);}
  }
  function changeKind(index:number,kind:Evidence["rows"][number]["kind"]){
    if(!reviewEvidence||!candidate)return;
    const next={...reviewEvidence,rows:reviewEvidence.rows.map((row,i)=>i===index?{...row,kind}:row)};
    try{
      const result=stageImport(schema.parse(next));
      setReviewEvidence(next);setCandidate({...candidate,children:result.children,notices:[...new Set([...sourceNotices,...result.warnings.map(w=>"Source "+w.sourceId+": "+w.code.replaceAll("_"," "))])]});
      setAccept(false);
    }catch(e){setError(e instanceof Error?e.message:"Could not regroup this row.");}
  }
  async function create(){
    if(!candidate||busy||!name.trim()||(candidate.notices.length>0&&!accept))return;
    committing.current=true;setBusy(true);setError("");
    try{await apply({name:name.trim(),folderId,children:candidate.children,design:{...candidate.design,font:reviewFont,paper:preservePaper?candidate.design.paper:design.paper}});}
    catch(e){setError(e instanceof Error?e.message:"Could not create resume.");setBusy(false);}
    finally{committing.current=false;}
  }
  const state=busy?"loading":error?"retry":candidate?(candidate.notices.length?"warning":"success"):"empty";
  return <TransferDialog open onClose={()=>{if(!committing.current){active.current?.abort();close()}}} title="Import resume" stage={stages[stage]} state={state}
      appearance={{dark,scheme}} preview={candidate?<><p className="muted">Editable candidate preview · not source fidelity</p><Preview readonly draft={{children:candidate.children,design:{...candidate.design,font:reviewFont,paper:preservePaper?candidate.design.paper:design.paper}}}/></>:<TransferPaper working={busy}>Choose a resume to review</TransferPaper>}
      actions={<><Button variant="ghost" type="button" disabled={committing.current} onClick={()=>{active.current?.abort();close()}}>Cancel</Button>{candidate?<Button disabled={busy||!name.trim()||(candidate.notices.length>0&&!accept)} onClick={()=>void create()}>Create imported resume</Button>:<Button disabled={!file||busy} onClick={()=>void read()}>{busy?<><Spinner/>Reading…</>:"Read and review"}</Button>}</>}>
    <TransferSteps labels={stages} current={stage}/>
    <Field><FieldLabel htmlFor="import-resume-file">Resume file</FieldLabel><Input id="import-resume-file" type="file" accept=".pdf,.tex,.zip,.json" disabled={busy} onChange={e=>reset(e.target.files?.[0]??null)}/><FieldDescription>PDF, TeX, ZIP or extracted evidence JSON. No source file is uploaded.</FieldDescription></Field>
    {file&&<TransferFileTile name={file.name} detail={candidate?.detail??Math.ceil(file.size/1024)+" KB"}/>}
    {entries.length>1&&!candidate&&<Field><FieldLabel>Main TeX file</FieldLabel>{entries.map(item=><Button key={item} variant={entry===item?"default":"outline"} onClick={()=>setEntry(item)}>{item}</Button>)}</Field>}
    {error&&<TransferFinding severity="blocked" title="Could not continue">{error}</TransferFinding>}
    {candidate&&<>
      <TransferSummary items={[{label:"Destination",value:folderName+" · New private resume"},{label:"Top-level blocks",value:String(candidate.children.length)}]}/>
      <Field><FieldLabel htmlFor="import-resume-name">Resume name</FieldLabel><Input id="import-resume-name" value={name} maxLength={150} onChange={e=>setName(e.target.value)}/></Field>
      <Field><FieldLabel htmlFor="import-review-font">Font for editable draft</FieldLabel><NativeSelect id="import-review-font" value={reviewFont} onChange={e=>{setReviewFont(e.target.value);setAccept(false)}}>{[...new Set([design.font||"Inter","Inter","Instrument Sans","Noto Sans","Space Grotesk","Source Serif 4"])].map(font=><NativeSelectOption key={font} value={font}>{font}</NativeSelectOption>)}</NativeSelect><FieldDescription>Choose a substitute if the original font was not verified.</FieldDescription></Field>
      {reviewEvidence&&<Collapsible><CollapsibleTrigger asChild><Button variant="ghost">Review source grouping ({reviewEvidence.rows.length} rows)</Button></CollapsibleTrigger><CollapsibleContent>{reviewEvidence.rows.map((row,i)=><Field key={row.sourceId}><FieldLabel htmlFor={"import-row-kind-"+i}>{row.runs.map(run=>run.text).join("").slice(0,90)}</FieldLabel><NativeSelect id={"import-row-kind-"+i} value={row.kind} onChange={e=>changeKind(i,e.target.value as Evidence["rows"][number]["kind"])}>{(["header","heading","experience-heading","employer","role","paragraph","bullet"] as const).map(kind=><NativeSelectOption key={kind} value={kind}>{kind.replace("-"," ")}</NativeSelectOption>)}</NativeSelect></Field>)}</CollapsibleContent></Collapsible>}
      {candidate.design.paper && candidate.design.paper!==design.paper && <Field orientation="horizontal"><Checkbox id="preserve-import-paper" checked={preservePaper} onCheckedChange={v=>setPreservePaper(v===true)}/><FieldLabel htmlFor="preserve-import-paper">Use detected source paper: {candidate.design.paper}</FieldLabel></Field>}
      {candidate.notices.map(notice=><TransferFinding severity="warning" title="Review" key={notice}>{notice}</TransferFinding>)}
      {!!candidate.notices.length&&<Field orientation="horizontal"><Checkbox id="accept-import-warnings" checked={accept} onCheckedChange={v=>setAccept(v===true)}/><FieldLabel htmlFor="accept-import-warnings">I reviewed these limitations</FieldLabel></Field>}
    </>}
  </TransferDialog>;
}
