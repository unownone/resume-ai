import { getDocument, PDFWorker, OPS } from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { appendPdfPage, emptyPdfEvidence, finishPdfEvidence, PDF_LIMITS } from "./pdf-import-evidence.ts";
import { readPdfVisualPage, type PdfVisualPage } from "./pdf-visual-evidence.ts";
import { verifiedBorderlessLinks } from "./pdf-link-decoration-review.ts";
import { readExactPdfLinkSegments, readExactPdfGlyphSignatures, type PdfTextSegment } from "./pdf-link-segments.ts";

import {readConvertedPdfFontVersion,validatePdfFontResourceEvidence,type PdfFontVersionEvidence,type PdfFontResourceEvidence} from "./pdf-font-version.ts";

type Request={id:1|2;bytes:ArrayBuffer;readFontNames:boolean};
let port:Worker|undefined,worker:PDFWorker|undefined;
let chain=Promise.resolve(),nextId=1;
function dispose(){
  worker?.destroy();port?.terminate();worker=undefined;port=undefined;
}
self.addEventListener("message",({data:request}:MessageEvent<Request>)=>{
  // Requests are ordered and each document transport is disposed before the
  // next independent parse. A user import owns this worker and its PDF worker.
  if(request?.id!==nextId||request.id>2||request.readFontNames!==(request.id===2)){
    self.postMessage({id:request?.id,ok:false,message:"Unexpected local PDF extraction request."});return;
  }
  nextId++;
  chain=chain.then(()=>read(request)).catch(()=>{
    dispose();self.postMessage({id:request.id,ok:false,message:"Could not start the local PDF extractor."});
  });
});
async function read(request:Request){
  const post=(payload:Record<string,unknown>)=>self.postMessage({id:request.id,...payload});
  const {bytes:data,readFontNames}=request;
  if(!(data instanceof ArrayBuffer)||data.byteLength>PDF_LIMITS.bytes) {
    post({ok:false,message:"PDF exceeds the 12 MiB local import limit."}); return;
  }
  const preface=new Uint8Array(data,0,Math.min(data.byteLength,8));
  if(!new TextDecoder().decode(preface).startsWith("%PDF-")) {
    post({ok:false,message:"The selected file does not have a valid PDF header."}); return;
  }
  // Explicit same-origin real worker rather than PDF.js's automatic fake-worker fallback.
  if(!worker){
  port=new Worker(pdfWorkerUrl,{type:"module"});
  // PDF.js 6.5.438 accepts a transferred external Worker at runtime, but its
  // generated declaration narrows the nullable constructor port to null.
  const ExternalPdfWorker=PDFWorker as unknown as new (options:{port:Worker})=>PDFWorker;
  worker=new ExternalPdfWorker({port});
  }
  const options={
    data:new Uint8Array(data),worker,stopAtErrors:true,useWasm:false,useWorkerFetch:false,
    disableFontFace:true,useSystemFonts:false,fontExtraProperties:readFontNames,disableAutoFetch:true,disableStream:true,disableRange:true,isEvalSupported:false,
    isOffscreenCanvasSupported:false,isImageDecoderSupported:false,enableXfa:false,
    // Metadata only: permit small image paint records, never transfer pixels.
    maxImageSize:readFontNames?65536:1,canvasMaxAreaInBytes:1024*1024,
  };
  const task=getDocument(options);
  try {
    const document=await task.promise;
    if(document.numPages<1||document.numPages>PDF_LIMITS.pages) {
      post({ok:false,message:"PDF exceeds the 12-page local import limit."}); return;
    }
    const out=emptyPdfEvidence();
    for(let number=1;number<=document.numPages;number++){
      const page=await document.getPage(number);
      const viewport=page.getViewport({scale:1});
      const reader=page.streamTextContent().getReader();
      const items:Parameters<typeof appendPdfPage>[1]["items"]=[];
      const fonts=new Map<string,string>(),versions=new Map<string,PdfFontVersionEvidence>(),fontResources=new Map<string,PdfFontResourceEvidence>();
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
      let segments:PdfTextSegment[]|undefined,visualPage:PdfVisualPage|undefined;
      let hasType3Text=false;
      const annotations=await page.getAnnotations({intent:"display"});
      if(readFontNames){
        visualPage={page:number,elements:[],complete:false};
        try{
        const operators=await page.getOperatorList({annotationMode:0});
        visualPage=readPdfVisualPage(number,operators,OPS,(x,y)=>viewport.convertToViewportPoint(x,y),viewport.width,viewport.height);
        const ids=[...new Set(items.filter(item=>item.str.trim()).map(item=>item.fontName))];
        for(const id of ids){
          // Font objects resolve asynchronously even after the operators arrive.
          for(let tries=0;tries<10&&!page.commonObjs.has(id);tries++)
            await new Promise(resolve=>setTimeout(resolve,10));
          if(!page.commonObjs.has(id))continue;
          const face=page.commonObjs.get(id) as {name?:unknown;missingFile?:unknown;isType3Font?:unknown;isInvalidPDFjsFont?:unknown;data?:unknown};
          if(face?.isType3Font===true)hasType3Text=true;
          // Metadata only for an actual embedded, valid font. Inspect only
          // bounded converted SFNT version scalars in this local worker;
          // never transfer/persist font bytes or report substitute names.
          if(face&&face.missingFile===false&&!face.isType3Font&&!face.isInvalidPDFjsFont&&
             typeof face.name==="string"&&/^[A-Za-z0-9+_. -]{1,150}$/.test(face.name))
            {fonts.set(id,face.name);const version=readConvertedPdfFontVersion(face.data);if(version)versions.set(id,version);}
        }
        if(viewport.rotation===0){
          segments=readExactPdfLinkSegments(operators,OPS,id=>fonts.has(id)?page.commonObjs.get(id):undefined);
          for(const [resourceId,glyphWidths] of readExactPdfGlyphSignatures(segments)){
            const faceName=fonts.get(resourceId)?.replace(/^[A-Z]{6}\+/u,"").trim();
            if(!faceName)continue;
            const version=versions.get(resourceId),resource={page:number,resourceId,faceName,...(version?{version}:{}),glyphWidths};
            if(validatePdfFontResourceEvidence(resource))fontResources.set(resourceId,resource);
          }
          const borderless=verifiedBorderlessLinks(annotations,segments,(x,y)=>viewport.convertToViewportPoint(x,y),viewport.rotation);
          if(borderless)visualPage.verifiedBorderlessLinks=borderless;
        }
        }catch{/* Keep text-only evidence; operator inspection is advisory. */}
      }
      appendPdfPage(out,{number,width:viewport.width,height:viewport.height,rotation:viewport.rotation,items,annotations,fonts,segments,visualPage,fontResources,
        convert:(x,y)=>viewport.convertToViewportPoint(x,y)});
      if(hasType3Text)out.warnings.push({page:number,code:"type3_text_substituted"});
      page.cleanup();
    }
    post({ok:true,value:finishPdfEvidence(out)});
  }catch(error){
    const e=error as {name?:string;message?:string};
    const message=e.name==="PasswordException" ? "PDF is encrypted. Open or decrypt an authorized copy locally first." :
      e.message?.startsWith("PDF exceeds") || e.message?.startsWith("No extractable text") ? e.message :
      "The PDF could not be parsed locally. It may be malformed or use an unsupported format.";
    post({ok:false,message});
  }finally{
    await task.destroy().catch(()=>dispose());
    // An explicitly supplied external PDFWorker remains alive after task
    // destruction. The next request is a fresh loading task, not reuse of a
    // PDFDocumentProxy, text stream, annotations or font metadata.
    if(readFontNames)dispose();
  }
}
