import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import {firstDisplayGeometrySha256,firstDisplayNodeSha256} from "../packages/domain/flow-layout.ts";
const origin = new URL(process.env.BASE_URL || "http://127.0.0.1:5253");
assert(["127.0.0.1","localhost","[::1]"].includes(origin.hostname));
const browser=await chromium.launch({executablePath:process.env.CHROME||"/usr/bin/chromium",args:["--no-sandbox"]});
try{
 const page=await browser.newPage({viewport:{width:1440,height:1000}});
 await page.route("**/*",route=>{const url=new URL(route.request().url());return url.origin===origin.origin||["data:","blob:"].includes(url.protocol)?route.continue():route.abort();});
 await page.goto(origin.href);
 await page.evaluate(async()=>{const {previewRemoteFont}=await import("/web/remote-resume-fonts.ts");await previewRemoteFont("Raleway");await document.fonts.ready;});
 const first={id:"first",type:"paragraph",text:"Fictional Name",typography:{font:"Raleway",size:24.7871,weight:700,lineHeight:1,italic:false}};
 const next={id:"next",type:"paragraph",text:"Technology Lead",typography:{font:"Raleway",size:14.346,weight:400,lineHeight:1,spaceBefore:0,italic:false}};
 const children=[first,next,{id:"left",type:"paragraph",text:"Skills"},{id:"right",type:"paragraph",text:"Experience"}];
 const segment={mode:"columns",lead:["first","next"],left:["left"],right:["right"],leftFraction:.3,gutterPt:24,readingOrder:"left-first",newPage:false,topInsetMm:16};
 const design={font:"Inter",size:10,gap:7,margin:16,paper:"A4",align:"left",color:"#112233",flowPlan:[segment]};
 const measure=async(draft)=>page.evaluate(async data=>{const {captureRegionParagraphMetrics}=await import("/web/Preview.tsx");return captureRegionParagraphMetrics(data);},draft);
 const normal=await measure({children,design});
 const a=normal.find(m=>m.id==="first"),b=normal.find(m=>m.id==="next");assert(a?.inkFace&&b?.inkFace,JSON.stringify({normal,fonts:await page.evaluate(()=>[...document.fonts].filter(f=>/Raleway/.test(f.family)).map(f=>({family:f.family,status:f.status,weight:f.weight,style:f.style})))}));
 // Synthetic, explicit independent target relation; no output baseline is
 // used as the external reference in the corpus. This is a runtime guard
 // test of known, safe first-line reduction under the actual font.
 const delta=1.5,box={firstId:"first",nextId:"next",firstSha256:firstDisplayNodeSha256(first),nextSha256:firstDisplayNodeSha256(next),geometrySha256:firstDisplayGeometrySha256(design,segment),normalHeightPt:a.height,heightPt:a.height-2*delta,baseTopInsetMm:16,compensatedTopInsetMm:16+delta*25.4/72,sourceFirstBaselinePt:a.baseline,sourceNextBaselinePt:b.baseline-delta};
 const withBox={...design,flowPlan:[{...segment,firstDisplayBox:box}]};
 const compact=await measure({children,design:withBox});
 const c=compact.find(m=>m.id==="first"),d=compact.find(m=>m.id==="next");
 const near=(actual,expected,tolerance=.15)=>assert(Math.abs(actual-expected)<tolerance,actual+" vs "+expected);
 near(c.height,box.heightPt);near(c.baseline,a.baseline,.25);near(d.baseline,box.sourceNextBaselinePt,.25);
 assert(d.baseline-d.inkAscentPt>=c.baseline+c.inkDescentPt+.25);
 const stale=await measure({children:[{...first,text:"Changed name"},...children.slice(1)],design:withBox});
 near(stale.find(m=>m.id==="first").height,a.height);
 const forged=await measure({children,design:{...design,flowPlan:[{...segment,firstDisplayBox:{...box,sourceNextBaselinePt:box.sourceNextBaselinePt+1}}]}});
 near(forged.find(m=>m.id==="first").height,a.height);
 console.log("First display browser native face, compact baseline, stale/forged fallback: passed");
}finally{await browser.close();}
