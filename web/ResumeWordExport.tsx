import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, AlertDescription, Button, Checkbox, Label } from "@unownone/destiny";
import { encodeResumeDocx, inspectResumeDocx, inspectWordHistoricalRequirements, prepareWordHistoricalEmbedding,prepareWordNativeAdvances,hasWordNativeAdvances,type WordHistoricalEmbeddingOptions,type WordNativeAdvanceOptions } from "../packages/word/export.ts";
import type { selectResumeExport } from "../packages/domain/export-selection.ts";
import { captureAnalyticsEvent } from "./analytics.ts";
import { FileDown } from "lucide-react";
import { ExportAction } from "./ExportAction.tsx";

type Snapshot=ReturnType<typeof selectResumeExport>;
export function ResumeWordExport({snapshot, actionTarget, disabled=false}:{snapshot:Snapshot;actionTarget?:HTMLElement|null;disabled?:boolean}){
 const inDialog=actionTarget!==undefined;
 const [download,setDownload]=useState<{snapshot:Snapshot;embedded:boolean;url:string}|null>(null);
 const [failed,setFailed]=useState<{snapshot:Snapshot;embedded:boolean;error:string}|null>(null);
 const [embedding,setEmbedding]=useState<{snapshot:Snapshot;pending:boolean;options?:WordHistoricalEmbeddingOptions;error?:string}|null>(null);
 const [advance,setAdvance]=useState<{snapshot:Snapshot;options:WordNativeAdvanceOptions}|null>(null);
 const advanceWitness=useMemo(()=>hasWordNativeAdvances(snapshot.draft),[snapshot]);
 const advanceSelected=advance?.snapshot===snapshot?advance.options:undefined;
 const advancePending=Boolean(advanceWitness&&!advanceSelected);
 useEffect(()=>{let active=true;if(advanceWitness)void prepareWordNativeAdvances(snapshot.draft).then(options=>{if(active)setAdvance({snapshot,options});}).catch(()=>{if(active)setAdvance({snapshot,options:{nativeAdvanceFaces:new Map()}});});else setAdvance(null);
 return ()=>{active=false;};},[snapshot,advanceWitness]);
 const embeddingGeneration=useRef(0),objectUrl=useRef<string|null>(null);
 const selected=embedding?.snapshot===snapshot?embedding:null,embedded=Boolean(selected);
 const historical=useMemo(()=>{
   try{return {requirements:inspectWordHistoricalRequirements(snapshot.draft),error:null};}
   catch(e){return {requirements:[],error:e instanceof Error?e.message:"Exact reviewed fonts cannot be embedded."};}
 },[snapshot]);
 const preflight=useMemo(()=>{
   if(selected?.pending||advancePending)return {warnings:[],error:null};
   if(selected?.error)return {warnings:[],error:selected.error};
   try{return {warnings:inspectResumeDocx(snapshot.draft,selected?.options||advanceSelected?{...selected?.options,...advanceSelected}:undefined),error:null};}
   catch(e){return {warnings:[],error:e instanceof Error?e.message:"Could not review the selected Word content."};}
 },[snapshot,selected,advanceSelected,advancePending]);
 useEffect(()=>{
   if(embedding&&embedding.snapshot!==snapshot){embeddingGeneration.current++;setEmbedding(null);}
 },[embedding,snapshot]);
 useEffect(()=>{
   if(download&&(download.snapshot!==snapshot||download.embedded!==embedded)){
     URL.revokeObjectURL(download.url);
     if(objectUrl.current===download.url)objectUrl.current=null;
     setDownload(null);
   }
 },[download,snapshot,embedded]);
 useEffect(()=>()=>{embeddingGeneration.current++;if(objectUrl.current)URL.revokeObjectURL(objectUrl.current);objectUrl.current=null;},[]);
 async function chooseEmbedding(checked:boolean){
   const generation=++embeddingGeneration.current;
   if(!checked){setEmbedding(null);return;}
   if(!historical.requirements.length||snapshot.empty)return;
   setEmbedding({snapshot,pending:true});
   try{
     const options=await prepareWordHistoricalEmbedding(snapshot.draft);
     if(embeddingGeneration.current===generation)setEmbedding({snapshot,pending:false,options});
   }catch(error){
     if(embeddingGeneration.current===generation)setEmbedding({snapshot,pending:false,error:error instanceof Error?error.message:"Exact reviewed fonts are unavailable."});
   }
 }
 function prepare(){
   if(disabled||preflight.error||snapshot.empty||advancePending||selected?.pending||selected&&!selected.options)return;
   try{
     const result=encodeResumeDocx(snapshot.draft,selected?.options||advanceSelected?{...selected?.options,...advanceSelected}:undefined);
     if(JSON.stringify(result.warnings)!==JSON.stringify(preflight.warnings))throw Error("Word compatibility changed. Review the current selection again.");
     if(result.bytes.byteLength>1_000_000)throw Error("Word export exceeds the 1 MB transfer limit");
     const bytes=Uint8Array.from(result.bytes);
     if(bytes.length<4||new DataView(bytes.buffer).getUint32(0,true)!==0x04034b50)throw Error("Invalid Word document package");
     if(objectUrl.current)URL.revokeObjectURL(objectUrl.current);
     const url=URL.createObjectURL(new Blob([bytes],{type:snapshot.mime}));objectUrl.current=url;
     setDownload({snapshot,embedded,url});setFailed(null);
     // Generated synchronously from the selected snapshot during the user's click.
     // The retained anchor is only a retry if the browser suppresses downloads.
     const a=document.createElement("a");a.href=url;a.download=snapshot.filename;
     document.body.append(a);a.click();a.remove();
     captureAnalyticsEvent("resume_exported",{format:"word"});
   }catch(error){
     setFailed({snapshot,embedded,error:error instanceof Error?error.message:"Could not prepare Word export."});
   }
 }
 return <>
   {!!historical.requirements.length&&<div>
     <Label className="resume-export-check"><Checkbox checked={embedded} disabled={disabled} onClick={()=>void chooseEmbedding(!embedded)}/><span>Include exact reviewed fonts</span></Label>
     <p>Only the selected historical licensed faces are embedded; the existing 1 MB download limit still applies. Receiving Word apps may substitute or reflow fonts.</p>
     {selected?.pending&&<p role="status">Preparing exact reviewed fonts…</p>}
   </div>}
   {advancePending&&<p role="status">{snapshot.draft.design.nativeAdvanceWitnesses?.basis==="reviewed-adopted-font"?"Verifying reviewed adopted font metrics…":"Verifying reviewed native lexical advances…"}</p>}
   {historical.error&&<p>{historical.error} You can still export without embedding.</p>}
   <Alert><AlertDescription><strong>Word compatibility</strong>
     {preflight.error?<p>{preflight.error}</p>:<>
       <p>One editable .docx with connected paragraphs and lists. The receiving application determines final pagination.</p>
       <ul>{preflight.warnings.map(warning=><li key={warning}>{warning}</li>)}</ul>
     </>}
   </AlertDescription></Alert>
   {failed?.snapshot===snapshot&&failed.embedded===embedded&&<p role="alert">{failed.error}</p>}
   <ExportAction target={actionTarget}>{download?.snapshot===snapshot&&download.embedded===embedded&&!disabled?<Button asChild variant={inDialog?"default":"outline"} className={inDialog?"resume-export-download":undefined}><a href={download.url} type={snapshot.mime} download={snapshot.filename}>{inDialog&&<FileDown size={16} aria-hidden="true"/>}Download Word again</a></Button>:
    <Button variant={inDialog?"default":"outline"} className={inDialog?"resume-export-download":undefined} type="button" disabled={disabled||!!preflight.error||snapshot.empty||advancePending||Boolean(selected?.pending)||Boolean(selected&&!selected.options)} onClick={prepare}>{inDialog&&<FileDown size={16} aria-hidden="true"/>}Download Word DOCX</Button>}</ExportAction>
 </>;
}
