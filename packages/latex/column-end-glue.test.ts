import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {parseTexProject,readTexZip} from "./project-import.ts";
import {prepareTexImport} from "../../web/tex-import-evidence.ts";
import {proposeTexEditableFlow,texFlowConsentKey} from "../../web/tex-flow-review.ts";
import {stageImport} from "../../server/import-evidence.ts";
import {validateEditableFlowPlan,applicableEditableFlowPlan} from "../domain/flow-layout.ts";
const path=new URL("../../test/fixtures/fictional-transfer-corpus/fictional-finops-10y/",import.meta.url);
const bytes=readFileSync(new URL("resume.zip",path));
const encode=new TextEncoder(),decode=new TextDecoder();
const design={paper:"A4" as const,marginTop:14,marginBottom:16,marginLeft:15,marginRight:15,font:"Noto Sans (2.004)",size:9.9626};

test("nested literal EOF glue keeps original track widths, with a separately reviewed exact font",async()=>{
 const input=await prepareTexImport({name:"resume.zip",size:bytes.length,arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)});
 assert.ok(input.evidence);assert.deepEqual(input.sourceFlow?.columnEndGlue,{font:"Noto Sans",sizePt:9.9626});
 const staged=stageImport(input.evidence),propose=(d:typeof design)=>proposeTexEditableFlow(input,input.evidence!,staged.provenance,staged.children,d);
 const ordinary=propose({...design,font:"Noto Sans"}),reviewed=propose(design);
 assert.ok(ordinary&&reviewed);const a=ordinary[0],b=reviewed[0];assert(a.mode==="columns"&&b.mode==="columns");
 assert.equal(a.rightEndInsetPt,undefined);assert.equal(b.rightEndInsetPt,2.5903);assert.equal(b.gutterPt,24.2403);
 assert.equal(a.leftFraction,b.leftFraction);
 assert.ok(Math.abs(a.gutterPt-b.gutterPt-b.rightEndInsetPt)<.0001);
 assert.equal(propose({...design,size:10})?.[0].mode==="columns"&&(propose({...design,size:10})![0] as typeof b).rightEndInsetPt,undefined);
 assert.notEqual(texFlowConsentKey(input.evidence,staged.provenance,ordinary,design),texFlowConsentKey(input.evidence,staged.provenance,reviewed,design));
 assert(validateEditableFlowPlan(staged.children,reviewed));
 assert(applicableEditableFlowPlan({children:staged.children,design:{...design,flowPlan:reviewed}}));
 for(const value of [-.01,8.01,Infinity,"2.59"]){const bad=structuredClone(reviewed);Object.assign(bad[0],{rightEndInsetPt:value});assert(!validateEditableFlowPlan(staged.children,bad));}
});

test("no unwitnessed EOF whitespace or nonliteral source can earn the inset",async()=>{
 const original=await readTexZip(bytes);
 for(const [file,mutate] of [
  ["parts/page-one.tex",(s:string)=>s.replace(/\\end\{minipage\}\n$/,"\\end{minipage}%\n")],
  ["parts/page-one.tex",(s:string)=>s+"\n"],
  ["parts/page-two.tex",(s:string)=>s.replace(/^\n/,"")],
  ["parts/page-two.tex",(s:string)=>"\n"+s],
  ["main.tex",(s:string)=>s.replace("\\input{parts/page-one}\n","\\input{parts/page-one}\n\n")],
  ["main.tex",(s:string)=>s.replace("\\input{parts/page-one}\n","\\input{parts/page-one}%\n")],
  ["main.tex",(s:string)=>s.replace("\\begin{document}","\\begin{document}\n\\spaceskip=3pt")],
 ] as const){
  const changed=new Map(original);const before=decode.decode(changed.get(file)!);const after=mutate(before);assert.notEqual(before,after);changed.set(file,encode.encode(after));
  const result=parseTexProject(changed);
  assert.equal(result.sourceFlow?.columnEndGlue,undefined,file+" "+after.slice(0,100));assert.ok(result.nodes.length);
 }
 const loose=readFileSync(new URL("resume.tex",path));
 assert.equal(parseTexProject(new Map([["main.tex",loose]])).sourceFlow?.columnEndGlue,undefined);
});

test("generic unrelated literal pair with different authored widths has the same independently verified EOF space",()=>{
 const main=String.raw`\documentclass[a4paper,10pt]{article}
\usepackage{fontspec}
\usepackage{geometry}
\geometry{a4paper,top=14mm,bottom=16mm,left=15mm,right=15mm}
\setmainfont{Noto Sans}
\setlength{\parskip}{2pt}
\setlength{\parindent}{0pt}
\pagestyle{empty}
\raggedright
\begin{document}
\textbf{Synthetic heading}\par
Introduction\par
\input{columns}
\input{continued}
\end{document}
`;
 const columns=String.raw`\noindent\begin{minipage}[t]{0.30\linewidth}
\textbf{Independent left}\par
Left sample\par
\end{minipage}\hfill
\begin{minipage}[t]{0.65\linewidth}
\textbf{Independent right}\par
Right sample\par
\end{minipage}
`;
 const continued=String.raw`
\newpage
\textbf{Next page}\par
Continued synthetic content.
`;
 const parse=(columnSource:string)=>parseTexProject(new Map(Object.entries({"main.tex":main,"columns.tex":columnSource,"continued.tex":continued}).map(([n,v])=>[n,encode.encode(v)])));
 const literal=parse(columns),comment=parse(columns.replace(/\\end\{minipage\}\n$/,"\\end{minipage}%\n"));
 assert.deepEqual(literal.sourceFlow?.columnEndGlue,{font:"Noto Sans",sizePt:9.9626});
 assert.equal(comment.sourceFlow?.columnEndGlue,undefined);
 // Separate local LuaLaTeX output for these literals witnesses x218.5150
 // vs x221.1050 at the same y77.5430; no rendered reference is committed.
 assert.deepEqual(literal.sourceFlow?.segments,comment.sourceFlow?.segments);
});
