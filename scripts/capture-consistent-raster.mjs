// Trusted fictional PDF artifacts only. Same Chromium/PDF.js software,
// same physical 96dpi page raster, no HTTP server or external network.
import assert from "node:assert/strict";
import {chromium} from "playwright-core";
import {readFileSync,writeFileSync,mkdirSync,existsSync,realpathSync,statSync} from "node:fs";
import {resolve,relative,join,isAbsolute,sep} from "node:path";
import {fileURLToPath} from "node:url";
import {createHash} from "node:crypto";
import {rasterBrowserIdentity,rasterChromiumArgs,sha256File} from "./raster-browser-pin.mjs";

const safe=(root,path)=>{
 assert(typeof path==="string"&&!isAbsolute(path)&&path.split(/[\\/]/).every(p=>p&&p!=="."&&p!==".."),"Unsafe evidence path");
 const full=realpathSync(resolve(root,path)),rel=relative(root,full);
 assert(rel&&!rel.startsWith(".."+sep)&&rel!==".."&&!isAbsolute(rel)&&statSync(full).isFile(),"Evidence path escaped case");
 return full;
};
const hash=bytes=>createHash("sha256").update(bytes).digest("hex");
const hex=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const DIR=realpathSync(process.argv[2]),request=JSON.parse(readFileSync(safe(DIR,"consistent-raster-request.json"),"utf8"));
assert.equal(request.policy,"chromium-pdfjs-96dpi-srgb-v1");
assert.equal(request.dpi,96);assert.equal(request.rgb_tolerance,0);
assert(Object.hasOwn(request.documents,"reference")&&Object.keys(request.documents).every(k=>["docx","latex-zip","pdf","reference"].includes(k)),"Invalid or missing exact PDF reference");
assert(hex(request.browser.executable_sha256)&&typeof request.browser.version==="string");
const downloads=Object.fromEntries(Object.entries(request.documents).map(([kind,desc])=>{
 assert(hex(desc.sha256));const bytes=readFileSync(safe(DIR,desc.path));assert(bytes.length<=64*1024*1024&&bytes.subarray(0,5).toString()==="%PDF-");assert.equal(hash(bytes),desc.sha256,"Exact PDF bytes changed: "+kind);return [kind,bytes];
}));
const root=fileURLToPath(new URL("..",import.meta.url)),pkg=realpathSync(resolve(root,"node_modules/pdfjs-dist")),lock=JSON.parse(readFileSync(resolve(root,"package-lock.json"),"utf8"));
const version=JSON.parse(readFileSync(resolve(pkg,"package.json"),"utf8")).version;
assert.equal(version,lock.packages["node_modules/pdfjs-dist"].version,"PDF.js install differs from locked version");
const modulePath="build/pdf.min.mjs",workerPath="build/pdf.worker.min.mjs";
const assets=new Map(),asset=(path)=>{
 if(!assets.has(path)){const bytes=readFileSync(safe(pkg,path));assert(bytes.length<=20*1024*1024);assets.set(path,{bytes,sha256:hash(bytes)});}
 return assets.get(path);
};
asset(modulePath);asset(workerPath);
const identity=await rasterBrowserIdentity();assert.equal(identity.sha256,request.browser.executable_sha256,"Chromium executable changed since editor capture");
const destination=resolve(DIR,"consistent-raster");assert(!existsSync(destination),"Use a fresh consistent raster capture directory");mkdirSync(destination);
const browser=await chromium.launch({executablePath:identity.path,args:rasterChromiumArgs});
const ORIGIN="https://pdf-raster.invalid";
const rejected=[];
try{
 assert.equal(browser.version(),request.browser.version,"Chromium version changed since editor capture");
 const ctx=await browser.newContext({deviceScaleFactor:1,viewport:{width:800,height:600},colorScheme:"light",serviceWorkers:"block",reducedMotion:"reduce"});
 await ctx.route("**/*",async route=>{
  const url=new URL(route.request().url());
  if(url.origin!==ORIGIN||url.search||url.hash||route.request().method()!=="GET"){rejected.push(url.origin+url.pathname);return route.abort();}
  if(url.pathname==="/"){
   return route.fulfill({status:200,contentType:"text/html",body:"<!doctype html><meta charset=utf-8><body style='margin:0;background:#fff'></body>"});
  }
  const relativePath=url.pathname.slice(1);
  if(relativePath!==modulePath&&relativePath!==workerPath&&!/^(?:cmaps|standard_fonts|iccs|wasm)\/[A-Za-z0-9_.-]+$/.test(relativePath)){rejected.push(url.pathname);return route.abort();}
  try{
   const {bytes}=asset(relativePath);
   await route.fulfill({status:200,contentType:relativePath.endsWith(".mjs")?"text/javascript":relativePath.endsWith(".wasm")?"application/wasm":"application/octet-stream",body:bytes});
  }catch(error){rejected.push(url.pathname);await route.abort();}
 });
 const page=await ctx.newPage(),browserErrors=[];
 page.on("pageerror",error=>browserErrors.push(String(error)));
 page.on("console",msg=>{if(msg.type()==="error"||/fake worker|image exceeded|unable to load|failed to load/i.test(msg.text()))browserErrors.push(msg.text());});
 let workerSeen=false;page.on("worker",worker=>{if(worker.url()===ORIGIN+"/"+workerPath)workerSeen=true;});
 await page.goto(ORIGIN+"/");
 await page.evaluate(async ({modulePath,workerPath,version})=>{
  const lib=await import("/"+modulePath);
  if(lib.version!==version)throw Error("PDF.js runtime version differs from lock");
  lib.GlobalWorkerOptions.workerSrc="/"+workerPath;
  globalThis.rasterPdfJs=lib;
 },{modulePath,workerPath,version});
 const documents={};
 for(const [kind,bytes] of Object.entries(downloads)){
  const meta=await page.evaluate(async data=>{
   const lib=globalThis.rasterPdfJs;
   const raw=Uint8Array.from(atob(data),c=>c.charCodeAt(0));
   const task=lib.getDocument({data:raw,useSystemFonts:false,isEvalSupported:false,enableXfa:false,useWasm:false,stopAtErrors:true,
    cMapUrl:location.origin+"/cmaps/",cMapPacked:true,standardFontDataUrl:location.origin+"/standard_fonts/",iccUrl:location.origin+"/iccs/",wasmUrl:location.origin+"/wasm/",maxImageSize:30_000_000});
   const doc=await task.promise;
   if(!Number.isInteger(doc.numPages)||doc.numPages<1||doc.numPages>12)throw Error("Unsupported fixture PDF page count");
   globalThis.rasterTask=task;globalThis.rasterDoc=doc;return {pageCount:doc.numPages};
  },bytes.toString("base64"));
  const pages=[];
  try{
   for(let n=1;n<=meta.pageCount;n++){
    const result=await page.evaluate(async number=>{
     const doc=globalThis.rasterDoc,p=await doc.getPage(number),physical=p.getViewport({scale:1}),viewport=p.getViewport({scale:96/72});
     const width=Math.ceil(viewport.width-1e-8),height=Math.ceil(viewport.height-1e-8);
     if(![physical.width,physical.height].every(v=>Number.isFinite(v)&&v>0)||!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||width>2500||height>3500||width*height>8_000_000)throw Error("Invalid PDF physical raster size");
     const canvas=document.createElement("canvas");canvas.width=width;canvas.height=height;
     const context=canvas.getContext("2d",{alpha:false,colorSpace:"srgb"});if(context.getContextAttributes().colorSpace!=="srgb"||context.getContextAttributes().alpha!==false)throw Error("Unsupported opaque sRGB canvas");
     context.fillStyle="#ffffff";context.fillRect(0,0,width,height);
     await p.render({canvas,canvasContext:context,viewport,intent:"display",annotationMode:1,background:"rgb(255,255,255)"}).promise;
     const png=canvas.toDataURL("image/png");p.cleanup();return {width,height,size_pt:[physical.width,physical.height],png};
    },n);
    const {png,...details}=result;
    assert(png.startsWith("data:image/png;base64,"));
    const encoded=Buffer.from(png.slice(22),"base64");
    assert.equal(encoded.readUInt32BE(16),details.width);assert.equal(encoded.readUInt32BE(20),details.height);
    const path="consistent-raster/"+kind+"-"+n+".png";writeFileSync(join(DIR,path),encoded,{flag:"wx"});
    pages.push({page:n,...details,raster:{path,sha256:hash(encoded)}});
   }
  }finally{await page.evaluate(async()=>{await globalThis.rasterTask.destroy();delete globalThis.rasterDoc;delete globalThis.rasterTask;});}
  documents[kind]={pdf:request.documents[kind],pages};
 }
 assert(workerSeen,"Pinned PDF.js worker was not actually launched");
 assert.deepEqual(browserErrors,[],"Browser rendering errors or fake worker; capture rejected");
 assert.deepEqual(rejected,[],"Unexpected network/resource requests were blocked; capture rejected");
 await ctx.close();
 const actualHash=await sha256File(identity.path);assert.equal(actualHash,identity.sha256,"Chromium executable changed during raster capture");
 // Recheck exact input bytes and PDF.js assets after actual rendering.
 for(const [kind,desc] of Object.entries(request.documents))assert.equal(await sha256File(safe(DIR,desc.path)),desc.sha256,"Exact PDF bytes changed during capture: "+kind);
 for(const [name,item] of assets)assert.equal(await sha256File(safe(pkg,name)),item.sha256,"PDF.js resource changed during capture");
 const output={policy:request.policy,dpi:96,rgb_tolerance:0,browser:{version:browser.version(),executable_sha256:actualHash},
  pdfjs:{version,module_sha256:assets.get(modulePath).sha256,worker_sha256:assets.get(workerPath).sha256,
    assets:[...assets].map(([name,i])=>({name,sha256:i.sha256})).sort((a,b)=>a.name.localeCompare(b.name))},
  documents};
 writeFileSync(join(destination,"evidence.json"),JSON.stringify(output,null,2)+"\n",{flag:"wx"});
 console.log("Captured all four exact PDFs in Chromium/PDF.js at 96dpi sRGB");
}finally{await browser.close();}
