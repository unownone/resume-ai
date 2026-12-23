import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync,mkdtempSync,writeFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {execFileSync} from "node:child_process";
import {latexZip} from "./index.ts";
import {loadPortableFonts} from "./portable-fonts.ts";
import {parseTexProject,readTexZip} from "./project-import.ts";
import {portableWholeWordFlowCommand} from "./whole-word-flow.ts";
import type {ResumeDraft} from "../domain/types.ts";

const draft:Pick<ResumeDraft,"children"|"design">={design:{font:"Noto Sans",size:10,gap:3,margin:15,paper:"Letter",align:"left",color:"#132435",flowPlan:[
  {mode:"columns",lead:[],left:["long"],right:["body","ordinary"],leftFraction:.2,gutterPt:24,readingOrder:"left-first",newPage:false},
]},children:[
  {id:"long",type:"paragraph",text:"Engineers studied internationalization, interoperability, microarchitectures and electroencephalographically challenging tasks.",typography:{font:"Noto Sans",size:10,weight:400,align:"justify",lineHeight:1.2}},
  {id:"body",type:"paragraph",text:"Built a reconciliation workflow and documented asynchronous queue processing, idempotent retries and reproducible incident investigations. Improved service reliability and standardized architecture reviews.",typography:{font:"Noto Sans",size:10,weight:400,align:"justify",lineHeight:1.2}},
  {id:"ordinary",type:"paragraph",text:"Ordinary native flow."},
]};
test("portable whole-word preference is limited to pinned reviewed justify and requires exact safe declaration",async()=>{
 const bundle=await loadPortableFonts(draft,async path=>new Response(readFileSync(new URL("../../public"+path,import.meta.url))));
 const zip=latexZip(draft,bundle),entries=await readTexZip(zip);
 const source=new TextDecoder().decode(entries.get("main.tex")!);
 assert(source.includes(portableWholeWordFlowCommand));
 assert.equal(source.match(/\\ResumeAIPreferWholeWords\\color/g)?.length,2);
 const parsed=parseTexProject(entries);
 assert(!parsed.issues.some(i=>i.kind==="missing-content"),JSON.stringify(parsed.issues));
 assert.deepEqual(parsed.nodes.map(n=>n.text),draft.children.map(n=>n.text));
 const changed=source.replace(portableWholeWordFlowCommand,String.raw`\newcommand{\ResumeAIPreferWholeWords}{Unverified generated text}`);
 const bad=new Map(entries);bad.set("main.tex",new TextEncoder().encode(changed));
 assert(parseTexProject(bad).issues.some(i=>i.kind==="missing-content"&&i.message.includes("whole-word")));
 const duplicated=source.replace(portableWholeWordFlowCommand,portableWholeWordFlowCommand+"\n"+portableWholeWordFlowCommand);
 bad.set("main.tex",new TextEncoder().encode(duplicated));
 assert(parseTexProject(bad).issues.some(i=>i.kind==="missing-content"&&i.message.includes("whole-word")));
 const ordinary=structuredClone(draft);delete ordinary.design.flowPlan;
 assert(!new TextDecoder().decode((await readTexZip(latexZip(ordinary,bundle))).get("main.tex")!).includes(portableWholeWordFlowCommand));
 assert(!new TextDecoder().decode((await readTexZip(latexZip(draft))).get("main.tex")!).includes(portableWholeWordFlowCommand));
 if(process.env.RESUME_NATIVE_LATEX==="1"){
   const cwd=mkdtempSync(join(tmpdir(),"resume-ai-wholeword-"));
   try{
     writeFileSync(join(cwd,"project.zip"),zip);
     execFileSync("unzip",["-q","project.zip"],{cwd});
     const log=execFileSync("lualatex",["-no-shell-escape","-interaction=nonstopmode","-halt-on-error","main.tex"],{cwd,encoding:"utf8",timeout:60000});
     assert.doesNotMatch(log,/Overfull|Missing character:/iu);
     const text=execFileSync("pdftotext",["-raw","main.pdf","-"],{cwd,encoding:"utf8"}).replace(/-\s*\n/g,"").replace(/\s+/g," ");
     for(const row of draft.children)assert(text.includes(row.text),text);
   }finally{rmSync(cwd,{recursive:true,force:true});}
 }
});
