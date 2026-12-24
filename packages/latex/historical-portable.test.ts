import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync,mkdtempSync,rmSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {execFileSync} from "node:child_process";
import {createHash} from "node:crypto";
import {historicalPortableFamilies} from "../fonts/historical.ts";
import {loadPortableFonts,portableFontCommand,portableLicensePath,isPortableFontAsset,requestedPortableFamilies} from "./portable-fonts.ts";
import {latexZip,importTemplate} from "./index.ts";
import {readTexZip,parseTexProject} from "./project-import.ts";
import type {ResumeDraft} from "../domain/types.ts";

const historical="Noto Sans (2.004)";
const current="Noto Sans";
const spec=historicalPortableFamilies[historical];
const draft:Pick<ResumeDraft,"children"|"design">={design:{font:historical,size:10,gap:3,margin:15,color:"#132435",align:"left",paper:"A4"},
 children:[
  {id:"name",type:"header",text:"Fictional sample",typography:{font:historical,weight:700}},
  {id:"body",type:"paragraph",text:"Editable historical font and link",typography:{font:historical,weight:400},richText:[{text:"Editable "},{text:"historical font",href:"https://example.test/history"},{text:" and link",italic:true}]},
  {id:"hidden",type:"paragraph",text:"Invisible default",hidden:true,typography:{font:current}},
 ]};
const bytes=(asset:string)=>readFileSync(new URL("../../public"+asset,import.meta.url));
const fetcher=async (asset:string)=>new Response(bytes(asset));
const sha=(value:Uint8Array)=>createHash("sha256").update(value).digest("hex");
test("historical alias includes only exact unchanged licensed TTF assets and preserves current default independently",async()=>{
 assert.deepEqual(requestedPortableFamilies(draft),[historical]);
 const loaded=await loadPortableFonts(draft,fetcher);
 assert.deepEqual(loaded.families.map(f=>f.family),[historical]);
 assert.equal(loaded.files.length,5);
 for(const face of spec.faces){
   assert.equal(isPortableFontAsset(face.asset),true);
   const file="fonts/"+spec.stem+"-"+face.style+"-"+face.weight+".ttf";
   const found=loaded.files.find(([path])=>path===file)?.[1];
   assert(found);assert.equal(sha(found),face.sha256);assert.deepEqual(found,new Uint8Array(bytes(face.asset)));
 }
 const license=loaded.files.find(([path])=>path===portableLicensePath(historical))?.[1];
 assert(license);assert.equal(sha(license),spec.license.sha256);
 assert(loaded.files.reduce((sum,[,data])=>sum+data.byteLength,0)<6_000_000);
 assert.match(portableFontCommand("fontspec",historical,loaded,700),/notosans-2004-normal-700\.ttf/);
 const original=structuredClone(draft);original.design.font=current;
 original.children.forEach(n=>{if(n.typography)n.typography.font=current;});
 const modern=await loadPortableFonts(original,fetcher);
 assert.deepEqual(modern.families.map(f=>f.family),[current]);
 assert.match(portableFontCommand("fontspec",current,modern,700),/notosans-normal-700\.ttf/);
 assert(!modern.files.some(([name])=>name.includes("2004")));
 assert.equal(isPortableFontAsset("/fonts/historical/user.ttf"),false);
 await assert.rejects(loadPortableFonts(draft,async asset=>asset===spec.faces[0].asset?new Response(new Uint8Array([0,1,0,0])):fetcher(asset)),/integrity/);
 await assert.rejects(loadPortableFonts(draft,async asset=>asset===spec.faces[0].asset?
   new Response(new Uint8Array([0]),{headers:{"Content-Length":"3000000"}}):fetcher(asset)),/too large/);
 await assert.rejects(loadPortableFonts(draft,async asset=>asset===spec.license.asset?new Response("Wrong license"):fetcher(asset)),/license integrity/);
 const archive=await readTexZip(latexZip(draft,loaded)),source=new TextDecoder().decode(archive.get("main.tex")!);
 assert.equal(importTemplate(source).font,historical);
 assert.match(source,/\\setmainfont\[Path=fonts\/[^\]]+\]\{notosans-2004-normal-400\.ttf\}/);
 assert(!source.includes("Invisible default"));
 const parsed=parseTexProject(archive);
 assert(!parsed.issues.some(i=>i.kind==="missing-content"),JSON.stringify(parsed.issues));
 assert.deepEqual(parsed.nodes.map(n=>n.text),["Fictional sample","Editable historical font and link"]);
 if(process.env.RESUME_NATIVE_LATEX==="1"){
  const cwd=mkdtempSync(join(tmpdir(),"resume-ai-historical-"));
  try{
   const zip=latexZip(draft,loaded);writeFileSync(join(cwd,"project.zip"),zip);
   execFileSync("unzip",["-q","project.zip"],{cwd});
   const log=execFileSync("lualatex",["-no-shell-escape","-interaction=nonstopmode","-halt-on-error","main.tex"],{cwd,encoding:"utf8",timeout:60000});
   assert.doesNotMatch(log,/Overfull|Missing character:/iu);
   assert.match(execFileSync("pdftotext",["main.pdf","-"],{cwd,encoding:"utf8"}),/Editable historical font and link/);
   assert.match(execFileSync("pdfinfo",["-url","main.pdf"],{cwd,encoding:"utf8"}),/https:\/\/example\.test\/history/);
   const proof=execFileSync("python",["-c",`import fitz,io
from fontTools.ttLib import TTFont
p=fitz.open("main.pdf")
fonts=set()
for x in p[0].get_fonts(full=True):
 name,ext,kind,data=p.extract_font(x[0])
 if "NotoSans" in name:
  f=TTFont(io.BytesIO(data));fonts.add(round(f["head"].fontRevision,3))
print(sorted(fonts))`],{cwd,encoding:"utf8"});
   assert.equal(proof.trim(),"[2.004]");
  }finally{rmSync(cwd,{recursive:true,force:true});}
 }
});
