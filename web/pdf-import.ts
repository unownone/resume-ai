import { PDF_LIMITS, type PdfEvidence } from "./pdf-import-evidence.ts";
export type { PdfEvidence } from "./pdf-import-evidence.ts";

export function extractBrowserPdfEvidence(file:File, options:{signal?:AbortSignal}={}):Promise<PdfEvidence>{
  if(file.size>PDF_LIMITS.bytes) return Promise.reject(Error("PDF exceeds the 12 MiB local import limit."));
  if(options.signal?.aborted) return Promise.reject(new DOMException("PDF import canceled.","AbortError"));
  return new Promise((resolve,reject)=>{
    const worker=new Worker(new URL("./pdf-import.worker.ts",import.meta.url),{type:"module"});
    let done=false;
    const finish=(error:Error|undefined, result?:PdfEvidence)=>{
      if(done)return; done=true;
      clearTimeout(timer); worker.terminate();
      options.signal?.removeEventListener("abort",abort);
      if(error)reject(error);else if(result)resolve(result);else reject(Error("PDF returned no evidence."));
    };
    const abort=()=>finish(new DOMException("PDF import canceled.","AbortError"));
    options.signal?.addEventListener("abort",abort,{once:true});
    const timer=setTimeout(()=>finish(Error("PDF exceeded the 20-second local extraction limit.")),PDF_LIMITS.milliseconds);
    worker.onmessage=({data}:{data:{ok:true;value:PdfEvidence}|{ok:false;message:string}})=>{
      if(data?.ok===true)finish(undefined,data.value);else finish(Error(data?.message||"PDF returned no evidence."));
    };
    worker.onerror=()=>finish(Error("Could not start the local PDF extractor."));
    worker.onmessageerror=()=>finish(Error("Could not read the local PDF extraction result."));
    void file.arrayBuffer().then(bytes=>{if(!done)worker.postMessage(bytes,[bytes]);}).catch(()=>finish(Error("Could not read this local PDF.")));
  });
}
