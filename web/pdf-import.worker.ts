import { getDocument, PDFWorker, OPS } from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.mjs?url";
import { appendPdfPage, emptyPdfEvidence, finishPdfEvidence, PDF_LIMITS } from "./pdf-import-evidence.ts";
import { readExactPdfLinkSegments, type PdfTextSegment } from "./pdf-link-segments.ts";

self.addEventListener("message", async ({data:request}:MessageEvent<{bytes:ArrayBuffer;readFontNames:boolean}>)=>{
  const {bytes:data,readFontNames}=request;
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
    disableFontFace:true,useSystemFonts:readFontNames?false:undefined,fontExtraProperties:readFontNames,disableAutoFetch:true,disableStream:true,disableRange:true,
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
          // TextStyle.fontFamily is PDF.js's fallback family, not the PDF's BaseFont.
          // Preserve per-item resource identity for run boundaries; never advertise the fallback as source evidence.
          for(const item of value.items) if("str" in item){
            if(items.length>=PDF_LIMITS.pageItems) throw Error("PDF exceeds the per-page evidence limit.");
            items.push(item);
          }
        }
      }finally{await reader.cancel().catch(()=>{});}
      // Only the optional, small-input metadata pass requests PDF.js's operator
      // list. TextStyle.fontFamily is a fallback and cannot identify a face.
      // Both passes run in disposable workers; the caller bounds the optional
      // pass separately and retains the successful text-only result on failure.
      let segments:PdfTextSegment[]|undefined;
      const annotations=await page.getAnnotations({intent:"display"});
      if(readFontNames){
        const operators=await page.getOperatorList({annotationMode:0});
        const ids=[...new Set(items.filter(item=>item.str.trim()).map(item=>item.fontName))];
        for(const id of ids){
          // Font objects resolve asynchronously even after the operators arrive.
          for(let tries=0;tries<10&&!page.commonObjs.has(id);tries++)
            await new Promise(resolve=>setTimeout(resolve,10));
          if(!page.commonObjs.has(id))continue;
          const face=page.commonObjs.get(id) as {name?:unknown;missingFile?:unknown;isType3Font?:unknown;isInvalidPDFjsFont?:unknown};
          // Name evidence only for an actual embedded, valid font. Do not read,
          // transfer or persist font bytes, PDF.js substitute names or flags.
          if(face&&face.missingFile===false&&!face.isType3Font&&!face.isInvalidPDFjsFont&&
             typeof face.name==="string"&&/^[A-Za-z0-9+_. -]{1,150}$/.test(face.name))
            fonts.set(id,face.name);
        }
        if(viewport.rotation===0&&annotations.some(a=>a.subtype==="Link")){
          segments=readExactPdfLinkSegments(operators,OPS,id=>fonts.has(id)?page.commonObjs.get(id):undefined);
        }
      }
      appendPdfPage(out,{number,width:viewport.width,height:viewport.height,rotation:viewport.rotation,items,annotations,fonts,segments,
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
