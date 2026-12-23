import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { importTemplate, latex, latexZip } from "./index.ts";
import { readTexZip } from "./project-import.ts";
import type { ResumeDraft } from "../domain/types.ts";

const draft={design:{font:"Inter",size:10,gap:7,margin:10,color:"#982020",align:"left",paper:"A4"} as const};
test("semantic portable source keeps independent dates and a deliberate Letter page boundary",async()=>{
  const typed={design:{...draft.design,paper:"Letter",marginTop:12,marginRight:16,marginBottom:12,marginLeft:16},
    children:[{id:"head",type:"header",text:"Riley Sample"},
      {id:"experience",type:"section",kind:"experience",text:"Experience",children:[
        {id:"employer",type:"experience",text:"Sample Studio",children:[
          {id:"role",type:"role",text:"Engineer",dates:"2021–2026",children:[
            {id:"list",type:"list",text:"",children:[{id:"bullet",type:"bullet",text:"Built source adapters."}]}]},
        ]}]},
      {id:"education",type:"section",text:"Training",pageBreakBefore:true,children:[
        {id:"paragraph",type:"paragraph",text:"Course completed"}]}]} satisfies Pick<ResumeDraft,"children"|"design">;
  const ZIP=latexZip(typed);
  const archive=await readTexZip(ZIP);
  const source=new TextDecoder().decode(archive.get("main.tex"));
  assert.match(source,/\\ResumeAIHeader\{Riley Sample\}/u);
  assert.match(source,/\\ResumeAIExperienceSection\{Experience\}/u);
  assert.match(source,/\\ResumeAIEmployer\{Sample Studio\}\{\}/u);
  assert.match(source,/\\ResumeAIRole\{Engineer\}\{[^\n]+2021–2026\}/u);
  assert.match(source,/\\ResumeAIHangingBullet\{1.15em\}/u);
  assert.match(source,/\\ResumeAIHangingBullet\{1.15em\}\{1bp\}\{•\}\{[^{}]+\}\{Built source adapters.\}/u);
  assert.match(source,/\\newpage\n[^]*?\\ResumeAISection\{Training\}/u);
  assert.equal((source.match(/\\newfontfamily\\ResumeAIFace[A-Z]+\{/gu)||[]).length,1,"fallback family defined once");
  assert.ok((source.match(/\\ResumeAIFace[A-Z]+\\fontsize/gu)||[]).length>=6,"rows reuse static font switch");
  assert.match(source,/\\ResumeAIExperienceSection\{Experience\}\\par\}\n\\nopagebreak\[4\]/u);
  assert.doesNotMatch(source,/\\nopagebreak\[4\]\n\\newpage/u);
  assert.match(source,/letterpaper,top=12mm,right=16mm,bottom=12mm,left=16mm/u);
  assert.deepEqual(importTemplate(source),typed.design);
  assert.doesNotMatch(latex(typed),/\\ResumeAI/u,"legacy source contract remains unchanged");
  if(process.env.RESUME_NATIVE_LATEX==="1"){
    const cwd=mkdtempSync(join(tmpdir(),"resume-ai-typed-boundary-"));
    try{
      writeFileSync(join(cwd,"project.zip"),ZIP);
      execFileSync("unzip",["-q","project.zip"],{cwd});
      const log=execFileSync("lualatex",["--no-shell-escape","-halt-on-error","-interaction=nonstopmode","main.tex"],{cwd,encoding:"utf8",timeout:40_000});
      assert.doesNotMatch(log,/Missing character:/iu);
      const info=execFileSync("pdfinfo",["main.pdf"],{cwd,encoding:"utf8"});
      assert.match(info,/Pages:\s+2/u);
      assert.match(info,/Page size:\s+612 x 792 pts/u);
      const xml=execFileSync("pdftotext",["-bbox","main.pdf","-"],{cwd,encoding:"utf8"});
      const word=(text:string)=>new RegExp('<word xMin="([0-9.]+)" yMin="([0-9.]+)" xMax="([0-9.]+)" yMax="([0-9.]+)">'+text+'</word>','u').exec(xml);
      const role=word("Engineer"),date=word("2021–2026"); assert.ok(role&&date);
      assert.ok(Number(date[1])-Number(role[3])>100,"date must be in right-hand column");
      assert.ok(Math.abs(Number(date[2])-Number(role[2]))<8,"date and title must be on same row");
      const pages=xml.split("<page ");
      assert.equal(pages.length,3);
      assert.doesNotMatch(pages[1],/>Training</u);
      assert.match(pages[2],/>Training</u);
      assert.match(pages[2],/>completed</u);
    } finally { rmSync(cwd,{recursive:true,force:true}); }
  }
});

test("portable bullets use shared hanging anchor including explicitly reviewed marker inset and body indent",async()=>{
  const long="Beginning of a long synthetic bullet demonstrates line wrapping across a standard wide page. The words carry a clear continuation marker and should align without adding extra private text or changing content.";
  const typed={design:draft.design,children:[{id:"section",type:"section",text:"Selected evidence",children:[
    {id:"default-list",type:"list",text:"",children:[{id:"long",type:"bullet",text:long}]},
    {id:"custom-list",type:"list",text:"",listStyle:{indent:2.4,markerInset:3},children:[{id:"custom",type:"bullet",text:"Custom authored indent. "+long}]},
  ]}]} satisfies Pick<ResumeDraft,"children"|"design">;
  const ZIP=latexZip(typed);
  const archive=await readTexZip(ZIP), source=new TextDecoder().decode(archive.get("main.tex"));
  assert.equal((source.match(/\\ResumeAIHangingBullet\{1.15em\}/gu)||[]).length,1);
  assert.match(source,/\\ResumeAIHangingBullet\{2.4em\}/u);
  assert.match(source,/\\ResumeAIHangingBullet\{2.4em\}\{3bp\}\{•\}/u);
  const {prepareTexImport}=await import("../../web/tex-import-evidence.ts");
  const staged=await prepareTexImport(new File([ZIP],"review.zip"));
  assert(staged.evidence);assert.equal(staged.evidence.rows.at(-1)?.runs.map(r=>r.text).join(""),"Custom authored indent. "+long);
  if(process.env.RESUME_NATIVE_LATEX==="1"){
    const cwd=mkdtempSync(join(tmpdir(),"resume-ai-hanging-bullet-"));
    try{
      writeFileSync(join(cwd,"project.zip"),ZIP);
      execFileSync("unzip",["-q","project.zip"],{cwd});
      const log=execFileSync("lualatex",["--no-shell-escape","-halt-on-error","-interaction=nonstopmode","main.tex"],{cwd,encoding:"utf8",timeout:40_000});
      assert.doesNotMatch(log,/Missing character:/iu);
      const bbox=execFileSync("pdftotext",["-bbox-layout","main.pdf","-"],{cwd,encoding:"utf8"});
      const words=[...bbox.matchAll(/<line xMin="[^"]+"[^>]*>\s*([\s\S]+?)<\/line>/gu)].map(m=>[...m[1].matchAll(/<word xMin="([0-9.]+)"[^>]*>([^<]+)<\/word>/gu)]);
      const first=words.find(w=>w.some(x=>x[2]==="Beginning"));
      const index=words.indexOf(first!);assert.ok(first&&index>=0);
      const start=first.find(w=>w[2]==="Beginning");
      const continuation=words[index+1]?.[0];
      assert.ok(start&&continuation&&Math.abs(Number(start[1])-Number(continuation[1]))<.1,"first word and continuation must share anchor");
      const text=execFileSync("pdftotext",["main.pdf","-"],{cwd,encoding:"utf8"});
      assert.ok(text.replace(/\s+/g," ").includes(long));
    } finally {rmSync(cwd,{recursive:true,force:true});}
  }
});

test("portable layout-free rows share editor base metrics, inheritance and linked trailing detail",async()=>{
  const typed={design:draft.design,children:[
    {id:"contact",type:"contact",text:"Contact"},
    {id:"section",type:"section",text:"Experience",kind:"experience",typography:{color:"#122334"},children:[
      {id:"employer",type:"experience",text:"Sample Studio",typography:{size:15,color:"#445566"},children:[
        {id:"role",type:"role",text:"Engineer",dates:"2020–2024",children:[
          {id:"list",type:"list",text:"",children:[{id:"bullet",type:"bullet",text:"Built platform."}]}]}]}]},
    {id:"detail",type:"paragraph",text:"Training",trailingDetail:{text:"Certificate",href:"https://example.test/cert?a=x&b=y"}},
  ]} satisfies Pick<ResumeDraft,"children"|"design">;
  const bytes=latexZip(typed), archive=await readTexZip(bytes);
  const source=new TextDecoder().decode(archive.get("main.tex"));
  assert.match(source,/\\fontsize\{15bp\}\{20.4bp\}\\selectfont[^]*?\\color\[HTML\]\{445566\}[^]*?\\ResumeAIEmployer\{Sample Studio\}/u);
  assert.match(source,/\\fontsize\{10.8bp\}\{14.688bp\}\\selectfont[^]*?\\color\[HTML\]\{122334\}[^]*?\\ResumeAIRole\{Engineer\}/u);
  assert.match(source,/\\vspace\{9.025bp\}\{\\color\[HTML\]\{445450\}\\hrule\}/u);
  assert.match(source,/\\definecolor\{ResumeAILink\}\{HTML\}\{982020\}/u);
  assert.match(source,/\\ResumeAIStyledTrailingDetail\{Training\}\{\\href\{https:\/\/example.test\/cert\?a=x\\&b=y\}\{Certificate\}\}/u);
  const {prepareTexImport}=await import("../../web/tex-import-evidence.ts");
  const stage=await prepareTexImport({name:"review.zip",size:bytes.length,arrayBuffer:async()=>bytes.buffer});
  assert.ok(stage.evidence);
  assert.equal(stage.evidence.rows.at(-1)?.runs.map(r=>r.text).join(""),"Training Certificate");
  assert.ok(stage.evidence.rows.at(-1)?.runs.some(r=>r.link?.href==="https://example.test/cert?a=x&b=y"));
  if(process.env.RESUME_NATIVE_LATEX==="1"){
    const cwd=mkdtempSync(join(tmpdir(),"resume-ai-portable-styled-detail-"));
    try {
      writeFileSync(join(cwd,"project.zip"),bytes);
      execFileSync("unzip",["-q","project.zip"],{cwd});
      const log=execFileSync("lualatex",["--no-shell-escape","-halt-on-error","-interaction=nonstopmode","main.tex"],{cwd,encoding:"utf8",timeout:40_000});
      assert.doesNotMatch(log,/Missing character:/iu);
      assert.match(execFileSync("pdftotext",["main.pdf","-"],{cwd,encoding:"utf8"}),/Training\s+Certificate/u);
      assert.match(execFileSync("pdfinfo",["-url","main.pdf"],{cwd,encoding:"utf8"}),/https:\/\/example.test\/cert\?a=x&b=y/u);
    }finally{rmSync(cwd,{recursive:true,force:true})}
  }
});

test("verified narrow marker gap is measured against its real native glyph, with all literal marker kinds and safe fallback",async()=>{
 const markers=["bullet","circle","square","dash","decimal","none"] as const;
 const typed:Pick<ResumeDraft,"children"|"design">={design:draft.design,children:markers.map(marker=>({id:marker,type:"list" as const,text:"",listStyle:{marker,indent:1.4,markerInset:5.22,color:"#000000"},children:[
  {id:marker+"1",type:"bullet" as const,text:marker+" body",typography:{size:9.96}},
  ...(marker==="decimal"?[{id:"decimal2",type:"bullet" as const,text:"decimal second",typography:{size:9.96}}]:[]),
 ]}))} satisfies Pick<ResumeDraft,"children"|"design">;
 // Smaller-than-old arbitrary 1.05em margin, but native glyph may fit.
 typed.children.push({id:"tight",type:"list",text:"",listStyle:{marker:"bullet",indent:.1,markerInset:20,color:"#000000"},children:[{id:"too-tight",type:"bullet",text:"Natural fallback",typography:{size:9.96}}] as typeof typed.children[number]["children"]});
 const zip=latexZip(typed),archive=await readTexZip(zip),source=new TextDecoder().decode(archive.get("main.tex")!);
 for(const glyph of ["•","◦","▪","–","1.","2."]){
  assert(source.includes(String.raw`\ResumeAIHangingBullet{1.4em}{5.22bp}{${glyph}}{000000}`));
 }
 assert(source.includes(String.raw`\ResumeAIHangingBullet{1.4em}{0bp}{}{000000}`));
 assert(source.includes(String.raw`\ResumeAIHangingBullet{0.1em}{20bp}{•}{000000}{Natural fallback}`));
 assert(source.includes(String.raw`\ifdim\dimexpr#2+\wd\ResumeAIMarkerBox\relax>#1\relax`));
 assert(source.includes(String.raw`\hbox to #1{\hskip#2\usebox{\ResumeAIMarkerBox}\hfil}#5`));
 assert.match(source,/Reviewed marker does not fit; using natural bullet flow/);
 const {prepareTexImport}=await import("../../web/tex-import-evidence.ts");
 const roundtrip=await prepareTexImport(new File([zip],"review.zip"));
 assert(roundtrip.evidence);
 assert.deepEqual(roundtrip.evidence.rows.map(r=>r.runs.map(x=>x.text).join("")),typed.children.flatMap(node=>(node.children??[]).map(child=>child.text)));
 const {parseTexProject}=await import("./project-import.ts");
 const tampered=source.replace("\\hfil}#5","\\hskip-1em}#5");
 assert(parseTexProject(new Map([["main.tex",new TextEncoder().encode(tampered)]])).issues.some(i=>i.kind==="missing-content"&&i.message.includes("Unverified hanging marker")));
 const badArgs=source.replace("\\ResumeAIHangingBullet{1.4em}{5.22bp}","\\ResumeAIHangingBullet{1.4em}{-5bp}");
 assert.throws(()=>parseTexProject(new Map([["main.tex",new TextEncoder().encode(badArgs)]])),/Invalid reviewed native marker geometry/);

});
