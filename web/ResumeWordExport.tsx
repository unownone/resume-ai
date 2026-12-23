import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, AlertDescription, Button } from "@unownone/destiny";
import { encodeResumeDocx, inspectResumeDocx } from "../packages/word/export.ts";
import type { selectResumeExport } from "../packages/domain/export-selection.ts";
import { captureAnalyticsEvent } from "./analytics.ts";

type Snapshot=ReturnType<typeof selectResumeExport>;
export function ResumeWordExport({snapshot}:{snapshot:Snapshot}){
 const [download,setDownload]=useState<{snapshot:Snapshot;url:string}|null>(null);
 const [failed,setFailed]=useState<{snapshot:Snapshot;error:string}|null>(null);
 const objectUrl=useRef<string|null>(null);
 const preflight=useMemo(()=>{
   try{return {warnings:inspectResumeDocx(snapshot.draft),error:null};}
   catch(e){return {warnings:[],error:e instanceof Error?e.message:"Could not review the selected Word content."};}
 },[snapshot]);
 useEffect(()=>{
   if(download&&download.snapshot!==snapshot){
     URL.revokeObjectURL(download.url);
     if(objectUrl.current===download.url)objectUrl.current=null;
     setDownload(null);
   }
 },[download,snapshot]);
 useEffect(()=>()=>{if(objectUrl.current)URL.revokeObjectURL(objectUrl.current);objectUrl.current=null;},[]);
 function prepare(){
   if(preflight.error||snapshot.empty)return;
   try{
     const result=encodeResumeDocx(snapshot.draft);
     if(JSON.stringify(result.warnings)!==JSON.stringify(preflight.warnings))throw Error("Word compatibility changed. Review the current selection again.");
     if(result.bytes.byteLength>1_000_000)throw Error("Word export exceeds the 1 MB transfer limit");
     const bytes=Uint8Array.from(result.bytes);
     if(bytes.length<4||new DataView(bytes.buffer).getUint32(0,true)!==0x04034b50)throw Error("Invalid Word document package");
     if(objectUrl.current)URL.revokeObjectURL(objectUrl.current);
     const url=URL.createObjectURL(new Blob([bytes],{type:snapshot.mime}));objectUrl.current=url;
     setDownload({snapshot,url});setFailed(null);
     // Generated synchronously from the selected snapshot during the user's click.
     // The retained anchor is only a retry if the browser suppresses downloads.
     const a=document.createElement("a");a.href=url;a.download=snapshot.filename;
     document.body.append(a);a.click();a.remove();
     captureAnalyticsEvent("resume_exported",{format:"word"});
   }catch(error){
     setFailed({snapshot,error:error instanceof Error?error.message:"Could not prepare Word export."});
   }
 }
 return <>
   <Alert><AlertDescription><strong>Word compatibility</strong>
     {preflight.error?<p>{preflight.error}</p>:<>
       <p>One editable .docx with connected paragraphs and lists. The receiving application determines final pagination.</p>
       <ul>{preflight.warnings.map(warning=><li key={warning}>{warning}</li>)}</ul>
     </>}
   </AlertDescription></Alert>
   {failed?.snapshot===snapshot&&<p role="alert">{failed.error}</p>}
   {download?.snapshot===snapshot?<Button asChild variant="outline"><a href={download.url} type={snapshot.mime} download={snapshot.filename}>Download Word again</a></Button>:
    <Button variant="outline" type="button" disabled={!!preflight.error||snapshot.empty} onClick={prepare}>Download Word DOCX</Button>}
 </>;
}
