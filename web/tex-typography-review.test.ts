import test from "node:test";
import assert from "node:assert/strict";
import {prepareTexImport} from "./tex-import-evidence.ts";
import {stageImport} from "../server/import-evidence.ts";
import {proposeTexTypography,applyTexTypography,type TexTypographySource} from "./tex-typography-review.ts";
const text=String.raw`\documentclass[letterpaper,10pt]{article}
\usepackage{fontspec}
\usepackage{geometry}
\usepackage{enumitem}
\geometry{letterpaper,top=14mm,bottom=16mm,left=15mm,right=15mm}
\setmainfont{Inter}
\setlength{\parskip}{2pt}
\setlist[itemize]{leftmargin=14pt,itemsep=2pt,topsep=3pt,parsep=0pt,partopsep=0pt}
\newcommand{\labelrow}[1]{{\large\bfseries #1}\par}
\newcommand{\rolecell}[2]{\textbf{#1}\hfill\textit{#2}\par}
\begin{document}
\labelrow{Experience}
\rolecell{First Role}{2020--2024}
\begin{itemize}
\item First bullet
\item Second bullet
\end{itemize}
\rolecell{Second Role}{2024--2026}
\end{document}`;
async function parsed():Promise<TexTypographySource>{
 const b=new TextEncoder().encode(text);
 const p=await prepareTexImport({name:"source.tex",size:b.length,arrayBuffer:async()=>b.buffer});
 assert(p.evidence&&p.sourceTypography);
 return {...p,evidence:p.evidence,sourceTypography:p.sourceTypography};
}
test("reviewed exact staged TeX source retains all text with explicit row fonts/sizes/date/gap/margins",async()=>{
 const source=await parsed(),staged=stageImport(source.evidence),p=proposeTexTypography(source,source.evidence,staged.provenance,staged.children,"Letter");
 assert.equal(p.rows.length,5);assert.equal(p.gaps.length,3);
 assert.equal(p.date?.font,"Inter");assert.equal(p.date?.size,9.9626);assert.equal(p.date?.italic,true);
 assert.equal(p.margins?.marginTop,14);assert.equal(p.design.size,9.9626);
 const styled=applyTexTypography(staged.children,p,true);
 assert.equal(styled[0].children?.[0].dates,"2020–2024");
 assert.equal(styled[0].children?.[0].children?.[0].children?.[0].typography?.spaceBefore,4.9813);
 assert.equal(styled[0].children?.[1].typography?.spaceBefore,4.9813);
 assert.equal(styled[0].typography?.size,11.9552);
});
test("modified or moved rows, wrong paper and mixed date tokens fail closed",async()=>{
 const source=await parsed(),staged=stageImport(source.evidence);
 const altered=structuredClone(source.evidence);altered.rows[0].runs[0].text="Changed";
 assert.equal(proposeTexTypography(source,altered,staged.provenance,staged.children,"Letter").rows.length,0);
 const wrong=proposeTexTypography(source,source.evidence,staged.provenance,staged.children,"A4");
 assert.equal(wrong.margins,undefined);assert.equal(wrong.rows.length,5);
 const mixed=structuredClone(source);const dateId=source.evidence.rows.filter(r=>r.date).at(-1)!.sourceId;
 mixed.sourceTypography={...mixed.sourceTypography,[dateId]:{...mixed.sourceTypography[dateId],date:{font:"Inter",size:12,italic:true}}};
 assert.equal(proposeTexTypography(mixed,mixed.evidence,staged.provenance,staged.children,"Letter").date,undefined);
 const bad=structuredClone(staged);bad.children[0].children![0].text="Forged title";
 assert.equal(proposeTexTypography(source,source.evidence,bad.provenance,bad.children,"Letter").rows.length,0);
});
