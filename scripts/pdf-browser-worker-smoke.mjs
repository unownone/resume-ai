import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { build, createServer } from "vite";
import { createServer as createHttpServer } from "node:http";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

function fixture() {
  const stream = "BT /F1 12 Tf 40 760 Td (Local PDF evidence) Tj ET";
  const body = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R /Annots [6 0 R] >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Length "+stream.length+" >>\nstream\n"+stream+"\nendstream",
    "<< /Type /Annot /Subtype /Link /Rect [39 757 180 775] /A << /S /URI /URI (https://example.com/fixture) >> >>",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  for (const [i,value] of body.entries()) { offsets.push(pdf.length); pdf += (i+1)+" 0 obj\n"+value+"\nendobj\n"; }
  const xref = pdf.length;
  pdf += "xref\n0 "+offsets.length+"\n0000000000 65535 f \n"+offsets.slice(1).map(offset=>String(offset).padStart(10,"0")+" 00000 n \n").join("");
  pdf += "trailer\n<< /Root 1 0 R /Size "+offsets.length+" >>\nstartxref\n"+xref+"\n%%EOF\n";
  return pdf;
}


const browser=await chromium.launch({executablePath:process.env.CHROME||"/usr/bin/google-chrome",headless:true,args:["--no-sandbox"]});
async function check(base,entry,mode){
  const page=await browser.newPage();
  try{
    const outgoing=[];
    await page.route("**/*",route=>{
      if(!route.request().url().startsWith(base)) {outgoing.push(route.request().url()); return route.abort();}
      if(route.request().url()===base+"pdf-import-proof") return route.fulfill({contentType:"text/html",body:"<!doctype html><title>Local PDF proof</title>"});
      return route.continue();
    });
    await page.goto(base+"pdf-import-proof");
    const result=await page.evaluate(async ({source,entry})=>{
      const {extractBrowserPdfEvidence}=await import(entry);
      const value=await extractBrowserPdfEvidence(new File([source],"fixture.pdf",{type:"application/pdf"}));
      let malformed=false;
      try {await extractBrowserPdfEvidence(new File(["not PDF"],"wrong.pdf"));}
      catch(e){malformed=/PDF header/.test(String(e));}
      const controller=new AbortController(); controller.abort();
      let canceled=false;
      try {await extractBrowserPdfEvidence(new File([source],"fixture.pdf"),{signal:controller.signal});}
      catch(e){canceled=e.name==="AbortError";}
      return {value,malformed,canceled};
    },{source:fixture(),entry});
    assert.equal(result.value.evidence.rows.length,1);
    assert.equal(result.value.evidence.rows[0].runs[0].text,"Local PDF evidence");
    assert.equal(result.value.evidence.rows[0].runs[0].link?.href,"https://example.com/fixture");
    assert.equal(result.value.pages[0].widthPt,595);
    assert.ok(result.malformed&&result.canceled);
    assert.deepEqual(outgoing,[]);
    console.log(`Native Chromium local PDF.js worker (${mode}): fixture, bounded failures, no outbound requests.`);
  }finally{await page.close();}
}
try{
  const dev=await createServer({configFile:false,server:{host:"127.0.0.1",port:0}});
  try{
    await dev.listen();
    await check(dev.resolvedUrls.local[0],"/web/pdf-import.ts","dev");
  }finally{await dev.close();}
  const dir=await mkdtemp(join(tmpdir(),"resume-ai-pdf-build-"));
  const requested=[];
  try{
    const entry=join(dir,"entry.mjs");
    const output=join(dir,"site");
    await writeFile(entry,`export {extractBrowserPdfEvidence} from ${JSON.stringify(resolve("web/pdf-import.ts"))};\n`);
    await build({
      configFile:false,
      build:{outDir:output,rolldownOptions:{input:entry,preserveEntrySignatures:"exports-only",output:{entryFileNames:"pdf-proof.mjs"}}},
    });
    const server=createHttpServer(async (req,res)=>{
      const path=req.url?.split("?")[0]||"";
      if(!/^\/(?:assets\/)?[\w.-]+\.m?js$/u.test(path)) {res.writeHead(404).end();return;}
      try{
        const bytes=await readFile(join(output,path.slice(1)));
        requested.push(path);
        res.writeHead(200,{"Content-Type":"text/javascript","Content-Security-Policy":"worker-src 'self'; script-src 'self'"}).end(bytes);
      }catch{res.writeHead(404).end();}
    });
    try{
      await new Promise((resolve,reject)=>{
        server.once("error",reject);
        server.listen(0,"127.0.0.1",resolve);
      });
      await check(`http://127.0.0.1:${server.address().port}/`,"/pdf-proof.mjs","bundled");
      assert.ok(requested.some(path=>/^\/assets\/pdf-import\.worker-/u.test(path)),"Load the emitted same-origin extraction worker");
      assert.ok(requested.some(path=>/^\/assets\/pdf\.worker-/u.test(path)),"Load the emitted same-origin PDF.js worker");
    }finally{await new Promise(resolve=>server.close(resolve));}
  }finally{await rm(dir,{force:true,recursive:true});}
}finally{await browser.close();}
