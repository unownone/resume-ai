// Independent native source line versus the actual product's pinned static
// browser font and resume-sheet CSS. No server, private document or writes.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { resolve, dirname } from "node:path";
import { chromium } from "playwright-core";
const manifestPath=resolve(process.argv[2]??"");
const manifest=JSON.parse(readFileSync(manifestPath,"utf8"));
const pinned=JSON.parse(readFileSync(new URL("../test/fixtures/fictional-resume-input-manifest.json",import.meta.url),"utf8"));
const hash=b=>createHash("sha256").update(b).digest("hex");
const original=pinned.cases.find(c=>c.id==="fictional-platform-5y-pdf"),input=manifest.cases.find(c=>c.id===original.id);
assert.deepEqual(input.source_input,original.source_input);
const source=resolve(dirname(manifestPath),input.source_input.path);
assert.equal(hash(readFileSync(source)),original.source_input.sha256);
const xml=execFileSync("pdftotext",["-bbox-layout",source,"-"],{encoding:"utf8"});
const lines=[...xml.matchAll(/<line xMin="([^"]+)" yMin="[^"]+" xMax="([^"]+)" yMax="[^"]+">([\s\S]*?)<\/line>/g)].map(m=>({left:Number(m[1]),right:Number(m[2]),text:[...m[3].matchAll(/<word[^>]*>([^<]*)<\/word>/g)].map(x=>x[1]).join(" ")}));
const index=lines.findIndex(l=>l.text.startsWith("Backend-focused engineer"));
assert(index>=0);const line=lines[index],next=lines[index+1];
assert(line.text.endsWith("migration")&&next.text.startsWith("tooling"));
const font=readFileSync(new URL("../node_modules/@fontsource/inter/files/inter-latin-400-normal.woff",import.meta.url));
assert.equal(hash(font),"e20fa0b4fd2dd26e4d14b3ac3cc922509c3a63fa5e910e90c614544aa042dd45");
const css=readFileSync(new URL("../web/preview.css",import.meta.url),"utf8");
const widthPt=612-line.left*2; // independent source's measured symmetric inset
const browser=await chromium.launch({executablePath:process.env.CHROME||"/usr/bin/chromium",args:["--no-sandbox"]});
try{
 const page=await browser.newPage({viewport:{width:1200,height:900},deviceScaleFactor:1});
 await page.setContent(`<style>${css}
 @font-face{font-family:"Inter Resume";font-weight:400;font-style:normal;font-display:block;src:url(data:font/woff;base64,${font.toString("base64")}) format("woff")}
 </style><div class="resume-sheet" id="probe" style="font-family:'Inter Resume';font-size:13.28px;font-weight:400;padding:0;width:${widthPt*4/3}px"><div class="sheet-block" id="row"></div></div>`);
 const data=await page.evaluate(async ({first,full})=>{
  const probe=document.querySelector("#probe"),row=document.querySelector("#row");
  await document.fonts.load('400 13.28px "Inter Resume"',first);await document.fonts.ready;
  if(!document.fonts.check('400 13.28px "Inter Resume"',first))throw Error("Pinned font unavailable");
  const inherited=getComputedStyle(probe).textRendering;
  function measure(mode){
   if(mode)probe.style.textRendering=mode;else probe.style.removeProperty("text-rendering");
   const rendering=getComputedStyle(row).textRendering;
   const context=document.createElement("canvas").getContext("2d");
   const s=getComputedStyle(row);
   context.font=`${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
   if("textRendering" in context)context.textRendering=rendering.toLowerCase()==="geometricprecision"?"geometricPrecision":rendering;
   row.style.whiteSpace="nowrap";row.textContent=first;
   const range=document.createRange();range.selectNodeContents(row);
   const width=range.getBoundingClientRect().width;
   row.textContent="A A";range.setStart(row.firstChild,1);range.setEnd(row.firstChild,2);
   const space=range.getBoundingClientRect().width;
   row.style.whiteSpace="pre-wrap";row.textContent=full;
   const node=row.firstChild;let top=undefined,firstLine="";
   for(let i=0;i<full.length;i++){
    range.setStart(node,i);range.setEnd(node,i+1);const box=range.getBoundingClientRect();
    if(top===undefined)top=box.top;
    if(Math.abs(box.top-top)>.125)break;
    firstLine+=full[i];
   }
   return {rendering,rangePt:width*.75,canvasPt:context.measureText(first).width*.75,rangeSpacePt:space*.75,canvasSpacePt:context.measureText(" ").width*.75,firstLine:firstLine.trimEnd()};
  }
  return {inherited,auto:measure("auto"),precision:measure("geometricPrecision"),product:measure(null)};
 },{first:line.text,full:line.text+" "+next.text});
 const sourceWidth=line.right-line.left;
 const report={sourceWidthPt:sourceWidth,availablePt:widthPt,sourceFirstLine:line.text,sourceNaturalSpacePt:9.96*576/2048,...data};
 console.log(JSON.stringify(report,null,2));
 assert.equal(data.inherited.toLowerCase(),"geometricprecision");
 assert.equal(data.product.rendering,data.precision.rendering);
 assert.equal(data.product.firstLine,line.text,"same source line must wrap at the actual boundary");
 assert(Math.abs(data.product.rangePt-sourceWidth)<.75,"native source line width tolerance .75pt");
 assert(Math.abs(data.product.rangeSpacePt-report.sourceNaturalSpacePt)<.10,"source/local natural space tolerance .10pt");
 // Require an improvement if auto actually changes wrapping; otherwise this
 // case cannot claim geometricPrecision fixed a source discrepancy.
 if(data.auto.firstLine!==line.text)assert(Math.abs(data.product.rangePt-sourceWidth)<Math.abs(data.auto.rangePt-sourceWidth));
}finally{await browser.close();}
