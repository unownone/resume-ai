import test from "node:test";
import assert from "node:assert/strict";
import {prepareTexImport} from "./tex-import-evidence.ts";
import {stageImport} from "../server/import-evidence.ts";
import {proposeTexTypography,applyTexTypography,type TexTypographySource} from "./tex-typography-review.ts";
import {proposeTexEditableFlow} from "./tex-flow-review.ts";
import {proposeTexMeasuredTopInset,type TexMeasuredInput} from "./tex-measured-spacing.ts";
import type {RegionParagraphMetric} from "./Preview.tsx";
const document=String.raw`\documentclass[a4paper,10pt]{article}
\usepackage{fontspec}
\usepackage{geometry}
\usepackage{xcolor}
\geometry{a4paper,top=14mm,bottom=16mm,left=15mm,right=15mm}
\setmainfont{Noto Sans}
\newfontfamily\displayfont{Raleway}
\definecolor{sidebar}{HTML}{E7F0F5}
\definecolor{ink}{HTML}{192B3B}
\setlength{\parskip}{2pt}
\begin{document}
{\displayfont\Huge\bfseries\color{ink} Fictional Person}\par
{\Large Fictional Professional}\par
\noindent\begin{minipage}[t]{0.27\linewidth}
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
async function fixture(raw=document){
 const bytes=new TextEncoder().encode(raw),p=await prepareTexImport({name:"main.tex",size:bytes.length,arrayBuffer:async()=>bytes.buffer});
 assert(p.evidence&&p.sourceTypography);
 const source:TexTypographySource={...p,evidence:p.evidence,sourceTypography:p.sourceTypography},s=stageImport(source.evidence),typography=proposeTexTypography(source,source.evidence,s.provenance,s.children,"A4"),children=applyTexTypography(s.children,typography);
 const design={paper:"A4" as const,marginTop:14,marginBottom:16,marginLeft:15,marginRight:15};
 const plan=proposeTexEditableFlow(source,source.evidence,s.provenance,s.children,design);
 return {source,s,typography,children,design,plan};
}
test("known alternate first display in authored column lead proves exact top and normal next baseline",async()=>{
 const f=await fixture();assert(f.plan);assert(f.typography.topSkip);assert.equal(f.typography.topSkip.distancePt,9.9626);
 assert.equal(f.typography.pitches.find(p=>p.previousBlockId===f.typography.topSkip?.blockId)?.distancePt,13.9477);
 assert.equal(f.children[0].typography?.font,"Raleway");
 const input:TexMeasuredInput={source:f.source,review:f.source.evidence,refs:f.s.provenance,proofChildren:f.s.children,children:f.children,typography:f.typography,design:{...f.design,flowPlan:f.plan}};
 const metric:RegionParagraphMetric={id:f.children[0].id,segment:0,region:"lead",lines:1,lineHeight:33,size:24.787,left:42,top:39.685,height:33,marginBefore:0,baseline:64.479,lineCount:1,singleLine:true,sizePt:24.787,inkAscentPt:17.723,inkFace:{font:"Raleway",weight:700,italic:false}};
 const result=proposeTexMeasuredTopInset(input,[metric]);assert(result);
 assert(Math.abs(result.expectedBaseline-57.408)<.01);
 assert.deepEqual(result.plan[1],f.plan[1]);assert.deepEqual({...result.plan[0],topInsetMm:undefined},{...f.plan[0],topInsetMm:undefined});
 assert.equal(result.plan[0].topInsetMm,11.506);assert.equal(input.design.marginTop,14);
 for(const bad of [{...metric,region:"left" as const},{...metric,segment:1},{...metric,inkFace:undefined},{...metric,inkFace:{font:"Noto Sans",weight:700,italic:false}},{...metric,singleLine:false}]){
  assert.equal(proposeTexMeasuredTopInset(input,[bad]),undefined);
 }
 const wrong=structuredClone(input);wrong.design.marginTop=15;assert.equal(proposeTexMeasuredTopInset(wrong,[metric]),undefined);
 const stale=structuredClone(input);stale.children[0].text="Changed";assert.equal(proposeTexMeasuredTopInset(stale,[metric]),undefined);
});
test("unknown/option-modified alternate font, leading positioning and nonstandard first display cannot prove top",async()=>{
 for(const bad of [document.replace("\\newfontfamily\\displayfont{Raleway}","\\newfontfamily\\displayfont[Scale=1.2]{Raleway}"),document.replace("\\displayfont\\Huge","\\unknown\\Huge"),document.replace("\\begin{document}","\\begin{document}\n\\vspace{5pt}"),document.replace("\\begin{document}","\\begin{document}\n\\newpage")]){
  const bytes=new TextEncoder().encode(bad),p=await prepareTexImport({name:"main.tex",size:bytes.length,arrayBuffer:async()=>bytes.buffer});
  if(!p.evidence){assert(p.issues.some(i=>i.kind==="missing-content"));continue;}
  assert(p.sourceTypography);const s=stageImport(p.evidence);
  const proof=proposeTexTypography({...p,evidence:p.evidence,sourceTypography:p.sourceTypography},p.evidence,s.provenance,s.children,"A4");
  assert.equal(proof.topSkip,undefined,bad);
 }
});

test("alternate title/body compaction uses independently loaded actual faces and never shrinks either font",async()=>{
 const {proposeTexCompactLeading}=await import("./tex-measured-spacing.ts");
 const f=await fixture();assert(f.plan);
 const input:TexMeasuredInput={source:f.source,review:f.source.evidence,refs:f.s.provenance,proofChildren:f.s.children,children:f.children,typography:f.typography,design:{...f.design,flowPlan:f.plan}};
 const a:RegionParagraphMetric={id:f.children[0].id,segment:0,region:"lead",lines:1,lineHeight:33.71,size:24.787,left:42,top:39.685,height:33.71,marginBefore:0,baseline:64.479,lineCount:1,singleLine:true,sizePt:24.787,lineHeightPt:33.71,inkAscentPt:17.723,inkDescentPt:0,inkFace:{font:"Raleway",weight:700,italic:false}};
 const b:RegionParagraphMetric={id:f.children[1].id,segment:0,region:"lead",lines:1,lineHeight:19.51,size:14.3462,left:42,top:80,height:19.51,marginBefore:6.605,baseline:95.434,lineCount:1,singleLine:true,sizePt:14.3462,lineHeightPt:19.51,inkAscentPt:10.6,inkDescentPt:3,inkFace:{font:"Noto Sans",weight:400,italic:false}};
 const out=proposeTexCompactLeading(input,[a,b]);assert.equal(out.pitch.length,2);assert(out.pitch.every(p=>p.lineHeight>=1));assert.equal(out.gaps[0].sourcePitch,13.9477);
 assert.deepEqual(proposeTexCompactLeading(input,[{...a,inkFace:undefined},b]),{pitch:[],gaps:[]});
 assert.deepEqual(proposeTexCompactLeading(input,[a,{...b,inkFace:{font:"Raleway",weight:400,italic:false}}]),{pitch:[],gaps:[]});
});

test("literal page break and nonstar verified section wrapper independently recover next segment top skip",async()=>{
 const {proposeTexMeasuredTopInsets}=await import("./tex-measured-spacing.ts");
 const literal=document.replace("\\setlength{\\parskip}{2pt}",String.raw`\definecolor{accent}{HTML}{175B83}
\newcommand{\labelrow}[1]{\vspace{4pt}{\large\bfseries\color{ink} #1}\par\vspace{-2pt}{\color{accent}\rule{\linewidth}{0.55pt}}\vspace{1pt}\par}
\setlength{\parskip}{2pt}`).replaceAll("\\section{","\\labelrow{");
 const f=await fixture(literal);assert(f.plan);
 const top=f.typography.pageTopSkips?.[0];assert(top);assert.equal(top.basis,"literal-article-page-heading");assert.equal(top.distancePt,9.9626);
 const input:TexMeasuredInput={source:f.source,review:f.source.evidence,refs:f.s.provenance,proofChildren:f.s.children,children:f.children,typography:f.typography,design:{...f.design,flowPlan:f.plan}};
 const metric:RegionParagraphMetric={id:top.blockId,segment:1,region:"main",lines:1,lineHeight:14,size:11.9552,left:42,top:39.685,height:14,marginBefore:0,baseline:50.96,lineCount:1,singleLine:true,sizePt:11.9552,inkAscentPt:9,inkFace:{font:"Noto Sans",weight:700,italic:false}};
 const result=proposeTexMeasuredTopInsets(input,[metric]);assert(result);
 assert.equal(result.anchors.length,1);assert.equal(result.anchors[0].segment,1);assert(Math.abs(result.anchors[0].expectedBaseline-49.648)<.01);
 assert.deepEqual(result.plan[0],f.plan[0]);assert.equal(result.plan[1].topInsetMm,13.537);assert.equal(input.design.marginTop,14);
 for(const wrong of [{...metric,segment:0},{...metric,region:"right" as const},{...metric,inkFace:undefined},{...metric,singleLine:false}])
  assert.equal(proposeTexMeasuredTopInsets(input,[wrong]),undefined);
 assert.equal(proposeTexMeasuredTopInsets(input,[{...metric,id:"wrong"},metric]),undefined);
 for(const invalid of [literal.replace("\\newpage","\\newpage*"),literal.replace("\\newpage","\\newpage\n\\vspace{2pt}"),literal.replace("\\vspace{4pt}","\\vspace*{4pt}"),literal.replace("\\newpage","\\newpage\n\\unknown")]){
  const bytes=new TextEncoder().encode(invalid),p=await prepareTexImport({name:"main.tex",size:bytes.length,arrayBuffer:async()=>bytes.buffer});
  if(!p.evidence||!p.sourceTypography){assert(p.issues.length);continue;}
  const s=stageImport(p.evidence);assert.equal(proposeTexTypography({...p,evidence:p.evidence,sourceTypography:p.sourceTypography},p.evidence,s.provenance,s.children,"A4").pageTopSkips,undefined);
 }
});
