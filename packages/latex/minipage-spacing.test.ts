import test from 'node:test';
import assert from 'node:assert/strict';
import {parseTexProject} from './project-import.ts';
const pre=String.raw`\documentclass[a4paper,10pt]{article}
\usepackage{fontspec}
\usepackage{geometry}
\usepackage{enumitem}
\usepackage{xcolor}
\geometry{a4paper,top=14mm,bottom=16mm,left=15mm,right=15mm}
\setmainfont{Inter}
\definecolor{ink}{HTML}{192B3B}
\definecolor{accent}{HTML}{175B83}
\setlength{\parindent}{0pt}
\setlength{\parskip}{2pt}
\setlist[itemize]{leftmargin=14pt,itemsep=2pt,topsep=3pt,parsep=0pt,partopsep=0pt}
\newcommand{\heading}[1]{\vspace{5pt}{\large\bfseries\color{ink}#1}\par\vspace{-2pt}{\color{accent}\rule{\linewidth}{0.55pt}}\vspace{1pt}\par}
\newcommand{\rolecell}[2]{\textbf{#1}\hfill\textit{#2}\par}
\begin{document}
`;
const body=String.raw`Outer first\par
Outer second\par
\begin{minipage}[t]{0.45\linewidth}
Inner first\par
Inner second\par
\heading{Inner heading}
Inner body\par
\rolecell{Inner role}{2022--2024}
\begin{itemize}
\item Inner bullet one
\item Inner bullet two
\end{itemize}
\rolecell{Inner next role}{2024--2026}
\begin{itemize}
\item Inner next bullet
\end{itemize}
\heading{Inner end heading}
Inner end\par
\end{minipage}
Outer after\par
Outer final\par
\end{document}`;
const parse=(source=pre+body,parts:Record<string,string>={})=>parseTexProject(new Map(Object.entries({'main.tex':source,...parts}).map(([k,v])=>[k,new TextEncoder().encode(v)])),'main.tex');
const flat=(nodes:ReturnType<typeof parse>['nodes']):typeof nodes=>nodes.flatMap(n=>[n,...flat(n.children??[])]);
const proof=(p:ReturnType<typeof parse>,text:string)=>{const row=flat(p.nodes).find(n=>n.text===text);return row?p.sourceTypography?.[row.id]:undefined;};
test('standard literal minipage restores zero parskip only for exact scoped paragraph, wrapper and list boundaries',()=>{
 const p=parse();
 assert.equal(proof(p,'Outer second')?.baselinePitch?.distancePt,13.9477);
 assert.equal(proof(p,'Inner second')?.baselinePitch?.distancePt,11.9552);
 assert.equal(proof(p,'Inner heading')?.baselinePitch?.distancePt,16.9365);
 assert.equal(proof(p,'Inner heading')?.divider?.baselineDistancePt,9.6888);
 assert.equal(proof(p,'Inner body')?.baselinePitch?.distancePt,22.9142);
 assert.equal(proof(p,'Inner role')?.baselinePitch?.distancePt,11.9552);
 assert.equal(proof(p,'Inner bullet one')?.baselinePitch?.distancePt,14.944);
 assert.equal(proof(p,'Inner bullet one')?.spaceBefore,2.9888);
 assert.equal(proof(p,'Inner bullet two')?.spaceBefore,1.9925);
 assert.equal(proof(p,'Inner next role')?.baselinePitch?.distancePt,14.944);
 assert.equal(proof(p,'Inner end heading')?.baselinePitch?.distancePt,19.9253);
 assert.equal(proof(p,'Outer after')?.baselinePitch,undefined);
 assert.equal(proof(p,'Outer final')?.baselinePitch?.distancePt,13.9477);
});
test('nested and literal included content does not restore global parskip inside minipage; ambiguous scopes fail closed',()=>{
 const nested=parse(pre+body.replace('Inner first\\par\nInner second\\par',String.raw`\begin{minipage}[t]{0.9\linewidth}
\input{parts/inner}
\end{minipage}`),{'parts/inner.tex':'Inner first\\par\nInner second\\par'});
 assert.equal(proof(nested,'Inner second')?.baselinePitch?.distancePt,11.9552);
 assert.equal(proof(nested,'Outer final')?.baselinePitch?.distancePt,13.9477);
 for(const src of [pre+body.replace('[t]{0.45\\linewidth}','[t][3in][c]{0.45\\linewidth}'),pre+body.replace('Inner first\\par','\\setlength{\\parskip}{6pt}\nInner first\\par'),pre.replace('\\usepackage{xcolor}','\\usepackage{xcolor}\n\\usepackage{unverified}')+body,pre+body.replace('Inner first\\par','\\unknown{Inner first}\\par')]){
  const p=parse(src);assert.equal(proof(p,'Inner second')?.baselinePitch,undefined,src);
  assert.equal(proof(p,'Inner heading')?.divider,undefined,src);
  assert.equal(proof(p,'Inner bullet two')?.spaceBefore,undefined,src);
 }
});

test('standalone complete literal input lines carry exact semantic boundaries and closed paragraph pitch',()=>{
 const root=pre+String.raw`\input{parts/one}
\input{parts/two}
\input{parts/three}
\end{document}`;
 const parts={'parts/one.tex':String.raw`\heading{First heading}
First body ending as a complete line.
`,'parts/two.tex':String.raw`\heading{Second heading}
\input{parts/roles}
`,'parts/roles.tex':String.raw`\rolecell{Role}{2022--2024}
\begin{itemize}
\item First bullet
\item Last bullet
\end{itemize}
`,'parts/three.tex':String.raw`\heading{Third heading}
Final body ending as a complete line.
`};
 const p=parse(root,parts);
 assert.equal(proof(p,'First body ending as a complete line.')?.baselinePitch?.basis,'literal-section-exit');
 assert.equal(proof(p,'Second heading')?.baselinePitch?.basis,'literal-section-entry');
 assert.equal(proof(p,'Role')?.baselinePitch?.basis,'literal-section-exit');
 assert.equal(proof(p,'Third heading')?.baselinePitch?.basis,'literal-list-section-entry');
 assert.equal(proof(p,'Final body ending as a complete line.')?.baselinePitch?.basis,'literal-section-exit');
 const before=flat(p.nodes).map(n=>n.id),withStale=parse(root.replace('\\input{parts/two}','\\include{parts/two}'),parts);
 assert.equal(proof(withStale,'Second heading')?.baselinePitch,undefined);
 assert.deepEqual(flat(withStale.nodes).map(n=>n.id),before);
 for(const [source,files] of [
  [root.replace('\\input{parts/two}','\\vspace{2pt}\n\\input{parts/two}'),parts],
  [root.replace('\\input{parts/two}','\\input{parts/two}% comment consumes EOL'),parts],
  [root,{...parts,'parts/one.tex':parts['parts/one.tex'].trimEnd()}],
  [root,{...parts,'parts/one.tex':parts['parts/one.tex'].trimEnd()+' % comment\n'}],
  [root,{...parts,'parts/two.tex':parts['parts/two.tex'].replace('\\heading','\\unverified{Unknown}\n\\heading')}],
  [root,{...parts,'parts/two.tex':parts['parts/two.tex'].replace('\\input{parts/roles}','\\input{parts/missing}')}],
 ] as [string,Record<string,string>][]){
  const r=parse(source,files);assert.equal(proof(r,'Second heading')?.baselinePitch,undefined,source);
 }
});

test('known kernel list/section completes ordinary prose after explicit title, without inventing a paragraph boundary',()=>{
 const src=pre+String.raw`\textbf{An explicit title}\par
Body prose ending in a standard list.
\begin{itemize}
\item One item
\end{itemize}
\textbf{Another explicit title}\par
Body prose ending in a standard section.
\section{Next}
\end{document}`;
 const p=parse(src);
 assert.equal(proof(p,'Body prose ending in a standard list.')?.baselinePitch?.distancePt,13.9477);
 assert.equal(proof(p,'Body prose ending in a standard section.')?.baselinePitch?.distancePt,13.9477);
 for(const bad of [src.replace('Body prose ending in a standard list.','\\vspace{2pt}\nBody prose ending in a standard list.'),src.replace('\\begin{itemize}','\\begin{itemize}[itemsep=7pt]'),src.replace('Body prose ending in a standard list.','\\unknown{Something}\nBody prose ending in a standard list.'),src.replace('\\textbf{An explicit title}\\par\n','')]){
   assert.equal(proof(parse(bad),'Body prose ending in a standard list.')?.baselinePitch,undefined,bad);
 }
 const scoped=parse(pre+String.raw`\begin{minipage}[t]{0.45\linewidth}
\textbf{An explicit title}\par
Body prose ending in a standard list.
\begin{itemize}
\item One item
\end{itemize}
\end{minipage}
\end{document}`);
 assert.equal(proof(scoped,'Body prose ending in a standard list.')?.baselinePitch?.distancePt,11.9552);
});

test('ordinary standard minipage text and items have justified intent only without body alignment overrides',()=>{
 const p=parse();
 for(const text of ['Inner first','Inner second','Inner body','Inner bullet one','Inner bullet two'])assert.equal(proof(p,text)?.align,'justify',text);
 for(const text of ['Outer first','Outer final','Inner heading','Inner role'])assert.equal(proof(p,text)?.align,undefined,text);
 for(const bad of [pre+body.replace('Inner first\\par','\\raggedright\nInner first\\par'),pre+body.replace('[t]{0.45\\linewidth}','[t][3in][c]{0.45\\linewidth}'),pre+body.replace('Inner first\\par','\\begin{flushleft}Inner first\\par\\end{flushleft}'),pre+body.replace('Inner first\\par','\\unknown{Inner first}\\par')]){
  const p=parse(bad);assert.equal(proof(p,'Inner second')?.align,undefined,bad);assert.equal(proof(p,'Inner bullet one')?.align,undefined,bad);
 }
 const localList=parse(pre+body.replace('\\begin{itemize}','\\begin{itemize}[itemsep=7pt]'));
 assert.equal(proof(localList,'Inner bullet one')?.align,undefined);
});

test('ordinary direct body and literal bold title share exact scoped list-entry/exit final-baseline proof',()=>{
 const content=String.raw`A first ordinary body with no previous row.
\begin{itemize}
\item First item
\item Last item
\end{itemize}
\textbf{Direct title}\par
A second explicit ordinary body.\par
\begin{itemize}
\item Another item
\end{itemize}`;
 const read=(text:string)=>parse(pre+text+'\n\\end{document}');
 const p=read(content);
 assert.equal(proof(p,'First item')?.baselinePitch?.basis,'literal-paragraph-list-entry');
 assert.equal(proof(p,'First item')?.baselinePitch?.distancePt,16.9365);
 assert.equal(proof(p,'Direct title')?.baselinePitch?.basis,'literal-list-paragraph-entry');
 assert.equal(proof(p,'Direct title')?.baselinePitch?.distancePt,16.9365);
 assert.equal(proof(p,'Another item')?.baselinePitch?.distancePt,16.9365);
 assert.equal(proof(p,'First item')?.spaceBefore,undefined); // measured final baseline, not guessed CSS gap
 const scoped=read('\\begin{minipage}[t]{0.5\\linewidth}\n'+content+'\n\\end{minipage}');
 assert.equal(proof(scoped,'First item')?.baselinePitch?.distancePt,14.944);
 assert.equal(proof(scoped,'Direct title')?.baselinePitch?.distancePt,14.944);
 for(const bad of [content.replace('body with no previous row.','body with no previous row.\\vspace{2pt}'),content.replace('\\begin{itemize}','\\begin{itemize}[itemsep=7pt]'),content.replace('\\item First item','% comment on boundary\n\\item First item'),content.replace('A first ordinary','\\unknown{An unsupported macro} first ordinary')]){
  assert.notEqual(proof(read(bad),'First item')?.baselinePitch?.basis,'literal-paragraph-list-entry',bad);
 }
 for(const bad of [content.replace('\\textbf{Direct title}','\\vspace{2pt}\n\\textbf{Direct title}'),content.replace('\\textbf{Direct title}\\par','\\textbf{Direct title} followed by prose\\par'),content.replace('\\textbf{Direct title}','\\textbf{Direct \\textit{title}}'),content.replace('\\textbf{Direct title}\\par','\\textbf{Direct title}\\vspace{2pt}\\par')]){
  assert.notEqual(proof(read(bad),'Direct title')?.baselinePitch?.basis,'literal-list-paragraph-entry',bad);
 }
});
