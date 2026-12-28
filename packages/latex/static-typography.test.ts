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
 assert.deepEqual(proof[role.id].baselinePitch,{previousSourceId:rows.find(n=>n.text==="Second native item.")?.id,distancePt:16.9365,basis:"literal-list-role-entry"});
 assert.equal(proof[role.id].previousSourceId,rows.find(n=>n.text==="Second native item.")?.id);
 assert.equal(proof[third.id].previousSourceId,role.id);
 const withGap=parseTexProject(map(source.replace("\\end{itemize}\n\\someCell{Second", "\\end{itemize}\n\\vspace{5pt}\n\\someCell{Second")));
 assert.equal(withGap.sourceTypography![flat(withGap.nodes).find(n=>n.text==="Second Role")!.id].gapBasis,undefined);
 const local=parseTexProject(map(source.replace("\\item Second native item.", "\\vspace{2pt}\n\\item Second native item.")));
 assert.equal(local.sourceTypography![flat(local.nodes).find(n=>n.text==="Second native item.")!.id].gapBasis,undefined);
});

test('literal named HTML colors and static hyperref recover independent default black, scoped ink, link accent and date ink',()=>{
 const source=String.raw`\documentclass[letterpaper,10pt]{article}
\usepackage{fontspec}
\usepackage{xcolor}
\usepackage{hyperref}
\setmainfont{Inter}
\definecolor{ink}{HTML}{192B3B}
\definecolor{accent}{HTML}{175B83}
\hypersetup{urlcolor=accent,pdfborder={0 0 0},linkcolor=accent,colorlinks=true}
\newcommand{\labelrow}[1]{{\large\bfseries\color{ink}#1}\par}
\newcommand{\rolecell}[2]{\textbf{#1}\hfill\textit{#2}\par}
\begin{document}
{\Huge\bfseries\color{ink} Fictional Person}\par
\labelrow{Experience}
Body \href{https://example.test}{Portfolio} text.\par
\rolecell{Fictional Role}{2020--2024}
{\color{accent}Scoped blue}\par
Default black.\par
{\color{unknown}Unknown ink}\par
\end{document}`;
 const p=parseTexProject(map(source)),nodes=flat(p.nodes),proof=p.sourceTypography!;
 assert.deepEqual(p.sourceDesign?.linkStyle,{color:'#175b83',underlineLinks:false});
 assert.equal(proof[nodes[0].id].color,'#192b3b');assert.equal(proof[nodes[1].id].color,'#192b3b');
 assert.deepEqual(nodes[2].richText,[{text:'Body ',color:'#000000'},{text:'Portfolio',href:'https://example.test',color:'#175b83'},{text:' text.',color:'#000000'}]);
 assert.equal(proof[nodes[3].id].date?.color,'#000000');assert.equal(proof[nodes[4].id].color,'#175b83');assert.equal(proof[nodes[5].id].color,'#000000');assert.equal(proof[nodes[6].id].color,undefined);
 const dynamic=parseTexProject(map(source.replace('\\definecolor{ink}{HTML}{192B3B}','\\definecolor{ink}{HTML}{\\mystery}')));assert.equal(dynamic.sourceDesign?.linkStyle,undefined);
 const redefined=parseTexProject(map(source.replace('\\definecolor{accent}', '\\newcommand{\\color}[1]{}\n\\definecolor{accent}')));assert.equal(redefined.sourceDesign?.linkStyle,undefined);
 const unsafe=parseTexProject(map(source.replace('pdfborder={0 0 0}','pdfborder={0 0 1}')));assert.equal(unsafe.sourceDesign?.linkStyle,undefined);
});

test('literal complete section wrapper yields bounded authored relative baseline and divider proof; unsupported local spacing invalidates paragraph pitch',()=>{
 const source=String.raw`\documentclass[letterpaper,10pt]{article}
\usepackage{fontspec}
\usepackage{xcolor}
\setmainfont{Inter}
\definecolor{ink}{HTML}{192B3B}
\definecolor{accent}{HTML}{175B83}
\setlength{\parskip}{2pt}
\newcommand{\labelrow}[1]{\vspace{5pt}{\large\bfseries\color{ink}#1}\par\vspace{-2pt}{\color{accent}\rule{\linewidth}{0.55pt}}\vspace{1pt}\par}
\begin{document}
Body paragraph.\par
\labelrow{Heading}
First paragraph.\par
Second paragraph.\par
\vspace{8pt}Third paragraph.\par
\end{document}`;
 const p=parseTexProject(map(source)),n=flat(p.nodes),r=p.sourceTypography!;
 assert.equal(r[n[1].id].baselinePitch?.basis,'literal-section-entry');assert.equal(r[n[1].id].baselinePitch?.distancePt,18.929);
 assert.deepEqual(r[n[1].id].divider,{color:'#175b83',widthPt:.5479,baselineDistancePt:11.6813});
 assert.equal(r[n[2].id].baselinePitch?.distancePt,26.8992);assert.equal(r[n[2].id].baselinePitch?.basis,'literal-section-exit');
 assert.equal(r[n[3].id].baselinePitch?.distancePt,13.9477);assert.equal(r[n[4].id].baselinePitch,undefined);
 const bad=parseTexProject(map(source.replace('\\rule{\\linewidth}{0.55pt}','\\rule{\\linewidth}{8pt}')));assert.equal(flat(bad.nodes).some(x=>bad.sourceTypography?.[x.id]?.divider),false);
});

test("closed literal display groups followed by outer explicit par use ordinary baseline, unscoped display does not",()=>{
 const pre=String.raw`\documentclass[letterpaper,10pt]{article}
\usepackage{fontspec}
\usepackage{xcolor}
\setmainfont{Inter}
\setlength{\parskip}{2pt}
\definecolor{ink}{HTML}{192B3B}
\begin{document}
`;
 const read=(body:string)=>{const result=parseTexProject(new Map([["main.tex",new TextEncoder().encode(pre+body+String.raw`\end{document}`)]]),"main.tex").sourceTypography;assert(result);return result;};
 const source=read(String.raw`{\Huge\bfseries\color{ink} Exact display}\par
{\large Smaller label}\par
Body\par
`);
 assert.equal(source["tex-1"].baselinePitch?.distancePt,13.9477);
 assert.equal(source["tex-2"].baselinePitch?.previousSourceId,"tex-1");
 const unscoped=read(String.raw`\Huge Unscoped display\par
\normalsize Body\par
`);
 assert.equal(unscoped["tex-1"].baselinePitch,undefined);
 const inside=read(String.raw`{\Huge Inner break\par}
Body\par
`);
 assert.equal(inside["tex-1"]?.baselinePitch,undefined);
});

test("literal standard article quad spacing and first scoped display topskip preserve exact physical source metadata",()=>{
 const doc=String.raw`\documentclass[letterpaper,10pt]{article}
\usepackage{fontspec}
\usepackage{geometry}
\usepackage{xcolor}
\usepackage{hyperref}
\geometry{letterpaper,top=14mm,bottom=16mm,left=15mm,right=15mm}
\setmainfont{Inter}
\definecolor{ink}{HTML}{192B3B}
\setlength{\parindent}{0pt}
\setlength{\parskip}{2pt}
\pagestyle{empty}
\raggedright
\begin{document}
{\Huge\bfseries\color{ink} Fictional Person}\par
\href{mailto:fictional@example.test}{Email}\quad
\href{https://example.test/portfolio}{Portfolio}\qquad
Location\par
\end{document}`;
 const p=parseTexProject(map(doc)),nodes=flat(p.nodes);
 assert.deepEqual(p.sourceTypography?.[nodes[0].id]?.topSkip,{distancePt:9.9626,basis:"literal-article-first-display"});
 const n=nodes[1];assert.equal(n.text,"Email Portfolio Location");
 assert.deepEqual(n.richText?.filter(r=>r.spacePt!==undefined),[{text:" ",spacePt:9.9626},{text:" ",spacePt:19.9252}]);
 for(const bad of [
 doc.replace("\\begin{document}","\\renewcommand{\\quad}{\\hspace{50pt}}\n\\begin{document}"),
 doc.replace("\\quad\n","$\\quad$\n"),
 doc.replace("\\setmainfont{Inter}","\\setmainfont{UnknownFace}")]){
 const result=parseTexProject(map(bad));assert(!flat(result.nodes).some(r=>r.richText?.some(s=>s.spacePt!==undefined&&s.spacePt===9.9626)));
 }
 for(const bad of [doc.replace("\\begin{document}","\\setlength{\\topskip}{18pt}\n\\begin{document}"),doc.replace("\\begin{document}","\\begin{document}\n\\vspace{4pt}"),doc.replace("10pt]{article}","11pt]{article}"),doc.replace("\\usepackage{geometry}","\\usepackage{geometry}\n\\usepackage{unverified}"),doc.replace("\\Huge\\bfseries","\\Huge"),doc.replace("\\begin{document}","\\begin{document}\nOrdinary first line.\\par"),doc.replace("\\setmainfont{Inter}","\\setmainfont[Scale=1.1]{Inter}")]){
 const x=parseTexProject(map(bad));assert.equal(Object.values(x.sourceTypography??{}).some(t=>t.topSkip),false,bad);
 }
});

test("verified ordinary article has untracked headings, exact role-to-first-list pitch and ordinary marker ink; ambiguous source suppresses them",()=>{
 const doc=String.raw`\documentclass[letterpaper,10pt]{article}
\usepackage{fontspec}
\usepackage{geometry}
\usepackage{xcolor}
\usepackage{enumitem}
\geometry{letterpaper,top=14mm,bottom=16mm,left=15mm,right=15mm}
\setmainfont{Inter}
\definecolor{ink}{HTML}{192B3B}
\definecolor{accent}{HTML}{175B83}
\setlength{\parindent}{0pt}
\setlength{\parskip}{2pt}
\setlist[itemize]{leftmargin=14pt,itemsep=2pt,topsep=3pt,parsep=0pt,partopsep=0pt}
\newcommand{\heading}[1]{{\large\bfseries\color{ink}#1}\par}
\newcommand{\rolecell}[2]{\textbf{#1}\hfill\textit{#2}\par}
\begin{document}
\heading{Experience}
\rolecell{Fictional Role}{2020--2024}
\begin{itemize}
\item First ordinary item.
\item Second ordinary item.
\end{itemize}
\end{document}`;
 const p=parseTexProject(map(doc)),n=flat(p.nodes),proof=p.sourceTypography!;
 assert.equal(proof[n[0].id].letterSpacing,0);
 assert.deepEqual(proof[n[2].id].baselinePitch,{previousSourceId:n[1].id,distancePt:16.9365,basis:"literal-role-list-entry"});
 assert.equal(proof[n[2].id].itemize?.color,"#000000");assert.equal(proof[n[3].id].itemize?.color,"#000000");
 for(const bad of [doc.replace("\\begin{document}","\\begin{document}\n\\unverifiedMacro"),doc.replace("\\setmainfont{Inter}","\\setmainfont[LetterSpace=2]{Inter}"),doc.replace("\\heading{Experience}","\\heading{Experience}\\kern1pt")]){
  const x=parseTexProject(map(bad));assert.equal(Object.values(x.sourceTypography??{}).some(v=>v.letterSpacing===0),false,bad);
 }
 const gap=parseTexProject(map(doc.replace("\\begin{itemize}","\\vspace{3pt}\n\\begin{itemize}")));
 assert.equal(Object.values(gap.sourceTypography??{}).some(v=>v.baselinePitch?.basis==="literal-role-list-entry"),false);
 const colored=parseTexProject(map(doc.replace("\\begin{itemize}","\\color{accent}\n\\begin{itemize}")));
 assert.equal(Object.values(colored.sourceTypography??{}).some(v=>v.itemize?.color!==undefined),false);
});

test('reachable strictly literal local style retains authored ink, link, divider and first display evidence; unsafe styles fail closed',()=>{
 const entry=String.raw`\documentclass[letterpaper,10pt]{article}
\usepackage{resume-layout}
\begin{document}
\input{parts/body}
\end{document}`;
 const style=String.raw`\ProvidesPackage{resume-layout}[2026/12/22 fixture]
\RequirePackage{fontspec}
\RequirePackage{geometry}
\RequirePackage{xcolor}
\RequirePackage{hyperref}
\geometry{letterpaper,top=14mm,bottom=16mm,left=15mm,right=15mm}
\setmainfont{Inter}
\definecolor{ink}{HTML}{192B3B}
\definecolor{accent}{HTML}{175B83}
\hypersetup{colorlinks=true,urlcolor=accent,linkcolor=accent,pdfborder={0 0 0}}
\setlength{\parindent}{0pt}
\setlength{\parskip}{2pt}
\pagestyle{empty}
\raggedright
\newcommand{\heading}[1]{\vspace{5pt}{\large\bfseries\color{ink}#1}\par\vspace{-2pt}{\color{accent}\rule{\linewidth}{0.55pt}}\vspace{1pt}\par}`;
 const content=String.raw`{\Huge\bfseries\color{ink} Fictional Person}\par
\heading{Profile}
Body \href{https://example.test}{Portfolio}.\par`;
 const parse=(local=style,root=entry,extras:Record<string,string>={})=>parseTexProject(new Map(Object.entries({'main.tex':root,'resume-layout.sty':local,'parts/body.tex':content,...extras}).map(([k,v])=>[k,new TextEncoder().encode(v)])),'main.tex');
 const p=parse(),n=flat(p.nodes),proof=p.sourceTypography!;
 assert.deepEqual(p.sourceDesign?.linkStyle,{color:'#175b83',underlineLinks:false});
 assert.equal(proof[n[0].id].color,'#192b3b');assert.equal(proof[n[1].id].color,'#192b3b');
 assert.equal(proof[n[1].id].divider?.color,'#175b83');
 assert.equal(n[2].richText?.find(r=>r.href)?.color,'#175b83');
 // A leading literal input at top-level preserves the first display; include
 // or a preceding non-whitespace/control command cannot establish that fact.
 assert.deepEqual(proof[n[0].id].topSkip,{distancePt:9.9626,basis:"literal-article-first-display"});
 for(const root of [entry.replace("\\input{parts/body}","\\include{parts/body}"),entry.replace("\\input{parts/body}","\\vspace{4pt}\n\\input{parts/body}")]){
  assert.equal(Object.values(parse(style,root).sourceTypography??{}).some(v=>v.topSkip),false);
 }
 const direct=parse(style,entry.replace('\\input{parts/body}',content));
 assert.deepEqual(direct.sourceTypography?.[flat(direct.nodes)[0].id]?.topSkip,{distancePt:9.9626,basis:'literal-article-first-display'});
 for(const bad of [style.replace('ProvidesPackage{resume-layout}','ProvidesPackage{wrong-name}'),style+'\n\\RequirePackage{unverified}',style+'\n\\newcommand{\\mystery}[1]{\\color{accent}#1}',style+'\n\\setlength{\\topskip}{20pt}',style+'\n\\color{accent}']){
  const x=parse(bad);assert.equal(x.sourceDesign?.linkStyle,undefined,bad);assert.equal(Object.values(x.sourceTypography??{}).some(v=>v.color||v.topSkip),false,bad);
 }
 const shadow=parse(style,entry,{'xcolor.sty':'\\ProvidesPackage{xcolor}'});assert.equal(shadow.sourceDesign?.linkStyle,undefined);
 const extra=parse(style,entry,{'unused.sty':'\\ProvidesPackage{unused}'});assert.equal(extra.sourceDesign?.linkStyle,undefined);
});

test("exported literal fonts and physical row sizes survive reimport independently of native metrics",async()=>{
 const {latex}=await import("./index.ts");
 const source=latex({design:{font:"Inter",size:10,gap:7,margin:6,color:"#982020",align:"left",paper:"A4"},
   children:[{id:"h",type:"header",text:"Sample Person"},{id:"p",type:"paragraph",text:"Source body"},
     {id:"other",type:"paragraph",text:"Styled body",style:{font:"Raleway",size:11}}]});
 const parsed=parseTexProject(map(source)),rows=flat(parsed.nodes);
 assert.equal(parsed.declaredPaper,"A4");
 assert.deepEqual(parsed.sourceDesign,{font:"Inter",size:undefined,marginTop:6,marginRight:6,marginBottom:6,marginLeft:6});
 assert.equal(parsed.sourceTypography![rows[0].id].font,"Inter");
 assert.equal(parsed.sourceTypography![rows[1].id].size,10);
 assert.equal(parsed.sourceTypography![rows[2].id].font,"Raleway");
 assert.equal(parsed.sourceTypography![rows[2].id].size,11);
 assert.equal(parsed.sourceTypography![rows[1].id].lineHeight,undefined);
 assert.equal(parsed.sourceFlow,undefined);
});

test("independent explicit class size and geometry survive bounded scoped typography; ambiguous geometry and dynamic definitions do not",()=>{
 const source=String.raw`\documentclass[a4paper,10pt]{article}
\usepackage[a4paper,margin=6mm]{geometry}
\usepackage{fontspec}
\setmainfont{Inter}
\begin{document}
{\fontspec{Raleway}\fontsize{11bp}{14bp}\selectfont Scoped body.\par}
{\fontspec{Inter}\fontsize{10bp}{13bp}\selectfont Ordinary body.\par}
\end{document}`;
 const parsed=parseTexProject(map(source)),rows=flat(parsed.nodes);
 assert.deepEqual(parsed.sourceDesign,{font:"Inter",size:9.9626,marginTop:6,marginRight:6,marginBottom:6,marginLeft:6});
 assert.equal(parsed.sourceTypography![rows[0].id].font,"Raleway");
 assert.equal(parsed.sourceTypography![rows[0].id].size,11);
 assert.equal(parsed.sourceTypography![rows[1].id].size,10);
 assert.equal(parsed.sourceTypography![rows[1].id].lineHeight,undefined);
 const duplicate=parseTexProject(map(source.replace("\\setmainfont{Inter}","\\geometry{top=10mm,right=10mm,bottom=10mm,left=10mm}\n\\setmainfont{Inter}")));
 assert.equal(duplicate.sourceDesign?.marginTop,undefined);
 const dynamic=parseTexProject(map(source.replace("\\begin{document}","\\def\\fontsize#1#2{}\n\\begin{document}")));
 assert.equal(dynamic.sourceDesign?.font,undefined);
 assert.equal(dynamic.sourceDesign?.size,undefined);
 assert.equal(dynamic.sourceDesign?.marginTop,undefined);
 const unsupported=parseTexProject(map(source.replace("11bp}{14bp}","\\unknown}{14bp}")));
 assert.equal(unsupported.sourceTypography![flat(unsupported.nodes)[0].id]?.size,undefined);
 assert(unsupported.issues.some(i=>i.message.includes("Explicit TeX typography")));
});
