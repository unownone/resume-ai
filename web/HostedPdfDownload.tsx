import { Button } from "@unownone/destiny";
import { useEffect, useState } from "react";
import type { WorkspaceCall } from "./workspace-actions.ts";
import { hostedPdfBlob } from "./hosted-pdf.ts";
export function HostedPdfDownload({draft,call}:{draft:{id:string;revision:number};call:WorkspaceCall}) {
  const [url,setUrl]=useState<string | undefined>(undefined);
  const [failed,setFailed]=useState(false);
  useEffect(()=>{
    let live=true; let local:string|undefined;
    void call("private_pdf_get",{id:draft.id,revision:draft.revision}).then(file=>{
      if(!live)return;
      if(file){local=URL.createObjectURL(hostedPdfBlob(file.pdfBase64));setUrl(local);}
      else setFailed(true);
    }).catch(()=>{if(live)setFailed(true);});
    return ()=>{live=false;if(local)URL.revokeObjectURL(local);};
  },[draft.id,draft.revision]);
  if(url)return <Button asChild><a href={url} download="resume.pdf">Download saved PDF</a></Button>;
  if(failed && new URLSearchParams(location.search).has("hosted"))return <p role="status">Private hosted PDF unavailable for this revision.</p>;
  return null;
}
