import { getDocument, PDFWorker } from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.mjs?url";
import { appendPdfPage, emptyPdfEvidence, finishPdfEvidence, PDF_LIMITS } from "./pdf-import-evidence.ts";

self.addEventListener("message", async ({data}:MessageEvent<ArrayBuffer>)=>{
  if(!(data instanceof ArrayBuffer)||data.byteLength>PDF_LIMITS.bytes) {
    self.postMessage({ok:false,message:"PDF exceeds the 12 MiB local import limit."}); return;
  }
  const preface=new Uint8Array(data,0,Math.min(data.byteLength,8));
  if(!new TextDecoder().decode(preface).startsWith("%PDF-")) {
    self.postMessage({ok:false,message:"The selected file does not have a valid PDF header."}); return;
  }
  // Explicit same-origin real worker rather than PDF.js's automatic fake-worker fallback.
  const port=new Worker(pdfWorkerUrl,{type:"module"});
  // PDF.js 6.5.438 accepts a transferred external Worker at runtime, but its
  // generated declaration narrows the nullable constructor port to null.
  const ExternalPdfWorker=PDFWorker as unknown as new (options:{port:Worker})=>PDFWorker;
  const worker=new ExternalPdfWorker({port});
  const task=getDocument({
    data:new Uint8Array(data),worker,stopAtErrors:true,useWasm:false,useWorkerFetch:false,
    disableFontFace:true,disableAutoFetch:true,disableStream:true,disableRange:true,
    isOffscreenCanvasSupported:false,isImageDecoderSupported:false,enableXfa:false,
    maxImageSize:1,
  });
  try {
    const document=await task.promise;
    if(document.numPages<1||document.numPages>PDF_LIMITS.pages) {
      self.postMessage({ok:false,message:"PDF exceeds the 12-page local import limit."}); return;
    }
    const out=emptyPdfEvidence();
    for(let number=1;number<=document.numPages;number++){
      const page=await document.getPage(number);
      const viewport=page.getViewport({scale:1});
      const reader=page.streamTextContent().getReader();
      const items:Parameters<typeof appendPdfPage>[1]["items"]=[];
      const fonts=new Map<string,string>();
      try{
        for(;;){
          const {done,value}=await reader.read();
          if(done)break;
          for(const [name,style] of Object.entries(value.styles)) {
            if(style&&typeof style==="object"&&"fontFamily" in style&&typeof style.fontFamily==="string"&&style.fontFamily) {
              fonts.set(name,style.fontFamily);
            }
          }
          for(const item of value.items) if("str" in item){
            if(items.length>=PDF_LIMITS.pageItems) throw Error("PDF exceeds the per-page evidence limit.");
            items.push(item);
          }
        }
      }finally{await reader.cancel().catch(()=>{});}
      const annotations=await page.getAnnotations({intent:"display"});
      appendPdfPage(out,{number,width:viewport.width,height:viewport.height,rotation:viewport.rotation,items,annotations,fonts,
        convert:(x,y)=>viewport.convertToViewportPoint(x,y)});
      page.cleanup();
    }
    self.postMessage({ok:true,value:finishPdfEvidence(out)});
  }catch(error){
    const e=error as {name?:string;message?:string};
    const message=e.name==="PasswordException" ? "PDF is encrypted. Open or decrypt an authorized copy locally first." :
      e.message?.startsWith("PDF exceeds") || e.message?.startsWith("No extractable text") ? e.message :
      "The PDF could not be parsed locally. It may be malformed or use an unsupported format.";
    self.postMessage({ok:false,message});
  }finally{
    await task.destroy().catch(()=>{});
    worker.destroy(); port.terminate();
  }
},{once:true});
