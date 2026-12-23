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

test("authored flow consent stays checked through independent color/date style, invalidates paper/margins/structure",async()=>{
 const {texFlowConsentKey}=await import("./tex-flow-review.ts");
 const {input,stage,design}=await load(pre+columns);
 const proof=proposeTexEditableFlow(input,input.evidence!,stage.provenance,stage.children,design);assert(proof);
 const key=texFlowConsentKey(input.evidence,stage.provenance,proof,design);assert(key);
 const changedStyle={...design,color:"#882211",typography:{date:{color:"#000000",italic:true,size:10},underlineLinks:false}};
 const same=proposeTexEditableFlow(input,input.evidence!,stage.provenance,stage.children,changedStyle);
 assert.deepEqual(same,proof);assert.equal(texFlowConsentKey(input.evidence,stage.provenance,same,changedStyle),key);
 for(const changed of [{...design,paper:"Letter" as const},{...design,marginLeft:17},{...design,layout:"sidebar"}]){
 const next=proposeTexEditableFlow(input,input.evidence!,stage.provenance,stage.children,changed);
 assert.equal(next,undefined);assert.equal(texFlowConsentKey(input.evidence,stage.provenance,next,changed),"");
 }
 const evidence=structuredClone(input.evidence!);evidence.rows[0].runs[0].text="Changed source";
 assert.notEqual(texFlowConsentKey(evidence,stage.provenance,proof,design),key);
 const stale=structuredClone(stage.provenance);stale[0].blockId="changed";
 assert.notEqual(texFlowConsentKey(input.evidence,stale,proof,design),key);
 const altered=structuredClone(proof);altered[1].newPage=false;
 assert.notEqual(texFlowConsentKey(input.evidence,stage.provenance,altered,design),key);
});

test('literal standalone inner minipage edge skips become only physical top and bottom panel padding',async()=>{
 const source=pre+columns.replace('0.91\\linewidth}\n','0.91\\linewidth}\n\\vspace{5pt}\n').replace('Skill\\par\n','Skill\\par\n\\vspace{7bp}\n');
 const {input,stage,design}=await load(source),plan=proposeTexEditableFlow(input,input.evidence!,stage.provenance,stage.children,design);
 assert.deepEqual(plan?.[0].mode==='columns'?plan[0].leftPanel:undefined,{color:'#e7f0f5',paddingPt:[7.9701,2.9888,9.9888,2.9888]});
 assert.equal(plan?.[0].mode==='columns'?plan[0].leftFraction:undefined,.2717);
 assert.equal(plan?.[0].mode==='columns'?plan[0].gutterPt:undefined,26.8306);
 for(const bad of [source.replace('5pt','-5pt'),source.replace('5pt','5pt plus 1pt'),source.replace('5pt','\\edgeGap'),source.replace('\\vspace{5pt}','\\vspace*{5pt}'),source.replace('\\vspace{5pt}','\\vspace{5pt}\n\\vspace{2pt}'),source.replace('\\vspace{7bp}','\\vspace{2pt}\n\\vspace{7bp}'),source.replace('Skill\\par\n','Skill\n'),source.replace('7bp','30bp'),source.replace('Skill\\par\n\\vspace','Skill\\par\\vspace')]){
  const x=await load(bad);assert.equal(x.input.sourceFlow,undefined,bad);
 }
});
