import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { createServer } from "vite";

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

const server=await createServer({configFile:false,server:{host:"127.0.0.1",port:0}});
await server.listen();
const base=server.resolvedUrls.local[0];
const browser=await chromium.launch({executablePath:process.env.CHROME||"/usr/bin/google-chrome",headless:true,args:["--no-sandbox"]});
try{
  const page=await browser.newPage();
  const outgoing=[];
  await page.route("**/*",route=>{
    if(!route.request().url().startsWith(base)) {outgoing.push(route.request().url()); return route.abort();}
    if(route.request().url()===base+"pdf-import-proof") return route.fulfill({contentType:"text/html",body:"<!doctype html><title>Local PDF proof</title>"});
    return route.continue();
  });
  await page.goto(base+"pdf-import-proof");
  const result=await page.evaluate(async (source)=>{
    const {extractBrowserPdfEvidence}=await import("/web/pdf-import.ts");
    const value=await extractBrowserPdfEvidence(new File([source],"fixture.pdf",{type:"application/pdf"}));
    let malformed=false;
    try {await extractBrowserPdfEvidence(new File(["not PDF"],"wrong.pdf"));}
    catch(e){malformed=/PDF header/.test(String(e));}
    const controller=new AbortController(); controller.abort();
    let canceled=false;
    try {await extractBrowserPdfEvidence(new File([source],"fixture.pdf"),{signal:controller.signal});}
    catch(e){canceled=e.name==="AbortError";}
    return {value,malformed,canceled};
  },fixture());
  assert.equal(result.value.evidence.rows.length,1);
  assert.equal(result.value.evidence.rows[0].runs[0].text,"Local PDF evidence");
  assert.equal(result.value.evidence.rows[0].runs[0].link?.href,"https://example.com/fixture");
  assert.equal(result.value.pages[0].widthPt,595);
  assert.ok(result.malformed&&result.canceled);
  assert.deepEqual(outgoing,[]);
  console.log("Native Chromium local PDF.js worker: valid fixture, bounded failures, no outbound requests.");
}finally{
  await browser.close();
  await server.close();
}
