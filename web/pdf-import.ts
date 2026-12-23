import { markVisualUnavailable, mergeVerifiedVisualEvidence, mergeVerifiedLinkSpans, PDF_LIMITS, type PdfEvidence } from "./pdf-import-evidence.ts";
import { mergePdfFontNames, type PdfFontEvidence } from "./pdf-font-review.ts";
export type { PdfEvidence } from "./pdf-import-evidence.ts";
export type { PdfFontEvidence } from "./pdf-font-review.ts";

function extract(worker:Worker,file:File, options:{signal?:AbortSignal}, readFontNames:boolean, timeout:number,id:1|2):Promise<PdfEvidence>{
  if(file.size>PDF_LIMITS.bytes) return Promise.reject(Error("PDF exceeds the 12 MiB local import limit."));
  if(options.signal?.aborted) return Promise.reject(new DOMException("PDF import canceled.","AbortError"));
  return new Promise((resolve,reject)=>{
    let done=false;
    const finish=(error:Error|undefined, result?:PdfEvidence)=>{
      if(done)return; done=true;
      clearTimeout(timer);
      worker.onmessage=worker.onerror=worker.onmessageerror=null;
      options.signal?.removeEventListener("abort",abort);
      if(error)reject(error);else if(result)resolve(result);else reject(Error("PDF returned no evidence."));
    };
    const abort=()=>finish(new DOMException("PDF import canceled.","AbortError"));
    options.signal?.addEventListener("abort",abort,{once:true});
    const deadline=performance.now()+Math.max(0,timeout);
    const timer=setTimeout(()=>finish(Error("PDF exceeded the 20-second local extraction limit.")),timeout);
    worker.onmessage=({data}:{data:({ok:true;value:PdfEvidence}|{ok:false;message:string})&{id:number}})=>{
      if(performance.now()>deadline){finish(Error("PDF exceeded the 20-second local extraction limit."));return;}
      if(data?.id!==id){finish(Error("Unexpected local PDF extraction response."));return;}
      if(data.ok===true)finish(undefined,data.value);else finish(Error(data.message||"PDF returned no evidence."));
    };
    worker.onerror=()=>finish(Error("Could not start the local PDF extractor."));
    worker.onmessageerror=()=>finish(Error("Could not read the local PDF extraction result."));
    void file.arrayBuffer().then(bytes=>{if(!done)worker.postMessage({id,bytes,readFontNames},[bytes]);}).catch(()=>finish(Error("Could not read this local PDF.")));
  });
}


// No rendering metadata can delay or invalidate a successful text-only import.
// Limit this advisory pass to small documents and the remainder of the original
// 20-second deadline, with at most 6 seconds of additional worker time.
export async function extractBrowserPdfEvidence(file:File,options:{signal?:AbortSignal}={}):Promise<PdfFontEvidence>{
  if(file.size>PDF_LIMITS.bytes)throw Error("PDF exceeds the 12 MiB local import limit.");
  options.signal?.throwIfAborted();
  const begin=performance.now();
  // One disposable local extraction worker per selected file. Each request
  // opens an independent PDF.js loading task; only module startup is reused.
  const worker=new Worker(new URL("./pdf-import.worker.ts",import.meta.url),{type:"module"});
  try{
    const base=await extract(worker,file,options,false,Math.max(0,PDF_LIMITS.milliseconds-(performance.now()-begin)),1);
    options.signal?.throwIfAborted();
    const remaining=Math.min(6000,PDF_LIMITS.milliseconds-(performance.now()-begin));
    if(file.size>2*1024*1024||base.pages.length>4||base.evidence.rows.length>120||remaining<250)return markVisualUnavailable(base);
    try{
      const metadata=await extract(worker,file,options,true,remaining,2);
      return mergeVerifiedVisualEvidence(mergePdfFontNames(mergeVerifiedLinkSpans(base,metadata),metadata),metadata);
    }catch{
      options.signal?.throwIfAborted();
      return markVisualUnavailable(base);
    }
  }finally{worker.terminate();}
}
