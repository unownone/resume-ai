import assert from "node:assert/strict";
import {chromium} from "playwright-core";
import {alignPreviewFrameRaster} from "./align-preview-frame-raster.mjs";
import {rasterBrowserIdentity,rasterChromiumArgs} from "./raster-browser-pin.mjs";
import {readFileSync} from "node:fs";
const identity=await rasterBrowserIdentity(),browser=await chromium.launch({executablePath:identity.path,args:rasterChromiumArgs});
try{
 const page=await browser.newPage({viewport:{width:1500,height:1400},deviceScaleFactor:1,reducedMotion:"reduce",colorScheme:"light"});
 const css=readFileSync(new URL("../web/preview.css",import.meta.url),"utf8");
 const width=210*96/25.4,height=297*96/25.4;
 await page.setContent(`<style>${css}body{margin:0;background:rgb(191,207,198)}.preview-frame{position:absolute;left:50px;top:80px;width:${width}px;height:${height}px;margin:0;box-shadow:none}.resume-sheet{width:${width}px;height:${height}px;padding:36px;background:white}.sheet-block{font:12px/1.2 sans-serif;color:#192b3b}</style><div class="preview-frame"><div class="resume-sheet"><div class="sheet-block"><span style="display:contents">Exact fictional A4 content</span><button style="display:none" class="sheet-copy"><svg><rect width="10" height="10"/></svg></button></div><div class="sheet-block" style="margin-top:80px">Same physical geometry and text</div></div></div>`);
 const frame=page.locator(".preview-frame"),sheet=frame.locator(".resume-sheet");
 const raster=()=>sheet.screenshot({scale:"css",animations:"disabled"});
 const baseline=await raster();
 const compare=async(a,b)=>page.evaluate(async([first,second])=>{
  const decode=async value=>{const bytes=Uint8Array.from(atob(value),c=>c.charCodeAt(0)),img=await createImageBitmap(new Blob([bytes],{type:"image/png"})),c=document.createElement("canvas");c.width=img.width;c.height=img.height;const ctx=c.getContext("2d");ctx.drawImage(img,0,0);return {width:c.width,height:c.height,pixels:ctx.getImageData(0,0,c.width,c.height).data};};
  const x=await decode(first),y=await decode(second);let diff=0,nonWhiteLast=0;
  if(x.width!==y.width||x.height!==y.height)return {dimensions:false,diff:-1,nonWhiteLast:-1};
  for(let i=0;i<x.pixels.length;i+=4){if([0,1,2,3].some(k=>x.pixels[i+k]!==y.pixels[i+k]))diff++;
   if(i>=4*y.width*(y.height-1)&&[0,1,2,3].some(k=>y.pixels[i+k]!==255))nonWhiteLast++;}
  return {dimensions:true,diff,nonWhiteLast};
 },[a.toString("base64"),b.toString("base64")]);
 let reproducedOld=false;
 for(const [x,y] of [[50.2,80.2],[50.6,80.6],[50.4,80.8],[50.8,80.4]]){
  await frame.evaluate((el,[x,y])=>{el.style.left=x+"px";el.style.top=y+"px";},[x,y]);
  // Reproduce historical child-only translation under the unchanged clip.
  await sheet.evaluate(el=>{const b=el.getBoundingClientRect();el.style.setProperty("transform",`translate(${Math.round(b.x)-b.x}px,${Math.round(b.y)-b.y}px)`,"important");});
  const old=await compare(baseline,await raster());if(old.nonWhiteLast>0||old.diff>0)reproducedOld=true;
  await sheet.evaluate(el=>el.style.removeProperty("transform"));
  const prior=await alignPreviewFrameRaster(frame);
  try{const result=await compare(baseline,await raster());assert.deepEqual(result,{dimensions:true,diff:0,nonWhiteLast:0});await prior.verify();}
  finally{await prior.restore();}
  assert.equal(await frame.evaluate(el=>getComputedStyle(el).transform),"none");
 }
 assert(reproducedOld,"Old child-only fractional clip artifact was not reproduced");
 console.log("Fractional A4 origins: old child-only artifact reproduced; corrected whole-frame raster matches integer-origin capture exactly, last paper row white.");
}finally{await browser.close();}
