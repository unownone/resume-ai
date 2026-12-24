import {test} from "node:test";import assert from "node:assert/strict";
import {prepareTexImport} from "./tex-import-evidence.ts";import {stageImport} from "../server/import-evidence.ts";
import {applyTexTypography,proposeTexTypography} from "./tex-typography-review.ts";
import {proposeTexItemizeGeometry,measureTexItemizeGeometry} from "./tex-itemize-review.ts";
const pre=String.raw`\documentclass[letterpaper,10pt]{article}
\usepackage{fontspec}
\usepackage{enumitem}
\setmainfont{Inter}
\setlength{\parskip}{2pt}
\setlist[itemize]{leftmargin=14pt,itemsep=2pt,topsep=3pt,parsep=0pt,partopsep=0pt}
\newcommand{\role}[2]{\textbf{#1}\hfill\textit{#2}\par}
`;
const body=String.raw`\begin{document}
\section{Experience}
\role{Example role}{2020--2024}
\begin{itemize}
\item First native item.
\item Second native item.
\end{itemize}
\end{document}`;
async function data(text=pre+body){
 const bytes=new TextEncoder().encode(text),source=await prepareTexImport({name:"main.tex",size:bytes.length,arrayBuffer:async()=>bytes.buffer});
 assert.ok(source.evidence);
 const staged=stageImport(source.evidence),p=proposeTexTypography({...source,evidence:source.evidence},source.evidence,staged.provenance,staged.children,source.declaredPaper),children=applyTexTypography(staged.children,p);
 return {source,staged,children,proposal:proposeTexItemizeGeometry(source,source.evidence,staged.provenance,children)};
}
test("literal top-level itemize proves full list body indent and default gap; marker width is independently measured",async()=>{
 const {proposal}=await data();assert.equal(proposal.length,1);assert.equal(proposal[0].blockIds.length,2);
 assert.equal(proposal[0].bodyIndentPt,13.9477);assert.equal(proposal[0].labelGapPt,4.9813);
 const m={listId:proposal[0].listId,font:"Inter",sizePt:9.9626,weight:400,italic:false,glyph:"•",widthPt:5.605};
 const measured=measureTexItemizeGeometry(proposal,[m]);assert.equal(measured[0].markerInset,3.3614);assert.equal(measured[0].indent,1.4);
 assert.deepEqual(measureTexItemizeGeometry(proposal,[{...m,widthPt:10}]),[]);
 assert.deepEqual(measureTexItemizeGeometry(proposal,[{...m,font:"Noto Sans"}]),[]);
});
test("local list options, custom labels, overridden gap and incomplete face proof do not apply geometry",async()=>{
 for(const text of [pre+body.replace("\\begin{itemize}","\\begin{itemize}[leftmargin=12pt]"),pre+body.replace("\\item Second","\\item[--] Second"),pre+"\\setlength{\\labelsep}{2pt}\n"+body,pre+body.replace("Second native item.","{\\bfseries Second native item.}")]){
  const {proposal}=await data(text);assert.deepEqual(proposal,[]);
 }
 const {source,staged,children}=await data();
 children[0].text+=" changed";
 assert.deepEqual(proposeTexItemizeGeometry(source,source.evidence!,staged.provenance,children),[]);
});

test("only a reviewed same-family historical alias retains whole-list source marker geometry",async()=>{
 const {source,staged}=await data((pre+body).replace("setmainfont{Inter}","setmainfont{Noto Sans}"));
 const {applyExplicitTexHistoricalVersion}=await import("./historical-font-review.ts");
 const alias="Noto Sans (2.004)",p=proposeTexTypography({...source,evidence:source.evidence!},source.evidence!,staged.provenance,staged.children,source.declaredPaper);
 const children=applyTexTypography(staged.children,applyExplicitTexHistoricalVersion(p,alias));
 assert.deepEqual(proposeTexItemizeGeometry(source,source.evidence!,staged.provenance,children),[]);
 const proposal=proposeTexItemizeGeometry(source,source.evidence!,staged.provenance,children,alias);assert.equal(proposal.length,1);
 assert.equal(proposal[0].font,alias);
 const m={listId:proposal[0].listId,font:alias,sizePt:9.9626,weight:400,italic:false,glyph:"•",widthPt:3.75};
 assert.equal(measureTexItemizeGeometry(proposal,[m])[0].indent,1.4);
 assert.deepEqual(measureTexItemizeGeometry(proposal,[{...m,font:"Noto Sans"}]),[]);
});
