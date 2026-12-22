import assert from "node:assert/strict";
import {chromium} from "playwright-core";
import {execFileSync} from "node:child_process";
import {mkdtempSync,mkdirSync,writeFileSync,rmSync,readFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {design,children,notes,fullText} from "../test/fixtures/fidelity-resume.mjs";

const origin=new URL(process.env.BASE_URL);
assert.equal(origin.hostname,"127.0.0.1");
const work=mkdtempSync(join(tmpdir(),"resume-anchored-fixture-"));
const output=process.env.SCENE_REPORT_DIR&&resolve(process.env.SCENE_REPORT_DIR);
if(output)mkdirSync(output,{recursive:true});
const py=(args)=>execFileSync("python3",args,{encoding:"utf8",maxBuffer:8*1024*1024,env:{...process.env,REFERENCE_MARGIN_MM:"6"}});
const bytes=(encoded)=>Buffer.from(encoded,"base64");
const browser=await chromium.launch({executablePath:process.env.CHROME||"/usr/bin/chromium",args:["--no-sandbox"]});
try{
 writeFileSync(join(work,"fixture.json"),JSON.stringify({design,children}));
 py(["scripts/fidelity-reference.py",work]);
 const p=await browser.newPage({viewport:{width:1400,height:1200}});
 const network=[];
 await p.route("**/*",route=>{
   const r=route.request(),url=new URL(r.url());
   if(url.origin!==origin.origin||r.method()!=="GET"||url.pathname.startsWith("/api/")){network.push([r.method(),url.pathname]);return route.abort();}
   if(url.pathname==="/__positioned-proof.html")return route.fulfill({status:200,contentType:"text/html",body:"<!doctype html><meta charset=utf-8><title>Fictional positioned proof</title>"});
   return route.continue();
 });
 await p.goto(new URL("/__positioned-proof.html",origin).href);
 const source=await p.evaluate(async raw=>{
   const {extractBrowserPdfEvidence}=await import("/web/pdf-import.ts");
   return extractBrowserPdfEvidence(new File([Uint8Array.from(raw)],"fictional.pdf",{type:"application/pdf"}));
 },[...readFileSync(join(work,"reference.pdf"))]);
 assert.equal(source.pages.length,2);
 const allText=source.evidence.rows.map(row=>row.runs.map(run=>run.text).join("").trim());
 const declaredStyle=(text)=>{
   if(text==="Alex Fidelity")return "name";
   if(text==="Portfolio")return "link";
   if(text==="Experience"||text==="Education")return "section";
   if(text==="Platform Engineer"||text==="Backend Engineer")return "role";
   if(text==="2021–2024"||text==="2018–2021")return "date";
   if(notes.includes(text)||text==="Bramble Systems"||text==="B.Tech Computer Science, Example College"||
      text==="Built reliable reporting tools."||/^[•]\s+Built reliable reporting tools\.$/u.test(text)||fullText.includes(text))return "body";
 };
 const types={name:[24.5,700,false,"#000000"],link:[9.5,400,false,design.color],section:[12.9,700,false,"#000000"],
    role:[10.8,700,false,"#000000"],date:[9.612,400,true,"#000000"],body:[10,400,false,"#000000"]};
 const unverified=[];
 const bindings=new Map();
 for(const page of source.pages)for(const geometry of page.rows){
   const row=source.evidence.rows.find(value=>value.sourceId===geometry.sourceId&&value.page===page.page);
   assert(row);
   const text=row.runs.map(run=>run.text).join("").trim(),style=declaredStyle(text);
   const links=[...new Set(row.runs.flatMap(run=>run.link?[run.link.href]:[]))];
   // Bounded line rectangle only. Permit multiple plain runs with exactly one authored text style; never guess partial link bboxes.
   if(!style||links.length>1||links.length&&row.runs.some(run=>run.text.trim()&&!run.link)||
     !geometry.bbox.every(Number.isFinite)||bindings.has(row.sourceId)){
      unverified.push({row:row.sourceId,reason:"missing authored style or ambiguous link/geometry"});continue;
   }
   bindings.set(row.sourceId,{id:row.sourceId,page:page.page,text,style,box:geometry.bbox,href:links[0]});
 }
 assert.equal(unverified.length,0,JSON.stringify({unverified,unclassified:allText.filter(t=>!declaredStyle(t))}));
 assert.equal(bindings.size,source.evidence.rows.length);
 const render=({pages,design})=>p.evaluate(async ({pages,design})=>{
   const {renderAnchored}=await import("/test/fixtures/positioned-scene-probe.ts");
   return renderAnchored(pages,design);
 },{pages,design});
 const span=(text,key,x,y,width,group,href)=>{const [fontSize,weight,italic,color]=types[key];return {
   x,y,width,height:fontSize,text,fontSize,weight,italic,color,family:'"Inter Resume"',spacing:0,group,
   underline:!!href,strike:false,align:key==="date"?"right":"left",href,
 };};
 const page=(width,height,text)=>({box:{x:0,y:0,width,height},background:"#ffffff",photos:[],shapes:[],text});
 // Independent calibration does not see the reference positions: measure how each renderer face/size places a baseline 40pt below its public top coordinate.
 const keys=Object.keys(types),probes=keys.map((key,index)=>span("Probe"+key,key,40,40+60*index,140,index));
 const cal=join(work,"calibration.pdf");
 writeFileSync(cal,bytes(await render({pages:[page(595.276,841.89,probes)],design})));
 const offsets=JSON.parse(py(["-c",`
import sys,fitz,json
pdf=fitz.open(sys.argv[1]); p=pdf[0]
spans=[s for b in p.get_text("dict")["blocks"] for l in b.get("lines",[]) for s in l["spans"]]
out={}
for idx,key in enumerate(sys.argv[2:]):
 match=next(s for s in spans if s["text"]=="Probe"+key)
 out[key]=match["origin"][1]-(40+60*idx)
print(json.dumps(out))
`,cal,...keys]));
 const bound=[...bindings.values()];
 const sampleTree=bound.map((binding)=>({id:binding.id,type:"paragraph",text:binding.text,
   ...(binding.href?{richText:[{text:binding.text,href:binding.href}]}:{}),
   typography:{font:"Inter",size:types[binding.style][0],weight:types[binding.style][1],italic:types[binding.style][2],color:types[binding.style][3]}}));
 const unchanged=(nodes)=>nodes.length===bound.length&&nodes.every((node,index)=>node.id===bound[index].id&&node.text===bound[index].text);
 async function exportCandidate(nodes,label){
   const path=join(work,label+".pdf");
   if(unchanged(nodes)){
     const pages=source.pages.map(value=>page(value.widthPt,value.heightPt,bound.filter(row=>row.page===value.page).map((row,index)=>{
       const [x,,right,baseline]=row.box;
       return span(row.text,row.style,x,baseline-offsets[row.style],right-x,index,row.href);
     })));
     writeFileSync(path,bytes(await render({pages,design})));
     return {path,mode:"local-anchored"};
   }
   const encoded=await p.evaluate(async ({children,design})=>{
     const {renderFlowing}=await import("/test/fixtures/positioned-scene-probe.ts");
     return renderFlowing(children,design);
   },{children:nodes,design});
   writeFileSync(path,bytes(encoded));
   return {path,mode:"ordinary-flow"};
 }
 const own=await exportCandidate(sampleTree,"positioned");
 const edited=sampleTree.map((node,index)=>index===3?{...node,text:"Fictional edited line must use ordinary layout."}:node);
 const fallback=await exportCandidate(edited,"edited");
 assert.equal(own.mode,"local-anchored");
 assert.equal(fallback.mode,"ordinary-flow");
 assert.deepEqual(network,[]);
 const report=JSON.parse(py(["-c",`
import sys,fitz,json
from PIL import Image,ImageChops
src,own,fallback=[fitz.open(s) for s in sys.argv[1:4]]
def raster(p):
 pix=p.get_pixmap(matrix=fitz.Matrix(96/72,96/72),alpha=False)
 return Image.frombytes("RGB",(pix.width,pix.height),pix.samples)
assert len(src)==len(own)==2
assert len(fallback)>=1
assert all(abs(x.rect.width-y.rect.width)<.1 and abs(x.rect.height-y.rect.height)<.1 for x,y in zip(src,own))
def cleaned(doc):return " ".join(" ".join(page.get_text() for page in doc).split())
assert "Fictional edited line must use ordinary layout." in cleaned(fallback)
assert cleaned(src)==cleaned(own),(cleaned(src)[:300],cleaned(own)[:300])
target="https://example.com/portfolio"
assert any(a.get("uri")==target and any(rect.intersects(a["from"]) for rect in own[0].search_for("Portfolio")) for a in own[0].get_links())
actual=[]
for i,(a,b) in enumerate(zip(src,own)):
 l,r=raster(a),raster(b)
 assert l.size==r.size
 rgb=ImageChops.difference(l,r).split()
 delta=ImageChops.lighter(ImageChops.lighter(rgb[0],rgb[1]),rgb[2])
 n=l.width*l.height; changed=n-delta.histogram()[0]
 actual.append({"page":i+1,"changed":changed,"pixels":n,"fraction":changed/n,"pass":changed/n<.10})
print(json.dumps({"sourcePages":len(src),"anchoredPages":len(own),"editedPages":len(fallback),
 "selectableSourceTextAndLink":True,"strictPass":all(row["pass"] for row in actual),"scores":actual}))
`,join(work,"reference.pdf"),own.path,fallback.path]));
 const result={...report,boundRows:bound.length,editorModeAfterEdit:fallback.mode,nonGetOrApiRequests:network,
  knownTypesOnly:true,fontsInferred:false,sourcePixelsCopied:false};
 if(output)writeFileSync(join(output,"report.json"),JSON.stringify(result,null,2));
 console.log("DENSE_POSITIONED_SCENE "+JSON.stringify(result));
}finally{await browser.close();rmSync(work,{recursive:true,force:true});}
