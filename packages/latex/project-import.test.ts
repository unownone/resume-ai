import test from "node:test";
import assert from "node:assert/strict";
import { parseTexProject, readTexZip } from "./project-import.ts";
const files = (entries: Record<string, string>) => new Map(Object.entries(entries).map(([path, source]) => [path, new TextEncoder().encode(source)]));
const main = String.raw`\documentclass{article}
\begin{document}
\section{Experience}
\input{roles}
\includegraphics{avatar.png}
\end{document}`;

test("nested project imports included rich list content and reports missing assets", () => {
  const project = files({ "nested/main.tex": main, "nested/roles.tex": String.raw`\begin{itemize}
\item Built \textbf{systems} with \href{https://example.com}{links}.
\end{itemize}` });
  const result = parseTexProject(project);
  assert.equal(result.entry, "nested/main.tex");
  const bullet = result.nodes[0].children![0];
  assert.equal(bullet.type, "bullet");
  assert.equal(bullet.text, "Built systems with links.");
  assert.equal(bullet.richText?.map((run) => run.text).join(""), bullet.text);
  assert.ok(bullet.richText?.some((run) => run.bold && run.text === "systems"));
  assert.ok(bullet.richText?.some((run) => run.href === "https://example.com"));
  assert.equal(result.issues[0].kind, "missing-asset");
  assert.match(result.issues[0].message, /avatar\.png missing · photo omitted/);
});

test("requires selecting ambiguous entry and reports missing source by line", () => {
  const project = files({ "a.tex": main, "b.tex": main });
  assert.equal(parseTexProject(project).entry, undefined);
  const result = parseTexProject(project, "b.tex");
  assert.equal(result.issues[0].kind, "missing-content");
  assert.equal(result.issues[0].line, 4);
});

test("rejects input cycles and unsafe paths without looking outside the project", () => {
  assert.throws(() => parseTexProject(files({ "main.tex": main, "roles.tex": "\\input{roles}" })), /cycle|cyclic/i);
  assert.throws(() => parseTexProject(files({ "main.tex": main, "../roles.tex": "" })), /unsafe/i);
  assert.throws(() => parseTexProject(files({ "main.tex": main.replace("{roles}", "{../roles}") })), /unsafe/i);
});

test("rejects incomplete ZIP before extraction", async () => {
  await assert.rejects(readTexZip(new Uint8Array(22)), /ZIP/);
});

function storedZip(name: string, body: string, mode = 0x8000) {
  const encoder = new TextEncoder();
  const n = encoder.encode(name);
  const b = encoder.encode(body);
  const central = 30 + n.length + b.length;
  const end = central + 46 + n.length;
  const bytes = new Uint8Array(end + 22);
  const view = new DataView(bytes.buffer);
  const p16 = (p: number, v: number) => view.setUint16(p, v, true);
  const p32 = (p: number, v: number) => view.setUint32(p, v, true);
  let crc = 0xffffffff;
  for (const byte of b) {
    crc ^= byte;
    for (let j = 0; j < 8; j++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  p32(0, 0x04034b50); p16(4, 20); p32(14, ~crc);
  p32(18, b.length); p32(22, b.length); p16(26, n.length);
  bytes.set(n, 30); bytes.set(b, 30 + n.length);
  p32(central, 0x02014b50); p16(central + 4, 0x0314); p16(central + 6, 20);
  p32(central + 16, ~crc); p32(central + 20, b.length); p32(central + 24, b.length);
  p16(central + 28, n.length); p32(central + 38, mode << 16); bytes.set(n, central + 46);
  p32(end, 0x06054b50); p16(end + 8, 1); p16(end + 10, 1);
  p32(end + 12, end - central); p32(end + 16, central);
  return bytes;
}

test("reads authored archive and validates entry type and path", async () => {
  const archive = await readTexZip(storedZip("nested/resume.tex", main));
  assert.equal(parseTexProject(archive).entry, "nested/resume.tex");
  await assert.rejects(readTexZip(storedZip("../resume.tex", main)), /path/);
  await assert.rejects(readTexZip(storedZip("resume.tex", main, 0xa000)), /ZIP/);
});

test("balanced rich runs, escaped links and comments retain exact readable text and locations", () => {
  const source = String.raw`\documentclass{article}
\begin{document}
\section{Engineering}
\begin{itemize}
\item Built \textbf{fast \emph{reliable}} APIs (50\%).
\item \href{https://example.test/a?q=1\&x=2\#ref}{\underline{A link}} % ignored
\item \resumeHeading{Platform engineer}{2022--2024}
\end{itemize}
\end{document}`;
  const result = parseTexProject(files({"main.tex":source}));
  const children = result.nodes[0].children!;
  assert.equal(children[0].text,"Built fast reliable APIs (50%).");
  assert.ok(children[0].richText!.some(r=>r.text==="reliable"&&r.bold&&r.italic));
  assert.equal(children[1].text,"A link");
  assert.deepEqual(children[1].richText,[{text:"A link",href:"https://example.test/a?q=1&x=2#ref",underline:true}]);
  assert.equal(children[2].text,"Platform engineer 2022--2024");
  assert.deepEqual(result.issues.map(i=>[i.line,i.kind]),[[7,"unsupported"]]);
});

test("nested class/style declaration scans, graphics paths and named font review never evaluate TeX", () => {
  const source=String.raw`\documentclass{resume}
\usepackage{styles/local}
\setmainfont{Inter}
\graphicspath{{media/}}
\begin{document}
\title{Body argument}
\section{Experience}
\input{sections/roles}
\includegraphics{avatar.png}
\end{document}`;
  const project=files({
    "project/main.tex":source,
    "project/resume.cls":String.raw`\RequirePackage{class-style}`,
    "project/class-style.sty":String.raw`\newcommand{\untrusted}{\input{never-read.tex}}`,
    "project/styles/local.sty":String.raw`\RequirePackage{nested}`,
    "project/sections/roles.tex":String.raw`\item Recovered nested content`,
    "project/media/avatar.png":"synthetic placeholder; graphic bytes are never executed or used",
  });
  const result=parseTexProject(project);
  assert.ok(result.issues.some(i=>i.kind==="missing-asset"&&i.path==="project/styles/nested.sty"));
  assert.ok(result.issues.some(i=>i.fontMatch==="Inter"&&i.line===3));
  assert.ok(result.issues.some(i=>i.kind==="unsupported"&&i.path==="project/media/avatar.png"&&i.line===9));
  assert.ok(result.issues.some(i=>i.file==="project/class-style.sty"&&i.line===1&&i.message.includes("not expanded")));
  assert.ok(!result.issues.some(i=>i.path?.includes("never-read")));
  assert.equal(result.nodes[1].children![0].text,"Recovered nested content");
  project.set("project/styles/nested.sty",new TextEncoder().encode(String.raw`\RequirePackage{local}`));
  assert.throws(()=>parseTexProject(project),/cyclic/i);
});

test("explicit font asset dependencies report actual relative paths and bounded fallback", () => {
  const result=parseTexProject(files({
    "resume/main.tex":String.raw`\documentclass{article}
\setmainfont[Path=fonts/,BoldFont={Custom-Bold.ttf}]{Custom-Regular.ttf}
\begin{document}A candidate\end{document}`,
    "resume/fonts/Custom-Regular.ttf":"fictional file",
  }));
  assert.ok(result.issues.some(i=>i.kind==="unsupported"&&i.path==="resume/fonts/Custom-Regular.ttf"&&i.proposedFallback));
  assert.ok(result.issues.some(i=>i.kind==="missing-asset"&&i.path==="resume/fonts/Custom-Bold.ttf"&&i.proposedFallback));
});

test("rejects case/Unicode duplicate file maps, ambiguous nested dependencies and malformed groups",()=>{
  assert.throws(()=>parseTexProject(files({"main.tex":main,"Roles.tex":"A","roles.tex":"B"})),/duplicate/i);
  assert.throws(()=>parseTexProject(files({"main.tex":main,"café.tex":"A","cafe\u0301.tex":"B"})),/duplicate/i);
  assert.throws(()=>parseTexProject(files({
    "main.tex":String.raw`\begin{document}\input{nested/child}\end{document}`,
    "nested/child.tex":String.raw`\input{roles}`,
    "nested/roles.tex":"A","roles.tex":"B",
  })),/ambiguous/i);
  assert.throws(()=>parseTexProject(files({"main.tex":String.raw`\begin{document}\textbf{unfinished\end{document}`})),/unclosed/i);
});

test("mismatched local ZIP metadata rejects even when the central CRC and content agree", async()=>{
  const zip=storedZip("main.tex",main);
  new DataView(zip.buffer).setUint32(18,1,true);
  await assert.rejects(readTexZip(zip),/ZIP/);
});

test("plain article title fields recovered without expanding macros or unsafe links",()=>{
  const result=parseTexProject(files({"main.tex":String.raw`\documentclass{article}
\title{Fictional Candidate}
\author{Ada Rivera}
\begin{document}
\maketitle
\section{Work}
\href{javascript:alert(1)}{Unsafe label}
\write18{echo forbidden}
\end{document}`}));
  assert.equal(result.nodes[0].type,"header");
  assert.equal(result.nodes[0].text,"Fictional Candidate");
  assert.equal(result.nodes[1].text,"Ada Rivera");
  assert.ok(result.issues.some(i=>i.message.includes("Unsafe or relative link")));
  assert.ok(result.issues.some(i=>i.message.includes("Unsupported TeX command: write")));
  assert.ok(!result.nodes[2].children?.[0].richText?.some(r=>r.href));
});

test("real legacy writer source in ZIP reimports editable rich data, without leaking TeX formatting controls",async()=>{
  const {latex,importTemplate}=await import("./index.ts");
  const draft={
    design:{font:"Inter",size:10,gap:7,margin:10,color:"#982020",align:"left",paper:"A4"} as const,
    children:[{id:"one",type:"section",text:"Systems",children:[
      {id:"role",type:"role",text:"Engineer",dates:"2020–2024"},
      {id:"two",type:"bullet",text:"Built systems & 50%; see notes and demo.",richText:[
        {text:"Built systems",bold:true,italic:true},{text:" & 50%; see "},
        {text:"notes",href:"https://example.test/?a=1&b=2#notes",underline:true},
        {text:" and "},{text:"demo",href:"https://example.test/?q=one%20two"},{text:"."},
      ]},
    ]}] as import("../domain/types.ts").ResumeNode[],
  };
  const archive=await readTexZip(storedZip("main.tex",latex(draft)));
  assert.deepEqual(importTemplate(new TextDecoder().decode(archive.get("main.tex"))),draft.design);
  const result=parseTexProject(archive);
  assert.deepEqual(result.nodes.map(n=>[n.type,n.text]),[["paragraph","Systems"],["paragraph","Engineer 2020–2024"],["bullet","Built systems & 50%; see notes and demo."]]);
  assert.ok(result.nodes[2].richText?.some(r=>r.text==="Built systems"&&r.bold&&r.italic));
  assert.ok(result.nodes[2].richText?.some(r=>r.text==="notes"&&r.href==="https://example.test/?a=1&b=2#notes"&&r.underline));
  assert.ok(result.nodes[2].richText?.some(r=>r.text==="demo"&&r.href==="https://example.test/?q=one%20two"));
  assert.ok(result.issues.some(i=>i.message.includes("review hierarchy and layout")));
});

test("deflated ZIP32 archive with data descriptor imports; tampered descriptor and aborted read fail",async()=>{
  const {deflateRawSync}=await import("node:zlib");
  const stored=storedZip("main.tex",main);
  const original=new DataView(stored.buffer);
  const nameLength=original.getUint16(26,true);
  const local=stored.slice(0,30+nameLength);
  const body=stored.slice(local.length,local.length+original.getUint32(22,true));
  const compressed=deflateRawSync(body);
  const descriptor=new Uint8Array(16);
  const descriptorView=new DataView(descriptor.buffer);
  descriptorView.setUint32(0,0x08074b50,true);
  descriptorView.setUint32(4,original.getUint32(14,true),true);
  descriptorView.setUint32(8,compressed.length,true);
  descriptorView.setUint32(12,body.length,true);
  const localView=new DataView(local.buffer);
  localView.setUint16(6,8,true);localView.setUint16(8,8,true);
  for(const position of [14,18,22])localView.setUint32(position,0,true);
  const tail=stored.slice(local.length+body.length);
  const tailView=new DataView(tail.buffer);
  tailView.setUint16(8,8,true);tailView.setUint16(10,8,true);
  tailView.setUint32(20,compressed.length,true);
  tailView.setUint32(tail.length-6,local.length+compressed.length+descriptor.length,true);
  const zip=new Uint8Array(Buffer.concat([local,compressed,descriptor,tail]));
  assert.equal(parseTexProject(await readTexZip(zip)).entry,"main.tex");
  const controller=new AbortController();controller.abort();
  await assert.rejects(readTexZip(zip,controller.signal),/abort/i);
  const broken=zip.slice();new DataView(broken.buffer).setUint32(local.length+compressed.length+12,2,true);
  await assert.rejects(readTexZip(broken),/ZIP/);
});

test("generic optional minipage placement and color boxes retain sidebar text without decoration literals",()=>{
  const result=parseTexProject(files({"main.tex":String.raw`\begin{document}
\begin{minipage}[t]{0.27\linewidth}
\colorbox{frost}{\begin{minipage}[t][2in][c]{0.91\linewidth}
\section{Expertise}
Go\par
SQL\par
\end{minipage}}
\end{minipage}\hfill
\begin{minipage}[t]{0.69\linewidth}
\section{Experience}
\begin{itemize}
\item Built \textbf{systems} and \href{https://example.test/?a=1\&b=2}{notes}.
\end{itemize}
\end{minipage}
\begin{tabular*}{\linewidth}[t]{lr}Left & Right\\\end{tabular*}
\end{document}`}));
  const flatten=(nodes:typeof result.nodes):string[]=>nodes.flatMap(n=>[n.text,...flatten(n.children??[])]);
  const rows=flatten(result.nodes);
  assert.deepEqual(rows.slice(0,5),["Expertise","Go","SQL","Experience","Built systems and notes."]);
  assert.ok(rows.join(" ").includes("Left & Right"));
  assert.doesNotMatch(rows.join(" "),/frost|linewidth|0\.27|2in|\[t\]/);
  assert.ok(result.issues.some(issue=>issue.kind==="unsupported"&&issue.message.includes("minipage")));
  assert.ok(result.issues.some(issue=>issue.message.includes("typography and positioning not applied")));
});

test("explicit named TeX paper is advisory and conflicting or custom dimensions suppress it",()=>{
  const doc=(preamble:string)=>preamble+String.raw`\begin{document}Fictional text\end{document}`;
  const parse=(source:string)=>parseTexProject(files({"main.tex":source}));
  assert.equal(parse(doc(String.raw`\documentclass[letterpaper,10pt]{article}\geometry{letterpaper,margin=12mm}`)).declaredPaper,"Letter");
  assert.equal(parse(doc(String.raw`\documentclass{article}\usepackage[a4paper]{geometry}`)).declaredPaper,"A4");
  assert.equal(parse(doc(String.raw`\documentclass{article}`)).declaredPaper,undefined);
  assert.equal(parse(doc(String.raw`\documentclass[letterpaper]{article}\geometry{a4paper}`)).declaredPaper,undefined);
  assert.ok(parse(doc(String.raw`\documentclass[letterpaper]{article}\geometry{a4paper}`)).paperWarning);
  for(const preamble of [
    String.raw`\documentclass[letterpaper,landscape]{article}`,
    String.raw`\documentclass[letterpaper]{article}\geometry{paperwidth=200mm,paperheight=300mm}`,
    String.raw`\documentclass[letterpaper]{article}\setlength{\paperwidth}{123mm}`,
    String.raw`\documentclass[letterpaper]{article}\newcommand{\changepaper}{\geometry{a4paper}}`,
    String.raw`\documentclass[letterpaper]{custom}`,
  ])assert.equal(parse(doc(preamble)).declaredPaper,undefined,preamble);
  const project=parseTexProject(files({
    "main.tex":doc(String.raw`\documentclass[letterpaper]{article}\usepackage{layout}`),
    "layout.sty":String.raw`\RequirePackage{geometry}\geometry{letterpaper,left=12mm}`,
  }));
  assert.equal(project.declaredPaper,"Letter");
});

test("normal TeX text-mode dashes convert, explicit raw tokens and URLs do not",()=>{
  const source=String.raw`\documentclass{article}
\newcommand{\plainrow}[2]{\textbf{#1}\hfill\textit{#2}\par}
\newcommand{\rawcode}[1]{\texttt{#1}}
\begin{document}
\plainrow{Systems --- engineering}{2020--2024}
\textbf{Bold -- text} and \emph{Italic --- text}\par
\texttt{git --flag --- raw} {\ttfamily literal--identifier} \rawcode{--keep}
\par
\url{https://example.test/path--name?q=x---y\&a=1}
\href{https://example.test/a---b}{Read -- notes}\par
\href{https://example.test/a--b}{https://example.test/a--b}\par
literal -{}- and \textendash{} and \textemdash{} and \string--- and \detokenize{raw--text}
\par
Unknown \external{literal--token}; math $1--2$; URL https://example.test/a---b.
\end{document}`;
  const parsed=parseTexProject(files({"main.tex":source}));
  const text=parsed.nodes.map(node=>node.text).join(" ");
  assert.ok(text.includes("Systems — engineering 2020–2024"));
  assert.ok(text.includes("Bold – text and Italic — text"));
  assert.ok(text.includes("git --flag --- raw literal--identifier --keep"));
  assert.ok(text.includes("literal -- and – and — and --- and raw--text"));
  assert.ok(text.includes("literal--token; math $1--2$; URL https://example.test/a---b."));
  assert.ok(parsed.issues.some(i=>i.message.includes("Unsupported TeX command: plainrow")));
  const links=parsed.nodes.flatMap(node=>node.richText??[]).filter(run=>run.href);
  assert.deepEqual(links.map(r=>[r.text,r.href]),[
    ["https://example.test/path--name?q=x---y&a=1","https://example.test/path--name?q=x---y&a=1"],
    ["Read – notes","https://example.test/a---b"],
    ["https://example.test/a--b","https://example.test/a--b"],
  ]);
});

test("font mapping changes or ambiguous macro redefinitions do not invent dash ligatures",()=>{
  const doc=(preamble:string,body:string)=>preamble+"\\begin{document}"+body+"\\end{document}";
  const result=parseTexProject(files({"main.tex":doc(String.raw`\documentclass{article}\setmainfont[Ligatures=NoTeX]{Inter}`,"Plain -- string --- raw")}));
  assert.equal(result.nodes[0].text,"Plain -- string --- raw");
  assert.ok(result.issues.some(i=>i.message.includes("dash sequences retained literally")));
  const ambiguous=parseTexProject(files({"main.tex":doc(String.raw`\newcommand{\sample}[1]{\textbf{#1}}\def\sample#1{\texttt{#1}}`,String.raw`\sample{literal--value}`)}));
  assert.equal(ambiguous.nodes[0].text,"literal--value");
});

test("unsupported verbatim source remains blocked with raw dash evidence",()=>{
  const result=parseTexProject(files({"main.tex":String.raw`\begin{document}
\verb|cli --option --- raw|
\begin{verbatim}
literal--token
\end{verbatim}
\end{document}`}));
  assert.ok(result.issues.some(i=>i.kind==="missing-content"));
  assert.match(result.nodes.map(n=>n.text).join(" "),/cli --option --- raw literal--token/);
});

test("literal scoped HTML color preserves all linked marked runs, not arbitrary color expressions",()=>{
 const source=String.raw`\documentclass{article}
\usepackage{xcolor,hyperref}
\begin{document}
\href{https://example.test}{\textcolor[HTML]{175B83}{\textbf{Link}}\textcolor[HTML]{000000}{ body}} \textcolor[HTML]{invalid}{plain}
\end{document}`;
 const result=parseTexProject(files({"main.tex":source}));
 const runs=result.nodes[0].richText!;
 assert.equal(result.nodes[0].text,"Link body plain");
 assert.deepEqual(runs.slice(0,2),[
  {text:"Link",href:"https://example.test",color:"#175b83",bold:true},
  {text:" body",href:"https://example.test",color:"#000000"},
 ]);
 assert(!runs.at(-1)?.color);
 const redefined=source.replace("\\begin{document}",String.raw`\renewcommand{\textcolor}[3]{#3}
\begin{document}`);
 assert(!parseTexProject(files({"main.tex":redefined})).nodes.some(n=>n.richText?.some(r=>r.color)));
});
