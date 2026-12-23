import { useEffect, useRef, useState } from "react";
import { Button, Field, FieldLabel, Input, Checkbox, FieldDescription, Spinner, NativeSelect,NativeSelectOption, Collapsible,CollapsibleTrigger,CollapsibleContent } from "@unownone/destiny";

import { TransferDialog, TransferFileTile, TransferFinding, TransferPaper,TransferSteps,TransferSummary } from "./TransferUI.tsx";
import type { ResumeDraft, ResumeDesign, ResumeNode } from "../packages/domain/types.ts";
import { stageImport,importEvidence } from "../server/import-evidence.ts";
import type { ImportEvidence, ImportWarning } from "../server/import-evidence.ts";
import { isResumeFont } from "../packages/fonts/catalog.ts";
import { childrenSchema } from "../server/resume-contract.ts";
import { z } from "zod";
import { correctImport,importCounts,reviewFinding,importWarningKey,ImportOutcomeUnknown } from "./import-review.ts";
import type { ReviewCorrection } from "./import-review.ts";
import Preview from "./Preview.tsx";

type Candidate = { children:ResumeNode[]; design:Partial<ResumeDesign>; warnings:ImportWarning[]; detail:string };
type Evidence=ImportEvidence;
type ImportInput=Pick<ResumeDraft,"name"|"children"|"design"|"folderId">;
const schema=z.strictObject(importEvidence);
const stagedChildren=childrenSchema(z.strictObject({}));
const stages=["Choose file","Read","Match","Review"] as const;
const kinds=["header","heading","experience-heading","employer","role","paragraph","bullet"] as const;
function match(input:Evidence) {
  const result=stageImport(schema.parse(input));
  return {...result,children:stagedChildren.parse(result.children)};
}
export function ResumeImportDialog({folderId,folderName,design,close,apply,dark,scheme,replacement,replacementUnavailable=false,guest=false}:{
  folderId:string;folderName:string;design:Partial<ResumeDesign>;close:()=>void;
  apply:(input:ImportInput,replace?:ResumeDraft)=>Promise<void>;dark:boolean;scheme:string;
  replacement?:ResumeDraft|null;replacementUnavailable?:boolean;guest?:boolean;
}){
  const active=useRef<AbortController|null>(null);
  const committing=useRef(false);
  const [file,setFile]=useState<File|null>(null),[candidate,setCandidate]=useState<Candidate|null>(null);
  const [name,setName]=useState(""),[stage,setStage]=useState(0),[error,setError]=useState(""),[accept,setAccept]=useState(false);
  const [busy,setBusy]=useState(false);
  const [outcomeUnknown,setOutcomeUnknown]=useState(false);
  const [previewVisible,setPreviewVisible]=useState(()=>!matchMedia("(max-width: 43rem)").matches);
  const [reviewEvidence,setReviewEvidence]=useState<Evidence|null>(null);
  const [originalEvidence,setOriginalEvidence]=useState<Evidence|null>(null);
  const [originalWarnings,setOriginalWarnings]=useState<ImportWarning[]>([]);
  const [reviewFont,setReviewFont]=useState(design.font||"Inter");
  const [linkInputs,setLinkInputs]=useState<Record<string,string>>({});
  const [replace,setReplace]=useState(false),[confirmReplace,setConfirmReplace]=useState(false);
  useEffect(()=>()=>active.current?.abort(),[]);
  function reset(next:File|null){
    if(outcomeUnknown)return;
    active.current?.abort();setBusy(false);setFile(next);setCandidate(null);setError("");setAccept(false);setStage(0);setReviewEvidence(null);setReviewFont(design.font||"Inter");setOriginalEvidence(null);setOriginalWarnings([]);setLinkInputs({});setConfirmReplace(false);setReplace(false);
    setName(next?.name.replace(/\.json$/iu,"").slice(0,150)||"");
  }
  async function read(){
    if(!file||busy||outcomeUnknown)return;active.current?.abort();const controller=new AbortController();active.current=controller;
    setBusy(true);setError("");setStage(1);setCandidate(null);setAccept(false);setConfirmReplace(false);
    const signal=controller.signal;
    try{
      if(!/\.json$/iu.test(file.name))throw Error("Choose an extracted evidence JSON file. Raw PDF, TeX and ZIP conversion is not part of this review workflow.");
      if(file.size>500000)throw Error("Evidence file is too large.");
      const input=JSON.parse(await file.text());
      signal.throwIfAborted();setStage(2);
      // Yield once so the matching state is observable and cancel remains meaningful.
      await new Promise<void>(resolve=>setTimeout(resolve,0));signal.throwIfAborted();
      const parsed=schema.parse(input?.evidence??input);const result=match(parsed);signal.throwIfAborted();
      setReviewEvidence(parsed);setOriginalEvidence(parsed);setOriginalWarnings(result.warnings);setLinkInputs({});
      setCandidate({children:result.children,design:{...design},warnings:result.warnings,detail:"Extracted evidence JSON"});setStage(3);
    }catch(e){if(!signal.aborted)setError(e instanceof Error?e.message:"Unable to read this file.");}
    finally{if(!signal.aborted)setBusy(false);}
  }
  function correct(correction:ReviewCorrection){
    if(!reviewEvidence||!candidate||busy||outcomeUnknown)return;
    try{
      const next=correctImport(reviewEvidence,correction);
      const result=match(next);
      setReviewEvidence(next);setCandidate({...candidate,children:result.children,warnings:result.warnings});
      setAccept(false);setConfirmReplace(false);setError("");
    }catch(e){setError(e instanceof Error?e.message:"Could not correct this row.");}
  }
  function revert(){
    if(!originalEvidence||!candidate||outcomeUnknown)return;
    const result=match(originalEvidence);
    setReviewEvidence(originalEvidence);setCandidate({...candidate,children:result.children,warnings:result.warnings});
    setAccept(false);setConfirmReplace(false);setLinkInputs({});setError("");
  }
  const findings=[...new Map([...originalWarnings,...(candidate?.warnings??[])].map(w=>[importWarningKey(w),w])).values()];
  const corrections=originalEvidence&&reviewEvidence?originalEvidence.rows.flatMap((row,index)=>{
    const next=reviewEvidence.rows.find(r=>r.sourceId===row.sourceId);
    const location=(row.page?"Page "+row.page+" · ":"")+row.sourceId;
    if(!next)return [{location,original:row.runs.map(r=>r.text).join(""),proposed:"Omitted source row"}];
    const nextIndex=reviewEvidence.rows.indexOf(next);
    if(row.kind!==next.kind||index!==nextIndex)return [{location,original:row.kind+" · source position "+(index+1),proposed:next.kind+" · reviewed position "+(nextIndex+1)}];
    return [];
  }):[];
  const requiresReview=!!candidate;
  const applyBlocked=busy||outcomeUnknown||(!(replace?replacement?.name:name.trim()))||(requiresReview&&!accept)||(replace&&(!replacement||replacementUnavailable||!confirmReplace));
  async function create(){
    if(!candidate||applyBlocked||committing.current)return;
    committing.current=true;setBusy(true);setError("");
    try{await apply({name:replace?replacement!.name:name.trim(),folderId:replace?replacement!.folderId:folderId,children:candidate.children,design:{...candidate.design,font:reviewFont}},replace?replacement!:undefined);}
    catch(e){if(e instanceof ImportOutcomeUnknown)setOutcomeUnknown(true);setError(e instanceof Error?e.message:"Could not create resume.");setBusy(false);}
    finally{committing.current=false;}
  }
  const state=busy?"loading":outcomeUnknown?"blocked":error?"retry":candidate?(!accept?"warning":"success"):"empty";
  const counts=candidate?importCounts(candidate.children):null;
  return <TransferDialog open onClose={()=>{if(!committing.current){active.current?.abort();close()}}} title="Import resume" stage={stages[stage]} state={state}
      appearance={{dark,scheme}} preview={candidate?<Collapsible open={previewVisible} onOpenChange={setPreviewVisible}>
        <CollapsibleTrigger asChild><Button variant="ghost" type="button">{previewVisible?"Hide candidate preview":"Show candidate preview"}</Button></CollapsibleTrigger>
        <CollapsibleContent><p className="muted">Editable candidate preview · not source fidelity</p><Preview readonly draft={{children:candidate.children,design:{...candidate.design,font:reviewFont}}}/></CollapsibleContent>
      </Collapsible>:<TransferPaper working={busy}>Choose a resume to review</TransferPaper>}
      actions={<><Button variant="ghost" type="button" disabled={committing.current} onClick={()=>{active.current?.abort();close()}}>{outcomeUnknown?"Close and inspect workspace":"Cancel"}</Button>{candidate?<Button disabled={applyBlocked} onClick={()=>void create()}>{replace?"Replace saved resume":"Create imported resume"}</Button>:<Button disabled={!file||busy} onClick={()=>void read()}>{busy?<><Spinner/>Reading…</>:stage===0?"Read and review":"Retry read"}</Button>}</>}>
    <TransferSteps labels={stages} current={stage}/>
    <Field><FieldLabel htmlFor="import-resume-file">Resume file</FieldLabel><Input id="import-resume-file" type="file" accept=".json,application/json" disabled={busy||outcomeUnknown} onChange={e=>reset(e.target.files?.[0]??null)}/><FieldDescription>Extracted evidence JSON only. This reviews normalized rows from PDF, DOCX, LaTeX or other sources; it does not convert raw files. No source file is uploaded.</FieldDescription></Field>
    {!candidate&&!busy&&<Collapsible><CollapsibleTrigger asChild><Button type="button" variant="ghost">How to obtain evidence JSON</Button></CollapsibleTrigger>
      <CollapsibleContent><p>Ask your AI to extract the authorized source as the input to the Resume AI MCP <code>import_stage</code> tool, and save that input as a <code>.json</code> file. Do not use the returned candidate tree. Keep the rows in verified reading order and do not invent dates or URLs.</p>
        <p>Example (fictional; source IDs are unique):</p><pre style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{JSON.stringify({format:"other",rows:[{sourceId:"name",kind:"header",runs:[{text:"Example Person"}]},{sourceId:"summary",kind:"paragraph",runs:[{text:"Example experience"}]}]},null,2)}</pre>
      </CollapsibleContent></Collapsible>}
    {file&&<TransferFileTile name={file.name} detail={candidate?.detail??Math.ceil(file.size/1024)+" KB"}/>}
    {error&&<TransferFinding severity="blocked" title="Could not continue">{error}</TransferFinding>}
    {candidate&&counts&&<div inert={busy||outcomeUnknown}>
      <TransferSummary items={[{label:"Destination",value:replace&&replacement?replacement.name+" · Replace revision "+replacement.revision:folderName+(guest?" · New guest draft":" · New private resume")},{label:"Sections",value:String(counts.sections)},{label:"Total blocks",value:String(counts.blocks)}]}/>
      {replacement&&<Field><FieldLabel htmlFor="import-destination">Import destination</FieldLabel><NativeSelect id="import-destination" value={replace?"replace":"new"} onChange={e=>{setReplace(e.target.value==="replace");setConfirmReplace(false);setAccept(false);}}><NativeSelectOption value="new">New resume (recommended)</NativeSelectOption><NativeSelectOption value="replace" disabled={replacementUnavailable}>Replace {replacement.name} (revision {replacement.revision})</NativeSelectOption></NativeSelect>
      {replacementUnavailable&&<FieldDescription>Replacement is unavailable because the saved revision changed, is locked, or has unsaved edits. Reopen review before replacing it.</FieldDescription>}
      </Field>}
      {replace?<Field orientation="horizontal"><Checkbox id="confirm-import-replace" checked={confirmReplace} onCheckedChange={v=>setConfirmReplace(v===true)}/><FieldLabel htmlFor="confirm-import-replace">I confirm replacing the saved resume content and design, including removal of its current portrait. Published revisions are unchanged.</FieldLabel></Field>:<Field><FieldLabel htmlFor="import-resume-name">Resume name</FieldLabel><Input id="import-resume-name" value={name} maxLength={150} onChange={e=>setName(e.target.value)}/></Field>}
      <Field><FieldLabel htmlFor="import-review-font">Font for editable draft</FieldLabel><NativeSelect id="import-review-font" value={reviewFont} onChange={e=>{setReviewFont(e.target.value);setAccept(false);setConfirmReplace(false);}}>{[...new Set([design.font||"Inter","Inter","Instrument Sans","Noto Sans","Space Grotesk","Source Serif 4",...(originalEvidence?.rows.flatMap(row=>row.observedFont&&isResumeFont(row.observedFont)?[row.observedFont]:[])??[])])].map(font=><NativeSelectOption key={font} value={font}>{font}</NativeSelectOption>)}</NativeSelect><FieldDescription>Choose a substitute if the original font was not verified.</FieldDescription></Field>
      {reviewEvidence&&<Collapsible><CollapsibleTrigger asChild><Button variant="ghost">Review source grouping ({reviewEvidence.rows.length} rows)</Button></CollapsibleTrigger><CollapsibleContent>{reviewEvidence.rows.map((row,i)=><Field key={row.sourceId}><FieldLabel htmlFor={"import-row-kind-"+i}>{row.runs.map(run=>run.text).join("").slice(0,90)}</FieldLabel><NativeSelect id={"import-row-kind-"+i} value={row.kind} onChange={e=>correct({kind:"row-kind",sourceId:row.sourceId,value:e.target.value as Evidence["rows"][number]["kind"]})}>{kinds.map(kind=><NativeSelectOption key={kind} value={kind}>{kind.replaceAll("-"," ")}</NativeSelectOption>)}</NativeSelect><div className="row"><Button variant="ghost" disabled={i===0} onClick={()=>correct({kind:"move-row",sourceId:row.sourceId,direction:-1})}>Move row up</Button><Button variant="ghost" disabled={i===reviewEvidence.rows.length-1} onClick={()=>correct({kind:"move-row",sourceId:row.sourceId,direction:1})}>Move row down</Button></div><Button variant="ghost" onClick={()=>correct({kind:"omit-row",sourceId:row.sourceId})}>Omit this source row</Button></Field>)}<Button variant="outline" onClick={revert}>Reset source corrections</Button></CollapsibleContent></Collapsible>}
      {corrections.length>0&&<TransferFinding severity="warning" title="Explicit source grouping and omissions">
        {corrections.map(item=><TransferSummary key={item.location} items={[
          {label:"Source",value:item.location},{label:"Original",value:item.original},{label:"Proposed",value:item.proposed},
          {label:"Impact",value:"Changes the imported editable structure or reading order; source file remains unchanged."}
        ]}/>)}
      </TransferFinding>}
      {originalEvidence&&reviewEvidence&&findings.map(warning=>{
        const key=importWarningKey(warning),finding=reviewFinding(warning,originalEvidence,reviewEvidence,reviewFont,candidate.children);
        const row=reviewEvidence.rows.find(row=>row.sourceId===warning.sourceId);
        const run=warning.runIndex===undefined?undefined:row?.runs[warning.runIndex];
        return <TransferFinding severity="warning" title={warning.code.replaceAll("_"," ")} key={key}>
          <TransferSummary items={[{label:"Source",value:finding.location},{label:"Original",value:finding.before},{label:"Proposed",value:finding.after},{label:"Impact",value:finding.impact}]}/>
          {warning.code.startsWith("link_")&&run?.link&&warning.runIndex!==undefined&&<Field>
            <FieldLabel htmlFor={"import-url-"+key}>Verified source URL</FieldLabel><Input id={"import-url-"+key} value={linkInputs[key]??""} placeholder="Enter the confirmed target" maxLength={2048} onChange={e=>setLinkInputs(previous=>({...previous,[key]:e.target.value}))}/>
            <Button variant="outline" disabled={!linkInputs[key]?.trim()} onClick={()=>correct({kind:"link",sourceId:warning.sourceId,runIndex:warning.runIndex!,value:linkInputs[key]})}>Use verified URL</Button>
            <Button variant="ghost" onClick={()=>correct({kind:"link",sourceId:warning.sourceId,runIndex:warning.runIndex!,value:null})}>Omit hyperlink</Button>
          </Field>}
          {warning.code.startsWith("date_")&&row?.date&&<Field>
            <Button variant="outline" disabled={row.kind!=="role"||row.runs.map(run=>run.text).join("").includes(row.date.text)} onClick={()=>correct({kind:"date",sourceId:row.sourceId,value:"separate"})}>Confirm separate source date</Button>
            <Button variant="ghost" onClick={()=>correct({kind:"date",sourceId:row.sourceId,value:"omit"})}>Omit separate date</Button>
          </Field>}
          {warning.code.includes("group")||warning.code.includes("hierarchy")?<small>Correct the row grouping under Review source grouping.</small>:null}
        </TransferFinding>
      })}
      {requiresReview&&<Field orientation="horizontal"><Checkbox id="accept-import-warnings" checked={accept} onCheckedChange={v=>setAccept(v===true)}/><FieldLabel htmlFor="accept-import-warnings">I reviewed the original values, proposed changes and remaining limitations</FieldLabel></Field>}
    </div>}
  </TransferDialog>;
}
