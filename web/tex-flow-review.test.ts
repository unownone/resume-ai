import {test} from "node:test";
import assert from "node:assert/strict";
import {prepareTexImport} from "./tex-import-evidence.ts";
import {proposeTexEditableFlow} from "./tex-flow-review.ts";
import {stageImport} from "../server/import-evidence.ts";
const pre=String.raw`\documentclass[a4paper,10pt]{article}
\usepackage{geometry}
\usepackage{xcolor}
\geometry{a4paper,top=14mm,bottom=16mm,left=15mm,right=15mm}
\definecolor{sidebar}{HTML}{E7F0F5}
\begin{document}
\section{Lead}
Overview\par
`;
const columns=String.raw`\noindent\begin{minipage}[t]{0.27\linewidth}
\colorbox{sidebar}{\begin{minipage}[t]{0.91\linewidth}
\section{Left}
Skill\par
\end{minipage}}
\end{minipage}\hfill
\begin{minipage}[t]{0.69\linewidth}
\section{Right}
Experience\par
\end{minipage}
\newpage
\section{Next}
Content\par
\end{document}`;
async function load(source:string){
 const b=new TextEncoder().encode(source),input=await prepareTexImport({name:"main.tex",size:b.length,arrayBuffer:async()=>b.buffer});
 assert.ok(input.evidence);
 const stage=stageImport(input.evidence);
 const design={paper:"A4" as const,marginTop:14,marginBottom:16,marginLeft:15,marginRight:15};
 return {input,stage,design};
}
test("literal pair and opaque panel with explicit next page map exact complete authored roots",async()=>{
 const {input,stage,design}=await load(pre+columns);
 assert.ok(input.sourceFlow);
 const plan=proposeTexEditableFlow(input,input.evidence!,stage.provenance,stage.children,design);
 assert.ok(plan);assert.equal(plan.length,2);
 assert.deepEqual(plan[0],{mode:"columns",lead:["import-row-1"],left:["import-row-3"],right:["import-row-5"],newPage:false,leftFraction:.2717,gutterPt:26.8306,readingOrder:"left-first",leftPanel:{color:"#e7f0f5",paddingPt:[2.9888,2.9888,2.9888,2.9888]}});
 assert.deepEqual(plan[1],{mode:"single",blocks:["import-row-7"],newPage:true});
 assert.equal(proposeTexEditableFlow(input,input.evidence!,stage.provenance,stage.children,{...design,marginLeft:17}),undefined);
 const changed=structuredClone(stage.children);changed[0].text="changed";
 assert.equal(proposeTexEditableFlow(input,input.evidence!,stage.provenance,changed,design),undefined);
});
test("dynamic widths, altered adjacency, multiple colors and cross-region root are rejected",async()=>{
 for(const body of [columns.replace("0.27\\linewidth","\\linewidth"),columns.replace("\\hfill","\\quad"),columns.replace("\\newpage","\\clearpage")]){
  const {input}=await load(pre+body);assert.equal(input.sourceFlow,undefined);
 }
 const duplicate=await load(pre.replace("\\begin{document}","\\definecolor{sidebar}{HTML}{FFFFFF}\n\\begin{document}")+columns);
 assert.equal(duplicate.input.sourceFlow,undefined);
 const changedWidth=await load(pre.replace("\\begin{document}","\\setlength{\\linewidth}{100pt}\n\\begin{document}")+columns);
 assert.equal(changedWidth.input.sourceFlow,undefined);
 const {input,stage,design}=await load(pre+columns.replace("\\section{Right}",""));
 assert.equal(proposeTexEditableFlow(input,input.evidence!,stage.provenance,stage.children,design),undefined);
});
