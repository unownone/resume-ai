import test from "node:test";
import assert from "node:assert/strict";
import {parseTexProject} from "./project-import.ts";
const map=(text:string)=>new Map([["source.tex",new TextEncoder().encode(text)]]);
const pre=String.raw`\documentclass[letterpaper,10pt]{article}
\usepackage{fontspec}
\usepackage{geometry}
\usepackage{enumitem}
\geometry{letterpaper,top=14mm,bottom=16mm,left=15mm,right=15mm}
\setmainfont{Noto Sans}
\newfontfamily\displayfont{Raleway}
\setlength{\parskip}{2pt}
\setlist[itemize]{leftmargin=14pt,itemsep=2pt,topsep=3pt,parsep=0pt,partopsep=0pt}
\newcommand{\someLabel}[1]{\vspace{5pt}{\large\bfseries\color{ink}#1}\par\vspace{-2pt}{\color{accent}\rule{\linewidth}{0.55pt}}\vspace{1pt}\par}
\newcommand{\someCell}[2]{\textbf{#1}\hfill\textit{#2}\par}
`;
const body=String.raw`\begin{document}
{\displayfont\Huge\bfseries Fictional Person}\par
\someLabel{Experience}
\someCell{Fictional Role}{2020--2024}
\begin{itemize}
\item First native item.
\item Second native item.
\end{itemize}
Mixed {\displayfont family} text.\par
\end{document}`;
const flat=(nodes:ReturnType<typeof parseTexProject>["nodes"]):typeof nodes=>nodes.flatMap(n=>[n,...flat(n.children??[])]);
test("literal standard article recovers scoped size, exact named family, margins, typed date and only proved item boundaries",()=>{
 const parsed=parseTexProject(map(pre+body));assert.equal(parsed.declaredPaper,"Letter");
 assert.deepEqual(parsed.sourceDesign,{font:"Noto Sans",size:9.9626,marginTop:14,marginRight:15,marginBottom:16,marginLeft:15});
 const nodes=flat(parsed.nodes),proof=parsed.sourceTypography!;
 assert.equal(nodes[1].type,"section");assert.equal(nodes[2].type,"role");assert.equal(nodes[2].dates,"2020–2024");
 assert.equal(proof[nodes[0].id].font,"Raleway");assert.equal(proof[nodes[0].id].size,24.787);
 assert.equal(proof[nodes[0].id].lineHeight,undefined); // scoped size ended before paragraph break
 assert.equal(proof[nodes[2].id].font,"Noto Sans");assert.equal(proof[nodes[2].id].date?.italic,true);
 assert.equal(proof[nodes[3].id].spaceBefore,4.9813);assert.equal(proof[nodes[3].id].gapBasis,"literal-list-boundary");assert.equal(proof[nodes[4].id].spaceBefore,1.9925);
 assert.equal(proof[nodes[5].id].font,undefined);assert.equal(proof[nodes[5].id].lineHeight,1.2);
});
test("ambiguous source changes suppress proof; local list options cannot claim global item gap",()=>{
 const dynamic=parseTexProject(map(pre+String.raw`\iftrue\fi`+"\n"+body));
 assert.equal(dynamic.sourceDesign?.font,undefined);assert.equal(dynamic.sourceDesign?.size,undefined);
 const font=parseTexProject(map(pre.replace("\\setmainfont{Noto Sans}","\\setmainfont[Ligatures=NoTeX]{Noto Sans}")+body));
 assert.equal(font.sourceDesign?.font,undefined);
 const local=parseTexProject(map(pre+body.replace("\\begin{itemize}","\\begin{itemize}[itemsep=7pt]")));
 assert.equal(Object.values(local.sourceTypography??{}).some(p=>p.gapBasis),false);
 assert(!flat(local.nodes).some(n=>n.text.includes("itemsep")));
 const uncertain=parseTexProject(map(pre+body.replace("2020--2024","A right-hand label")));
 assert(flat(uncertain.nodes).some(n=>n.text.includes("A right-hand label")&&!n.dates));
});

test("fixed list boundary glue requires adjacent role and item; never crosses explicit local spacing",()=>{
 const source=pre+body.replace("Mixed {\\displayfont family} text.\\par",String.raw`\someCell{Second Role}{2024--2026}
\begin{itemize}
\item Third native bullet.
\end{itemize}`);
 const parsed=parseTexProject(map(source)),rows=flat(parsed.nodes),proof=parsed.sourceTypography!;
 const role=rows.find(n=>n.text==="Second Role")!,third=rows.find(n=>n.text==="Third native bullet.")!;
 assert.equal(proof[role.id].gapBasis,"literal-list-boundary");
 assert.equal(proof[role.id].previousSourceId,rows.find(n=>n.text==="Second native item.")?.id);
 assert.equal(proof[third.id].previousSourceId,role.id);
 const withGap=parseTexProject(map(source.replace("\\end{itemize}\n\\someCell{Second", "\\end{itemize}\n\\vspace{5pt}\n\\someCell{Second")));
 assert.equal(withGap.sourceTypography![flat(withGap.nodes).find(n=>n.text==="Second Role")!.id].gapBasis,undefined);
 const local=parseTexProject(map(source.replace("\\item Second native item.", "\\vspace{2pt}\n\\item Second native item.")));
 assert.equal(local.sourceTypography![flat(local.nodes).find(n=>n.text==="Second native item.")!.id].gapBasis,undefined);
});
