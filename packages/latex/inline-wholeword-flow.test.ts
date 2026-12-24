import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync,mkdtempSync,rmSync,mkdirSync,writeFileSync} from "node:fs";
import {execFileSync} from "node:child_process";
import {tmpdir} from "node:os";
import {dirname,join} from "node:path";
import {latexZip} from "./index.ts";
import {loadPortableFonts} from "./portable-fonts.ts";
import {parseTexProject,readTexZip} from "./project-import.ts";
import {portableWholeWordFlowCommand} from "./whole-word-flow.ts";
import type {ResumeDraft} from "../domain/types.ts";

const base:Pick<ResumeDraft,"children"|"design">={design:{font:"Noto Sans",size:10,gap:3,margin:15,paper:"A4",align:"left",color:"#123456",flowPlan:[
 {mode:"columns",lead:[],left:["left"],right:["body","heading"],leftFraction:.28,gutterPt:24,readingOrder:"left-first",newPage:false},
]},children:[
 {id:"left",type:"paragraph",text:"Independent left"},
 {id:"body",type:"paragraph",text:"Fictional reviewed native body paragraph with ordinary word boundaries.",typography:{font:"Noto Sans",size:9.9626,weight:400,align:"justify",lineHeight:1.2}},
 {id:"heading",type:"section",text:"Inline heading",inlineAfter:"body",typography:{font:"Raleway",size:11.9552,weight:700,align:"left",spaceBefore:0},children:[{id:"next",type:"paragraph",text:"Independent next content."}]},
]};
const fetcher=async(path:string)=>new Response(readFileSync(new URL("../../public"+path,import.meta.url)));
const decode=(bytes:Uint8Array)=>new TextDecoder().decode(bytes);
test("reviewed justified body with independently pinned mixed inline heading prefers whole words, preserves only its first body line box",async()=>{
 const fonts=await loadPortableFonts(base,fetcher);
 const archive=await readTexZip(latexZip(base,fonts)),source=decode(archive.get("main.tex")!);
 assert(source.includes(portableWholeWordFlowCommand));
 const line=source.split("\n").find(text=>text.includes("Fictional reviewed native body"))!;
 assert(line.includes("\\ResumeAIInlineHeading{"));
 assert.equal(line.match(/\\rule\[/g)?.length,1,"Keep only the first independently verified body line box");
 assert(line.startsWith(String.raw`\rule[-2.955bp]{0bp}{11.955bp}`),"Pinned body uses original normal font geometry");
 assert(!line.slice(line.indexOf("\\ResumeAIInlineHeading{")).includes("\\rule["),"Never force the mixed terminal heading line box");
 assert.match(source,/\\ResumeAIPreferWholeWords\\color\[HTML\]\{[a-f0-9]+\}\n\\rule\[-2\.955bp\]\{0bp\}\{11\.955bp\}Fictional reviewed native body/u);
 const parsed=parseTexProject(archive);assert(!parsed.issues.some(i=>i.kind==="missing-content"));
 assert(parsed.nodes.some(n=>n.type==="section"&&n.text==="Inline heading"));
 const left=structuredClone(base);left.children[1].typography!.align="left";
 assert(!decode((await readTexZip(latexZip(left,fonts))).get("main.tex")!).includes(portableWholeWordFlowCommand));
 const unknown=structuredClone(base);unknown.children[2].typography!.font="Roboto";
 assert(!decode((await readTexZip(latexZip(unknown,fonts))).get("main.tex")!).includes(portableWholeWordFlowCommand));
 assert(!decode((await readTexZip(latexZip(base))).get("main.tex")!).includes(portableWholeWordFlowCommand));
});


test("actual native first-only inline strut preserves mixed heading and complete editable body",async()=>{
 if(process.env.RESUME_NATIVE_LATEX!=="1")return;
 const d=structuredClone(base),body=d.children[1];
 body.text="Ordinary source words with reviewed line height and pinned font geometry. ".repeat(5)+"End sentinel.";
 const fonts=await loadPortableFonts(d,fetcher),archive=await readTexZip(latexZip(d,fonts));
 const cwd=mkdtempSync(join(tmpdir(),"resume-ai-inline-first-body-"));
 try{
  for(const [file,bytes] of archive){const dest=join(cwd,file);mkdirSync(dirname(dest),{recursive:true});writeFileSync(dest,bytes);}
  const log=execFileSync("lualatex",["--no-shell-escape","-halt-on-error","-interaction=nonstopmode","main.tex"],{cwd,encoding:"utf8"});
  assert.doesNotMatch(log,/Overfull|Missing character|using canonical single flow/);
  const text=execFileSync("pdftotext",["-raw","main.pdf","-"],{cwd,encoding:"utf8"}).replace(/\s+/gu," ");
  assert(text.includes(body.text));assert(text.includes("End sentinel. Inline heading"));assert(text.includes("Independent next content."));
 }finally{rmSync(cwd,{recursive:true,force:true});}
});
