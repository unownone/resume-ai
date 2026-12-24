import test from "node:test";
import assert from "node:assert/strict";
import {latex,latexZip,importTemplate} from "./index.ts";
import {readTexZip,parseTexProject} from "./project-import.ts";
import {prepareTexImport} from "../../web/tex-import-evidence.ts";
import type {ResumeDraft,ResumeNode} from "../domain/types.ts";
import {execFileSync} from "node:child_process";
import {mkdtempSync,rmSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
const design={font:"Inter",size:10,gap:3,margin:10,color:"#123456",align:"left",paper:"A4"} as const;
const fixture=(rightFirst=false,overflow=false):Pick<ResumeDraft,"design"|"children">=>{
 const lead:ResumeNode={id:"lead",type:"header",text:"Fictional Header"};
 const left:ResumeNode={id:"left",type:"section",text:"LEFTREGION",children:[{id:"ltext",type:"paragraph",text:"Editable native left description"}]};
 const right:ResumeNode={id:"right",type:"section",text:"RIGHTREGION",children:[
 {id:"role",type:"role",text:"Native Role",dates:"2020–2024"},
 {id:"link",type:"paragraph",text:"Verified link",richText:[{text:"Verified link",href:"https://example.test/work?a=1&b=2",bold:true}]},
 ...(overflow?Array.from({length:90},(_,i):ResumeNode=>({id:"long"+i,type:"paragraph",text:"Fictional expanded paragraph "+i+" preserves every editable native word during overflow fallback."})):[])]};
 const next:ResumeNode={id:"next",type:"section",text:"NEXTREGION",children:[{id:"more",type:"paragraph",text:"Full width second source page"}]};
 return {design:{...design,flowPlan:[
  {mode:"columns",lead:["lead"],left:["left"],right:["right"],leftFraction:.28,gutterPt:26,readingOrder:rightFirst?"right-first":"left-first",newPage:false},
  {mode:"single",blocks:["next"],newPage:true},
 ]},children:[lead,...(rightFirst?[right,left]:[left,right]),next]};
};
const decode=(bytes:Uint8Array)=>new TextDecoder().decode(bytes);
test("portable native reviewed columns keep one editable body, exact styles and links, with safe reflow",async()=>{
 const draft=fixture(),zip=latexZip(draft),archive=await readTexZip(zip),source=decode(archive.get("main.tex")!);
 assert.match(source,/\\ResumeAIFlowPage\{0\.28\}\{26bp\}/);
 assert.match(source,/\\ifdim\\ResumeAIFlowRequired>\\dimexpr\\textheight-\\topskip\\relax/);
 assert.match(source,/Reviewed columns overflow; using canonical single flow/);
 assert.equal(source.match(/LEFTREGION/g)?.length,1);assert.equal(source.match(/RIGHTREGION/g)?.length,1);
 assert.match(source,/\\newpage\n[^]*NEXTREGION/);
 assert.deepEqual(importTemplate(source),design); // global profile contains no root membership IDs
 const staged=await prepareTexImport(new File([zip],"editable.zip"));assert(staged.evidence);
 assert.deepEqual(staged.evidence.rows.map(r=>r.runs.map(x=>x.text).join("")),[
  "Fictional Header","LEFTREGION","Editable native left description","RIGHTREGION","Native Role","Verified link","NEXTREGION","Full width second source page"]);
 assert.equal(staged.evidence.rows.find(r=>r.kind==="role")?.date?.text,"2020–2024");
 assert.equal(staged.evidence.rows.find(r=>r.runs.some(run=>run.link))?.runs.find(run=>run.link)?.link?.href,"https://example.test/work?a=1&b=2");
 assert(staged.issues.some(i=>i.message.includes("source regions require explicit layout review")));
 const altered=source.replace("\\setlength{\\ResumeAIFlowAvailable}","\\addtolength{\\ResumeAIFlowAvailable}");
 const invalid=parseTexProject(new Map([["main.tex",new TextEncoder().encode(altered)]]));
 assert(invalid.issues.some(i=>i.kind==="missing-content"&&i.message.includes("Unverified reviewed-flow")));
 assert.doesNotMatch(latex(draft),/\\ResumeAIFlowPage/); // legacy output stays canonical
});
test("right-first or forged memberships preserve canonical editable single flow, no dropped/reordered text",async()=>{
 for(const d of [fixture(true),fixture()]){
  if(d.design.flowPlan?.[0].mode==="columns"&&d.design.flowPlan[0].readingOrder==="left-first")d.design.flowPlan[0].left=["unknown"];
  const tex=decode((await readTexZip(latexZip(d))).get("main.tex")!);
  assert.doesNotMatch(tex,/\\ResumeAIFlowPage/);
  assert.match(tex,/canonical editable single.flow/);
  const expected=d.children.map(r=>r.text),positions=expected.map(t=>tex.indexOf(t));
  assert(positions.every(p=>p>=0));assert.deepEqual(positions,[...positions].sort((a,b)=>a-b));
 }
});
test("native compilation fits a short reviewed page and naturally reflows overflowing content when enabled",async()=>{
 if(process.env.RESUME_NATIVE_LATEX!=="1")return;
 for(const overflowing of [false,true]){
  const cwd=mkdtempSync(join(tmpdir(),"resume-ai-flow-native-"));
  try{
   const archive=await readTexZip(latexZip(fixture(false,overflowing)));
   writeFileSync(join(cwd,"main.tex"),archive.get("main.tex")!);
   const log=execFileSync("lualatex",["--no-shell-escape","-halt-on-error","-interaction=nonstopmode","main.tex"],{cwd,encoding:"utf8",timeout:60000});
   const info=execFileSync("pdfinfo",["main.pdf"],{cwd,encoding:"utf8"});
   const pages=Number(/Pages:\s+(\d+)/.exec(info)?.[1]);
   const text=execFileSync("pdftotext",["-raw","main.pdf","-"],{cwd,encoding:"utf8"});
   for(const token of ["Fictional Header","LEFTREGION","RIGHTREGION","NEXTREGION","Verified link"])
    assert.equal(text.split(token).length,2,token+" appears exactly once");
   if(overflowing){assert(pages>2);assert.match(log,/Reviewed columns overflow/);assert.match(text,/Fictional expanded paragraph 89/);}
   else {assert.equal(pages,2);assert.doesNotMatch(log,/Reviewed columns overflow/);
     const bbox=execFileSync("pdftotext",["-bbox","main.pdf","-"],{cwd,encoding:"utf8"});
     const x=(token:string)=>Number(new RegExp('<word xMin="([0-9.]+)"[^>]*>'+token+'</word>').exec(bbox)?.[1]);
     assert(x("RIGHTREGION")>x("LEFTREGION")+80);
   }
  }finally{rmSync(cwd,{recursive:true,force:true});}
 }
});

test("native panel has natural content height and independent physical edge padding; parser recovers literal bodies once",async()=>{
 const draft=fixture(),segment=draft.design.flowPlan?.[0];
 assert(segment?.mode==="columns");
 segment.leftPanel={color:"#e8eef3",paddingPt:[1.25,2.997,0,2.988]};
 const archive=await readTexZip(latexZip(draft)),source=decode(archive.get("main.tex")!);
 assert.match(source,/\\ResumeAIFlowPanelPage\{0\.28\}\{26bp\}\{e8eef3\}\{\{1\.25bp\}\{2\.997bp\}\{0bp\}\{2\.988bp\}\}/);
 assert.match(source,/\\colorbox\[HTML\]\{#3\}\{\\vbox/);
 assert.match(source,/Reviewed panel columns overflow; using canonical single flow/);
 assert.equal(source.match(/LEFTREGION/g)?.length,1);
 assert.equal(source.match(/RIGHTREGION/g)?.length,1);
 const parsed=parseTexProject(archive);
 assert(!parsed.issues.some(i=>i.kind==="missing-content"),JSON.stringify(parsed.issues));
 const flat=(nodes:ResumeNode[]):string[]=>nodes.flatMap(n=>[n.text,...flat(n.children??[])]);
 assert.deepEqual(flat(parsed.nodes),["Fictional Header","LEFTREGION","Editable native left description","RIGHTREGION","Native Role","Verified link","NEXTREGION","Full width second source page"]);
 const altered=source.replace("\\colorbox[HTML]{#3}","\\colorbox[HTML]{FFFFFF}");
 assert(parseTexProject(new Map([["main.tex",new TextEncoder().encode(altered)]])).issues.some(i=>i.kind==="missing-content"&&i.message.includes("Unverified reviewed-panel")));
 const forged=source.replace("{e8eef3}{{1.25bp}{2.997bp}{0bp}{2.988bp}}","{e8eef3}{{1.25bp}{24bp}{0bp}{2.988bp}}");
 assert.throws(()=>parseTexProject(new Map([["main.tex",new TextEncoder().encode(forged)]])),/Invalid reviewed TeX panel geometry/);
});

test("reviewed top inset updates native physical page geometry, resets to global edge, and reimports only known literal command",async()=>{
 const d=fixture();d.design.flowPlan![0].topInsetMm=0;d.design.flowPlan![1].topInsetMm=15.2;
 d.design.marginLeft=12;d.design.marginRight=13;d.design.marginBottom=14;
 const third:ResumeNode={id:"third",type:"paragraph",text:"Third source page"};
 d.children.push(third);d.design.flowPlan!.push({mode:"single",newPage:true,blocks:["third"]});
 const zip=latexZip(d),source=decode((await readTexZip(zip)).get("main.tex")!);
 assert.match(source,/\\ResumeAIFlowTop\{0mm\}\{13mm\}\{14mm\}\{12mm\}/);
 assert.match(source,/\\ResumeAIFlowTop\{15.2mm\}\{13mm\}\{14mm\}\{12mm\}/);
 assert.match(source,/\\ResumeAIFlowTop\{10mm\}\{13mm\}\{14mm\}\{12mm\}/);
 assert.doesNotMatch(source,/\\newpage\s*\\ResumeAIFlowTop/);
 const staged=await prepareTexImport(new File([zip],"reviewed-top.zip"));
 assert(staged.evidence);assert.equal(staged.declaredPaper,"A4");assert.equal(staged.evidence.rows.at(-1)?.runs.map(r=>r.text).join(""),"Third source page");
 assert(staged.issues.some(x=>x.message.includes("physical page margins require explicit layout review")));
 const changed=source.replace("\\ResumeAIFlowTop{15.2mm}","\\ResumeAIFlowTop{61mm}");
 assert.throws(()=>parseTexProject(new Map([["main.tex",new TextEncoder().encode(changed)]])),/Invalid reviewed TeX page inset/);
 const forged=source.replace("\\newgeometry{top=#1","\\geometry{top=#1");
 assert(parseTexProject(new Map([["main.tex",new TextEncoder().encode(forged)]])).issues.some(x=>x.kind==="missing-content"&&x.message.includes("Unverified reviewed-page margin")));
});

test("exterior panel start remains ordinary unpainted vertical flow and is included in native overflow measurement",async()=>{
 const draft=fixture(),segment=draft.design.flowPlan?.[0];assert(segment?.mode==="columns");
 segment.leftPanel={color:"#e7f0f5",paddingPt:[12.6,2.997,5.7,2.988],startPt:11};
 const archive=await readTexZip(latexZip(draft)),source=decode(archive.get("main.tex")!);
 assert.match(source,/\\ResumeAIFlowOffsetPanelPage\{0\.28\}\{26bp\}\{e7f0f5\}\{\{12\.6bp\}\{2\.997bp\}\{5\.7bp\}\{2\.988bp\}\}\{11bp\}/);
 assert.match(source,/\\begin\{minipage\}\[t\]\{\\ResumeAIFlowLeftWidth\}\\vspace\{0pt\}\\vspace\*\{#5\}\\noindent\n\\colorbox/);
 assert.match(source,/\\ifdim\\ResumeAIFlowRequired>\\dimexpr\\textheight-\\topskip\\relax/);
 const parsed=parseTexProject(archive);
 assert(!parsed.issues.some(i=>i.kind==="missing-content"));
 assert.equal(source.match(/LEFTREGION/g)?.length,1);
 const forged=source.replace("{5.7bp}{2.988bp}}{11bp}","{5.7bp}{2.988bp}}{81bp}");
 assert.throws(()=>parseTexProject(new Map([["main.tex",new TextEncoder().encode(forged)]])),/Invalid reviewed exterior panel offset/);
});

test("reviewed right edge inset is bounded, applies only to columns, and recovers literal content",async()=>{
 for(const kind of ["plain","panel","offset"] as const){
  const d=fixture(),s=d.design.flowPlan![0];assert(s.mode==="columns");
  s.gutterPt=23.41;s.rightEndInsetPt=2.59;
  if(kind!=="plain")s.leftPanel={color:"#e7f0f5",paddingPt:[1,2,3,2],...(kind==="offset"?{startPt:2}:{})};
  const archive=await readTexZip(latexZip(d)),source=decode(archive.get("main.tex")!);
  const macro=kind==="plain"?"ResumeAIFlowPageInset":kind==="panel"?"ResumeAIFlowPanelPageInset":"ResumeAIFlowOffsetPanelPageInset",n=kind==="plain"?6:kind==="panel"?8:9;
  assert(source.includes("\\newcommand{\\"+macro+"}["+n+"]"));
  assert(source.includes("\\dimexpr\\linewidth-#2-#"+n+"\\relax"));
  assert(source.includes("\\hskip#2\\usebox{\\ResumeAIFlowRight}\\hskip#"+n));
  const parsed=parseTexProject(archive);
  assert(!parsed.issues.some(i=>i.kind==="missing-content"));
  assert(parsed.issues.some(i=>i.message.includes("right edge inset and source regions")));
  assert.equal(source.match(/LEFTREGION/g)?.length,1);
  const forged=source.replace("{2.59bp}","{8.1bp}");
  assert.throws(()=>parseTexProject(new Map([["main.tex",new TextEncoder().encode(forged)]])),/Invalid reviewed right edge inset/);
  const altered=source.replace("\\dimexpr\\linewidth-#2-#"+n+"\\relax","\\linewidth");
  assert(parseTexProject(new Map([["main.tex",new TextEncoder().encode(altered)]])).issues.some(i=>i.kind==="missing-content"&&i.message.includes("right inset")));
 }
 const d=fixture(),baseline=latex(d);const s=d.design.flowPlan![0];assert(s.mode==="columns");s.rightEndInsetPt=0;
 assert.equal(latex(d),baseline);
});

test("native right edge inset preserves lead and left geometry while moving only the right track",async()=>{
 if(process.env.RESUME_NATIVE_LATEX!=="1")return;
 const outputs:Array<Record<string,number>>=[];
 for(const inset of [0,2.59]){
  const d=fixture(),s=d.design.flowPlan![0];assert(s.mode==="columns");
  s.leftPanel={color:"#e7f0f5",paddingPt:[1,2,3,2],startPt:2};
  s.gutterPt=26-inset;if(inset)s.rightEndInsetPt=inset;
  const cwd=mkdtempSync(join(tmpdir(),"resume-ai-right-inset-"));
  try{
   const archive=await readTexZip(latexZip(d));writeFileSync(join(cwd,"main.tex"),archive.get("main.tex")!);
   const log=execFileSync("lualatex",["--no-shell-escape","-halt-on-error","-interaction=nonstopmode","main.tex"],{cwd,encoding:"utf8"});
   assert.doesNotMatch(log,/Reviewed panel columns overflow|Overfull/);
   const bbox=execFileSync("pdftotext",["-bbox","main.pdf","-"],{cwd,encoding:"utf8"});
   outputs.push(Object.fromEntries(["Fictional","LEFTREGION","RIGHTREGION"].map(token=>[token,Number(new RegExp('<word xMin="([0-9.]+)"[^>]*>'+token+'</word>').exec(bbox)?.[1])])));
  }finally{rmSync(cwd,{recursive:true,force:true});}
 }
 const [a,b]=outputs;
 assert(Math.abs(a.Fictional-b.Fictional)<.01);assert(Math.abs(a.LEFTREGION-b.LEFTREGION)<.01);
 assert(Math.abs(a.RIGHTREGION-b.RIGHTREGION-2.59)<.01);
});
