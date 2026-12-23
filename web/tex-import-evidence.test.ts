import { IMPORT_LIMITS } from "../packages/domain/import-limits.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { prepareTexImport } from "./tex-import-evidence.ts";

const encoder = new TextEncoder();
function loose(text: string, name = "main.tex") {
  const bytes = encoder.encode(text);
  return { name, size: bytes.length, arrayBuffer: async () => bytes.buffer };
}
const doc = (body: string) => "\\begin{document}\n" + body + "\n\\end{document}";

test("missing content blocks staging; explicitly added assets can be retried without inventing dates", async () => {
  const file = loose(doc("\\section{Work}\n\\input{roles}\n\\includegraphics{avatar.png}"));
  assert.equal((await prepareTexImport(file)).evidence, null);
  const result = await prepareTexImport(file, { additionalFiles: new Map([
    ["roles.tex", encoder.encode("\\item See \\href{https://example.com}{portfolio}, 2022–2024")],
  ]) });
  assert.deepEqual(result.evidence?.rows.map((row) => row.kind), ["heading", "bullet"]);
  assert.deepEqual(result.evidence?.rows[1].runs.find((run) => run.link)?.link,
    { href: "https://example.com", evidence: "explicit-source" });
  assert.equal(result.evidence?.rows[1].runs.map((run) => run.text).join(""), "See portfolio, 2022–2024");
  assert.equal("date" in result.evidence!.rows[1], false);
  assert.equal(result.issues[0].kind, "missing-asset");
});
test("aborted reads cannot stage their late output", async () => {
  const controller = new AbortController();
  const expected = loose(doc("Plain text"));
  const file = { ...expected, async arrayBuffer() {
    const bytes = await expected.arrayBuffer();
    controller.abort();
    return bytes;
  } };
  await assert.rejects(prepareTexImport(file, { signal: controller.signal }), /abort/i);
});
test("multiple entry files require explicit selection", async () => {
  const result = await prepareTexImport(loose(doc("Main")), {
    additionalFiles: new Map([["alternate.tex", encoder.encode(doc("Alternative"))]]),
  });
  assert.equal(result.evidence, null);
  assert.deepEqual(result.entries, ["alternate.tex", "main.tex"]);
});
test("overflow refuses staging rather than silently dropping rows", async () => {
  const body = Array.from({ length: IMPORT_LIMITS.rows + 1 }, (_, i) => "Line " + i).join("\n\n");
  await assert.rejects(prepareTexImport(loose(doc(body))), /row limit/);
});

test("missing nested dependency can be mapped from its basename and retried without reselecting the entry",async()=>{
  const {resolveTexRecoveryPath}=await import("./tex-import-evidence.ts");
  const file=loose(doc("\\section{Work}\n\\input{sections/roles}\n\\includegraphics{media/avatar.png}"));
  const incomplete=await prepareTexImport(file);
  assert.equal(incomplete.evidence,null);
  assert.equal(resolveTexRecoveryPath("roles.tex",incomplete.issues),"sections/roles.tex");
  assert.equal(resolveTexRecoveryPath("avatar.png",incomplete.issues),"media/avatar.png");
  const recovered=await prepareTexImport(file,{entry:incomplete.entry,additionalFiles:new Map([
    [resolveTexRecoveryPath("roles.tex",incomplete.issues),encoder.encode("\\item Fictional work")],
    [resolveTexRecoveryPath("avatar.png",incomplete.issues),encoder.encode("synthetic asset")],
  ])});
  assert.equal(recovered.entry,incomplete.entry);
  assert.deepEqual(recovered.evidence?.rows.map(row=>row.runs.map(r=>r.text).join("")),["Work","Fictional work"]);
  assert.equal(recovered.issues.some(i=>i.kind==="missing-content"||i.kind==="missing-asset"),false);
  assert.ok(recovered.issues.some(i=>i.message.includes("photo not automatically applied")));
});

test("ambiguous recovery filename is explicit and additional files cannot overwrite the original",async()=>{
  const {resolveTexRecoveryPath}=await import("./tex-import-evidence.ts");
  const file=loose(doc("\\input{one/roles}\n\\input{two/roles}"));
  const incomplete=await prepareTexImport(file);
  assert.throws(()=>resolveTexRecoveryPath("roles.tex",incomplete.issues),/ambiguous/i);
  assert.equal(resolveTexRecoveryPath("one/roles.tex",incomplete.issues),"one/roles.tex");
  await assert.rejects(prepareTexImport(file,{additionalFiles:new Map([["MAIN.tex",encoder.encode(doc("replacement"))]])}),/duplicate/i);
});

test("cannot stage dynamic TeX or fetch external inputs",async()=>{
  const dynamic=await prepareTexImport(loose(doc(String.raw`\iftrue Secret\else Other\fi`)));
  assert.equal(dynamic.evidence,null);
  assert.ok(dynamic.issues.some(i=>i.kind==="missing-content"&&i.message.includes("Dynamic TeX")));
  await assert.rejects(prepareTexImport(loose(doc(String.raw`\input{https://example.invalid/private.tex}`))),/unsafe/i);
});

test("exact writer dialect retains semantic grouping and separately observed date fields",async()=>{
  const source=String.raw`\documentclass{article}
\newcommand{\ResumeAIHeader}[1]{#1}
\newcommand{\ResumeAIExperienceSection}[1]{#1}
\newcommand{\ResumeAIEmployer}[2]{#1\hfill {#2}}
\newcommand{\ResumeAIRole}[2]{#1\hfill {#2}}
\newcommand{\ResumeAIBullet}[1]{\textbullet{} #1}
\begin{document}
\ResumeAIHeader{Ada Rivera}
\ResumeAIExperienceSection{Experience}
\ResumeAIEmployer{Fictional Studio}{}
\ResumeAIRole{Engineer}{\textit{2020–2024}}
\ResumeAIBullet{Built \textbf{systems} and \href{https://example.test/?a=1\&b=2}{notes}}
\end{document}`;
  const result=await prepareTexImport(loose(source));
  assert.deepEqual(result.evidence?.rows.map(row=>row.kind),["header","experience-heading","employer","role","bullet"]);
  assert.equal(result.evidence?.rows[3].runs.map(r=>r.text).join(""),"Engineer");
  assert.deepEqual(result.evidence?.rows[3].date,{text:"2020–2024",basis:"explicit-field"});
  assert.ok(result.evidence?.rows[4].runs.some(r=>r.link?.href==="https://example.test/?a=1&b=2"));
  const changed=source.replace(String.raw`\newcommand{\ResumeAIRole}[2]{#1\hfill {#2}}`,String.raw`\newcommand{\ResumeAIRole}[2]{#2}`);
  const untrusted=await prepareTexImport(loose(changed));
  assert.equal(untrusted.evidence?.rows.some(row=>row.kind==="role"),false);
  assert.ok(untrusted.issues.some(i=>i.message.includes("Unsupported TeX command: ResumeAIRole")));
});

test("legacy generated source stages all visible content and links; legacy format requires explicit hierarchy review",async()=>{
  const {latex}=await import("../packages/latex/index.ts");
  const {stageImport,importEvidence}=await import("../server/import-evidence.ts");
  const {z}=await import("zod");
  const draft={
    design:{font:"Inter",size:10,gap:7,margin:10,color:"#982020",align:"left",paper:"A4"} as const,
    children:[
      {id:"header",type:"header",text:"Carmen Rivera"},
      {id:"experience",type:"section",kind:"experience",text:"Experience",children:[
        {id:"company",type:"experience",text:"Fictional Studio",children:[
          {id:"role",type:"role",text:"Platform engineer",dates:"2020–2024",children:[
            {id:"list",type:"list",text:"",children:[
              {id:"bullet",type:"bullet",text:"Built 35% & more; see website and notes.",richText:[
                {text:"Built 35% & more",bold:true,italic:true},{text:"; see "},
                {text:"website",href:"https://example.test/?q=x%20y&z=2"},{text:" and "},
                {text:"notes",href:"https://example.test/?a=1&b=2#details",underline:true},{text:"."},
              ]},
            ]},
          ]},
        ]},
      ]},
    ] as import("../packages/domain/types.ts").ResumeNode[],
  };
  const bytes=new TextEncoder().encode(latex(draft));
  const staged=await prepareTexImport({name:"generated.tex",size:bytes.length,arrayBuffer:async()=>bytes.buffer});
  const evidence=z.strictObject(importEvidence).parse(staged.evidence);
  // Legacy export_latex source has no semantic section/role macros; do not guess.
  assert.deepEqual(evidence.rows.map(row=>row.kind),["paragraph","paragraph","paragraph","paragraph","bullet"]);
  const tree=stageImport(evidence).children;
  assert.deepEqual(tree.slice(0,4).map(node=>node.text),["Carmen Rivera","Experience","Fictional Studio","Platform engineer 2020–2024"]);
  assert.equal(tree[3].dates,undefined);
  assert.equal(tree[4].type,"list");
  const bullet=tree[4].children![0];
  assert.equal(bullet.text,"Built 35% & more; see website and notes.");
  assert.ok(bullet.richText?.some(run=>run.bold&&run.italic&&run.text==="Built 35% & more"));
  assert.deepEqual(bullet.richText?.filter(run=>run.href).map(run=>run.href),
    ["https://example.test/?q=x%20y&z=2","https://example.test/?a=1&b=2#details"]);
  assert.ok(staged.issues.some(issue=>issue.message.includes("review hierarchy and layout")));
});

test("generated portable ZIP stages a connected experience tree with explicit dates and complete links",async()=>{
  const {latexZip}=await import("../packages/latex/index.ts");
  const {stageImport,importEvidence}=await import("../server/import-evidence.ts");
  const {z}=await import("zod");
  const draft={
    design:{font:"Inter",size:10,gap:7,margin:10,color:"#982020",align:"left",paper:"A4"} as const,
    children:[
      {id:"header",type:"header",text:"Carmen Rivera"},
      {id:"experience",type:"section",kind:"experience",text:"Experience",children:[
        {id:"company",type:"experience",text:"Fictional Studio",children:[
          {id:"role",type:"role",text:"Platform engineer",dates:"2020–2024",children:[
            {id:"list",type:"list",text:"",children:[
              {id:"bullet",type:"bullet",text:"Built 35% & more; see website and notes.",richText:[
                {text:"Built 35% & more",bold:true,italic:true},{text:"; see "},
                {text:"website",href:"https://example.test/?q=x%20y&z=2"},{text:" and "},
                {text:"notes",href:"https://example.test/?a=1&b=2#details",underline:true},{text:"."},
              ]},
            ]},
          ]},
        ]},
      ]},
    ] as import("../packages/domain/types.ts").ResumeNode[],
  };
  const bytes=latexZip(draft);
  const staged=await prepareTexImport({name:"generated.zip",size:bytes.length,arrayBuffer:async()=>bytes.buffer});
  const evidence=z.strictObject(importEvidence).parse(staged.evidence);
  assert.deepEqual(evidence.rows.map(row=>row.kind),["header","experience-heading","employer","role","bullet"]);
  assert.deepEqual(evidence.rows[3].date,{text:"2020–2024",basis:"explicit-field"});
  const tree=stageImport(evidence).children;
  const section=tree[1], employer=section.children![0], role=employer.children![0], list=role.children![0], bullet=list.children![0];
  assert.deepEqual([section.kind,employer.type,role.type,list.type,bullet.type],["experience","experience","role","list","bullet"]);
  assert.equal(role.text,"Platform engineer");assert.equal(role.dates,"2020–2024");
  assert.equal(bullet.text,"Built 35% & more; see website and notes.");
  assert.ok(bullet.richText?.some(run=>run.bold&&run.italic&&run.text==="Built 35% & more"));
  assert.deepEqual(bullet.richText?.filter(run=>run.href).map(run=>run.href),
    ["https://example.test/?q=x%20y&z=2","https://example.test/?a=1&b=2#details"]);
  assert.ok(staged.issues.some(issue=>issue.message.includes("review hierarchy and layout")));
});

test("missing macro-generated content and unclosed list block staging with exact source line",async()=>{
  const macro=await prepareTexImport(loose(String.raw`\newcommand{\company}{Fictional Hidden Employer}
\begin{document}
Visible text
\company
\end{document}`));
  assert.equal(macro.evidence,null);
  assert.ok(macro.issues.some(i=>i.file==="main.tex"&&i.line===4&&i.kind==="missing-content"&&i.message.includes("company")));
  const open=await prepareTexImport(loose(doc(String.raw`\section{Experience}
\begin{itemize}
\item Visible text`)));
  assert.equal(open.evidence,null);
  assert.ok(open.issues.some(i=>i.file==="main.tex"&&i.line===3&&i.kind==="missing-content"&&i.message.includes("Unclosed")));
});

test("literal font switches are cosmetic and found graphic remains an explicit omission",async()=>{
  const result=await prepareTexImport(loose(String.raw`\documentclass{article}
\newfontfamily\displayfont{Raleway}
\begin{document}
{\displayfont Visible text}
\includegraphics{avatar.png}
\end{document}`),{additionalFiles:new Map([["avatar.png",encoder.encode("dummy image bytes")]])});
  assert.ok(result.evidence);
  assert.ok(result.issues.some(i=>i.fontMatch==="Raleway"));
  assert.ok(result.issues.some(i=>i.path==="avatar.png"&&i.message.includes("photo not automatically applied")));
});

 test("dense TeX adapter retains all rows at shared bound",async()=>{
 const body=Array.from({length:IMPORT_LIMITS.rows},(_,i)=>"Fictional row "+i).join("\n\n");
 const result=await prepareTexImport(loose(doc(body)));
 assert.equal(result.evidence?.rows.length,IMPORT_LIMITS.rows);
 assert.equal(result.evidence?.rows.at(-1)?.runs[0].text,"Fictional row "+(IMPORT_LIMITS.rows-1));
 });
