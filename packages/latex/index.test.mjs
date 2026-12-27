import test from "node:test";
import assert from "node:assert/strict";
import { importTemplate, latex } from "./index.ts";
import { presets, seed } from "../../server/seed.ts";

test("all preset designs round-trip via the first line only", () => {
  for (const { design } of presets) {
    const tex = latex({ design, children: [] });
    assert.deepEqual(importTemplate(tex), design);
    const header = tex.split("\n")[0];
    assert.deepEqual(importTemplate(header + "\r\n\\input{ignored}"), design);
    assert.ok(tex.includes("\\setmainfont{" + design.font + "}"));
  }
});

test("export escapes special characters, strips private fields and omits hidden subtrees", () => {
  const draft = seed(true).drafts[0];
  draft.children[0].text = String.raw`Zoë $50 & 25% #1_a {ok} ~ ^^5cinput \input{secret}`;
  draft.children[0].factId = "PRIVATE";
  draft.children[1].hidden = true;
  draft.children[1].children[0].text = "PRIVATE";
  const tex = latex(draft);
  assert.ok(tex.includes(String.raw`Zoë \$50 \& 25\% \#1\_a \{ok\}`));
  assert.ok(tex.includes(String.raw`\textbackslash{}input\{secret\}`));
  assert.doesNotMatch(tex, /PRIVATE|\\input|\^\^|Profile/);
});

test("inherits section fonts and supports Letter, block overrides and role dates", () => {
  const draft = seed(true).drafts[0];
  draft.design.paper = "Letter";
  draft.children[2].style = { font: "Inter" };
  draft.children[2].children[0].style = { color: "#123456" };
  const tex = latex(draft);
  assert.match(tex, /letterpaper,margin=16mm/);
  assert.match(
    tex,
    /\\fontspec\{Inter\}[^}]+\}.*\n.*123456.*\nSenior.*\\hfill/,
  );
  assert.deepEqual(importTemplate(tex), draft.design);
});

test("rejects missing metadata, malformed or unknown fields and unsafe design inputs", () => {
  const draft = seed(true).drafts[0];
  const header = "% resume-ai/design-v1 ";
  for (const text of [
    "\\documentclass{article}",
    header + "{bad}",
    header + "x".repeat(1100),
  ]) {
    assert.throws(() => importTemplate(text));
  }
  for (const values of [
    { font: "Inter}\\input{file" },
    { color: "#000000}" },
    { size: 200 },
    { margin: 1 },
    { paper: "Legal" },
    { command: "bad" },
  ]) {
    const design = { ...draft.design, ...values };
    assert.throws(() => importTemplate(header + JSON.stringify(design)));
    assert.throws(() => latex({ ...draft, design }));
  }
  draft.children[0].style = { font: "Inter}\\input{file" };
  assert.throws(() => latex(draft));
});

test("native TeX has editable literal run and independent date colors, and rejects arbitrary color tokens",()=>{
 const draft=seed(true).drafts[0];
 draft.design.typography={date:{color:"#123456"}};
 draft.children=[{id:"role",type:"role",text:"W linked",dates:"2022–2024",richText:[
  {text:"W ",color:"#111111"},
  {text:"linked",href:"https://example.test",color:"#ab1234",bold:true}
 ]}];
 const tex=latex(draft);
 assert.match(tex,/\\textcolor\[HTML\]\{111111\}\{W \}/);
 assert.match(tex,/\\href\{https:\/\/example.test\}\{\\textcolor\[HTML\]\{AB1234\}\{\\textbf\{linked\}\}\}/);
 assert.match(tex,/\\color\[HTML\]\{123456\}2022–2024/);
 assert.deepEqual(importTemplate(tex).typography,draft.design.typography);
});

test("native TeX divider is a local non-inherited editable normal-flow rule",async()=>{
 const {latexZip}=await import("./index.ts");
 const {readTexZip,parseTexProject}=await import("./project-import.ts");
 const draft=seed(true).drafts[0];
 draft.children=[
  {id:"head",type:"section",text:"Experience",dividerAfter:{color:"#123456",widthPt:.53,gapPt:2.75},children:[
   {id:"body",type:"paragraph",text:"Built services."}
  ]},
  {id:"hidden",type:"paragraph",text:"hidden",hidden:true,dividerAfter:{color:"#000011",widthPt:1,gapPt:2}},
  {id:"invalid",type:"role",text:"Role",dates:"2020–2022",dividerAfter:{color:"#332211",widthPt:1,gapPt:2}},
 ];
 const source=latex(draft);
 assert.match(source,/Experience\\par\}\n\\nopagebreak\[4\]\n\\vspace\{2\.75bp\}\{\\color\[HTML\]\{123456\}\\hrule height 0\.53bp\}/u);
 assert.equal((source.match(/\\hrule height 0\.53bp/g)||[]).length,1);
 assert.doesNotMatch(source,/000011|332211|hidden/);
 const files=await readTexZip(latexZip(draft)),imported=parseTexProject(files);
 const flatten=nodes=>nodes.flatMap(node=>[node.text,...flatten(node.children??[])]);
 assert.deepEqual(flatten(imported.nodes),["Experience","Built services.","Role"]);
});

test("native colored run boundaries preserve source interword space inside existing style/link scope",async()=>{
 const {latexZip}=await import("./index.ts");
 const {readTexZip,parseTexProject}=await import("./project-import.ts");
 const draft=seed(true).drafts[0];
 const href="https://example.test/projects?view=all&lang=en";
 draft.children=[
  {id:"contact",type:"paragraph",text:"Project portfolio Example City",richText:[
   {text:"Project portfolio",href,color:"#175b83"},
   {text:" Example City",color:"#000000"},
  ]},
  {id:"project",type:"paragraph",text:"Replay Lab — Demonstration",richText:[
   {text:"Replay Lab",href,color:"#175b83"},
   {text:" — Demonstration",color:"#000000",bold:true},
  ]},
  {id:"none",type:"paragraph",text:"JoinedWord already spaced",richText:[
   {text:"Joined",href,color:"#175b83"},
   {text:"Word ",color:"#000000"},
   {text:"already spaced",color:"#175b83"}
  ]},
 ];
 const zip=await readTexZip(latexZip(draft)),tex=new TextDecoder().decode(zip.get("main.tex"));
 assert.match(tex,/\\textcolor\[HTML\]\{000000\}\{\\ Example City\}/u);
 assert.match(tex,/\\textcolor\[HTML\]\{000000\}\{\\textbf\{\\ — Demonstration\}\}/u);
 assert.match(tex,/\\textcolor\[HTML\]\{000000\}\{Word \}/u);
 assert.doesNotMatch(tex,/\\textcolor\[HTML\]\{000000\}\{\\ Word/u);
 const imported=parseTexProject(zip);
 assert.deepEqual(imported.nodes.map(n=>n.text),draft.children.map(n=>n.text));
 for(const [i,node] of imported.nodes.entries()){
  assert.deepEqual(node.richText,draft.children[i].richText);
 }
});

test("native TeX emits exact scoped physical inline sizes and round-trips mixed linked marks without shrinking rows",async()=>{
 const {latexZip}=await import("./index.ts"),{readTexZip,parseTexProject}=await import("./project-import.ts");
 const draft=seed(true).drafts[0];
 const href="https://example.test/a?x=1&y=2",runs=[
   {text:"Label",sizePt:13.7,bold:true,color:"#175b83",href},
   {text:" smaller",sizePt:8.962,italic:true,color:"#000000",href},
   {text:" plain body"}
 ];
 draft.children=[{id:"p",type:"paragraph",text:runs.map(r=>r.text).join(""),typography:{size:10,lineHeight:1.2},richText:runs}];
 const files=await readTexZip(latexZip(draft)),source=new TextDecoder().decode(files.get("main.tex"));
 assert.match(source,/\\ResumeAIRunSize\{13\.7bp\}\{\\textcolor\[HTML\]\{175B83\}\{\\textbf\{Label\}\}\}/);
 assert.match(source,/\\ResumeAIRunSize\{8\.962bp\}\{\\textcolor\[HTML\]\{000000\}\{\\textit\{\\ smaller\}\}\}/);
 assert.match(source,/\\fontsize\{10bp\}\{12bp\}\\selectfont/);
 assert.doesNotMatch(source,/\\rule\[-[\d.]+bp\]\{0bp\}/,"mixed sizes use native glyph line boxes");
 assert.deepEqual(parseTexProject(files).nodes[0].richText,runs);
 const changed=source.replace("\\fontsize{#1}{\\baselineskip}","\\fontsize{12bp}{\\baselineskip}");
 assert(parseTexProject(new Map([["main.tex",new TextEncoder().encode(changed)]])).issues.some(i=>i.kind==="missing-content"&&i.message.includes("Unverified inline-size")));
 const invalid=source.replace("\\ResumeAIRunSize{13.7bp}","\\ResumeAIRunSize{99bp}");
 assert.throws(()=>parseTexProject(new Map([["main.tex",new TextEncoder().encode(invalid)]])),/Invalid reviewed inline text size/);
});

test("native TeX independent detail uses actual font, physical size, color and shape; plain detail reimports semantically, styled link retains all visible evidence",async()=>{
 const {latexZip}=await import("./index.ts"),{readTexZip,parseTexProject}=await import("./project-import.ts");
 const {prepareTexImport}=await import("../../web/tex-import-evidence.ts");
 const {stageImport}=await import("../../server/import-evidence.ts");
 const {portableReferencedWeights}=await import("./portable-fonts.ts");
 const draft=seed(true).drafts[0];
 draft.design.typography={date:{font:"Noto Sans",size:7,color:"#111111",italic:true}};
 draft.children=[
  {id:"p",type:"paragraph",text:"Training",typography:{font:"Inter",size:10,weight:400},trailingDetail:{text:"2022",href:"https://example.test/cert",typography:{font:"Raleway",size:13.7,weight:700,italic:false,color:"#000000"}}},
  {id:"plain",type:"paragraph",text:"Other record",trailingDetail:{text:"2024"}},
 ];
 const raw=latex(draft);
 assert.match(raw,/Training\\hfill \{\\fontspec\{Raleway\}\\fontseries\{b\}\\fontshape\{n\}\\selectfont \\href\{https:\/\/example.test\/cert\}\{\\ResumeAIRunSize\{13\.7bp\}\{\\textcolor\[HTML\]\{000000\}\{2022\}\}\}\}/u);
 assert.match(raw,/Other record\\hfill \{2024\}/u);
 assert(portableReferencedWeights(draft).get("Raleway")?.has(700));
 assert(!portableReferencedWeights(draft).has("Noto Sans"),"unused separate role date font must not be bundled");
 const zip=latexZip(draft),files=await readTexZip(zip),parsed=parseTexProject(files);
 assert.equal(parsed.nodes[0].text,"Training 2022");
 assert(parsed.nodes[0].richText?.some(r=>r.href==="https://example.test/cert"&&r.sizePt===13.7&&r.color==="#000000"));
 assert(parsed.issues.some(i=>i.message.includes("Trailing detail layout or typography requires review")));
 assert.deepEqual(parsed.nodes[1].trailingDetail,{text:"2024"});
 const review=await prepareTexImport(new File([zip],"editable.zip"));assert(review.evidence);
 assert.equal(review.evidence.rows[1].detail?.text,"2024");
 assert.equal(stageImport(review.evidence).children[1].trailingDetail?.text,"2024");
 const tampered=new TextDecoder().decode(files.get("main.tex")).replace("\\newcommand{\\ResumeAIPlainTrailingDetail}[2]{#1\\hfill {#2}}","\\newcommand{\\ResumeAIPlainTrailingDetail}[2]{#1}");
 assert(parseTexProject(new Map([["main.tex",new TextEncoder().encode(tampered)]])).issues.some(i=>i.kind==="missing-content"&&i.message.includes("Unverified trailing-detail")));
});

test("native TeX preserves independently reviewed lexical fixed spaces without changing adjacent links",async()=>{
 const {latexZip}=await import("./index.ts"),{readTexZip,parseTexProject}=await import("./project-import.ts");
 const draft=seed(true).drafts[0],runs=[{text:"Contact",href:"https://example.test/contact"},{text:" ",spacePt:9.963},{text:"Portfolio",href:"https://example.test/portfolio",bold:true},{text:" ",spacePt:19.925},{text:"Location"}];
 draft.children=[{id:"p",type:"paragraph",text:runs.map(r=>r.text).join(""),richText:runs}];
 const files=await readTexZip(latexZip(draft)),source=new TextDecoder().decode(files.get("main.tex"));
 assert.match(source,/\\ResumeAIRunSpace\{9\.963bp\}/);
 assert.match(source,/\\ResumeAIRunSpace\{19\.925bp\}/);
 assert.deepEqual(parseTexProject(files).nodes[0].richText,runs);
 const changed=source.replace("\\hskip #1\\relax","\\hskip 1bp\\relax");
 const fallback=parseTexProject(new Map([["main.tex",new TextEncoder().encode(changed)]]));
 assert.equal(fallback.nodes[0].text,draft.children[0].text);
 assert(fallback.issues.some(i=>i.message.includes("Unverified inline-space")));
 assert(!fallback.nodes[0].richText.some(r=>r.spacePt!==undefined));
 const invalid=source.replace("\\ResumeAIRunSpace{9.963bp}","\\ResumeAIRunSpace{999bp}");
 assert.throws(()=>parseTexProject(new Map([["main.tex",new TextEncoder().encode(invalid)]])),/Invalid reviewed inline space width/);
});

test("native TeX groups a reviewed fixed lexical spacer inside one editable hyperlink",async()=>{
 const {latexZip}=await import("./index.ts"),{readTexZip,parseTexProject}=await import("./project-import.ts");
 const draft=seed(true).drafts[0],href="https://example.test/path?x=1&y=2",runs=[{text:"Visit",href,bold:true},{text:" ",href,spacePt:4.125},{text:"Portfolio",href,color:"#175b83"},{text:" today"}];
 draft.children=[{id:"p",type:"paragraph",text:runs.map(r=>r.text).join(""),richText:runs}];
 const files=await readTexZip(latexZip(draft)),source=new TextDecoder().decode(files.get("main.tex"));
 assert.equal((source.match(/\\href\{/g)||[]).length,1);
 assert.match(source,/\\href\{[^}]+\}\{\\textbf\{Visit\}\\ResumeAIRunSpace\{4\.125bp\}\\textcolor\[HTML\]\{175B83\}\{Portfolio\}\}/);
 assert.deepEqual(parseTexProject(files).nodes[0].richText,runs);
 const standalone=source.replace("\\textbf{Visit}\\ResumeAIRunSpace{4.125bp}\\textcolor[HTML]{175B83}{Portfolio}","\\ResumeAIRunSpace{4.125bp}X");
 assert(!parseTexProject(new Map([["main.tex",new TextEncoder().encode(standalone)]])).nodes[0].richText.some(r=>r.spacePt!==undefined));
});

test("direct nonportable TeX trailing detail remains an ordinary native right-aligned linked value",()=>{
 const draft=seed(true).drafts[0];
 draft.children=[{id:"p",type:"paragraph",text:"Training",richText:[{text:"Training",href:"https://example.test/training"}],trailingDetail:{text:"Certificate",href:"https://example.test/cert"}}];
 const value=latex(draft);
 assert.match(value,/\\href\{https:\/\/example.test\/training\}\{Training\}\\hfill \{\\href\{https:\/\/example.test\/cert\}\{Certificate\}\}/);
 assert.doesNotMatch(value,/ResumeAIStyledTrailingDetail/);
});

test("explicit zero tracking suppresses the heading default without mutating the next scoped native row",async()=>{
 const {latexZip}=await import("./index.ts"),{readTexZip}=await import("./project-import.ts");
 const draft=seed(true).drafts[0];
 draft.children=[{id:"first",type:"section",text:"Tracked heading",typography:{font:"Inter",size:12,letterSpacing:.24}},
 {id:"second",type:"section",text:"Untracked heading",typography:{font:"Inter",size:12,letterSpacing:0}},
 {id:"third",type:"section",text:"Default heading",typography:{font:"Inter",size:12}}];
 const source=new TextDecoder().decode((await readTexZip(latexZip(draft))).get("main.tex"));
 const body=source.split("\\begin{document}")[1];
 assert.match(body,/\\addfontfeatures\{LetterSpace=2\}/);
 assert.match(body,/\\addfontfeatures\{LetterSpace=-2\}/);
 assert.doesNotMatch(body,/\\addfontfeatures\{LetterSpace=0\}/);
 const beforeUntracked=body.slice(body.indexOf("Tracked heading"),body.indexOf("Untracked heading"));
 assert.match(beforeUntracked,/\\par\}/);
 assert.doesNotMatch(beforeUntracked,/\\addfontfeatures\{LetterSpace=/);
});

test("portable TeX combines a verified root inline heading in editable native flow with independent scoped styling and a divider",async()=>{
 const {latexZip}=await import("./index.ts"),{readTexZip}=await import("./project-import.ts");
 const draft=seed(true).drafts[0];
 draft.children=[
  {id:"p",type:"section",text:"Prior",children:[{id:"body",type:"paragraph",text:"Ends here.",typography:{size:10,color:"#000000"}}]},
  {id:"heading",type:"section",text:"Next heading",inlineAfter:"body",typography:{spaceBefore:0,font:"Raleway",size:12,weight:700,color:"#175b83",letterSpacing:0},dividerAfter:{color:"#175b83",widthPt:.5,gapPt:1},children:[{id:"child",type:"paragraph",text:"Continued child."}]}
 ];
 const files=await readTexZip(latexZip(draft)),source=new TextDecoder().decode(files.get("main.tex"));
 assert.match(source,/Ends here\.\\ResumeAIInlineHeading\{[^\n]*\\fontsize\{12bp\}[^\n]*\\color\[HTML\]\{175b83\}[^\n]*Next heading\}\\par\}/);
 assert.equal((source.match(/Next heading/g)||[]).length,1);
 assert.match(source,/Next heading\}\\par\}\n\\nopagebreak\[4\]\n\\vspace\{1bp\}\{\\color\[HTML\]\{175b83\}\\hrule height 0\.5bp\}/);
 assert.match(source,/Continued child\./);
 draft.children[0].children[0].typography.align="justify";
 draft.children[1].typography.align="left";
 const justified=new TextDecoder().decode((await readTexZip(latexZip(draft))).get("main.tex"));
 const justifiedRow=justified.match(/\{[^\n]+\n[^\n]*\nEnds here\.[^\n]*Next heading\}\\par\}/u)?.[0];
 assert(justifiedRow);
 assert.doesNotMatch(justifiedRow,/\\raggedright|\\raggedleft|\\centering|\\hfill|\\parfillskip/);
 draft.children[1].inlineAfter="absent";
 const fallback=new TextDecoder().decode((await readTexZip(latexZip(draft))).get("main.tex"));
 assert.doesNotMatch(fallback,/ResumeAIInlineHeading/);
 assert.match(fallback,/\\ResumeAISection\{Next heading\}/);
});

test("LaTeX exports tabWidth makebox, emphasisFont with bfseries fallback, borderless hyperref, and bundles emphasisFont", async () => {
  const { latexZip } = await import("./index.ts");
  const { portableReferencedFamilies } = await import("./portable-fonts.ts");
  const { readTexZip } = await import("./project-import.ts");
  const draft = {
    design: {
      font: "Noto Sans", size: 10.5, gap: 5, margin: 10, color: "#d05a42", align: "left", paper: "A4",
      typography: { emphasisFont: "Space Grotesk", underlineLinks: false },
    },
    children: [
      { id: "hdr", type: "header", text: "Casey Example", typography: { align: "center", size: 24, color: "#000000" } },
      { id: "cnt", type: "contact", text: "casey@example.test", typography: { align: "center", size: 10.5, color: "#000000" }, richText: [{ text: "casey@example.test", href: "mailto:casey@example.test", color: "#d05a42" }] },
      { id: "emp", type: "experience", text: "Northwind Fictional", dates: "2022–2025", typography: { font: "Noto Sans", size: 10.5, color: "#000000" } },
      { id: "kv", type: "paragraph", text: "Languages\tTypeScript, Go", typography: { font: "Noto Sans", size: 10.5, tabWidth: 97, color: "#000000" }, richText: [{ text: "Languages", bold: true }, { text: "\tTypeScript, Go" }] },
      { id: "proj", type: "paragraph", text: "Toolkit", trailingDetail: { text: "toolkit.example.test", href: "https://toolkit.example.test", typography: { font: "Noto Sans", size: 10.5, color: "#d05a42" } } },
    ],
  };
  assert.deepEqual(portableReferencedFamilies(draft), ["Noto Sans", "Space Grotesk"]);
  const plainTex = latex(draft);
  assert.match(plainTex, /\\makebox\[97bp\]\[l\]\{\{\\fontspec\{Space Grotesk\}\\bfseries Languages\}\}TypeScript, Go/);
  assert.match(plainTex, /Northwind Fictional\\hfill \{.*2022–2025\}/);
  assert.match(plainTex, /\\href\{https:\/\/toolkit\.example\.test\}\{\\ResumeAIRunSize\{10\.5bp\}\{\\textcolor\[HTML\]\{D05A42\}\{toolkit\.example\.test\}\}\}/);
  const zipFiles = await readTexZip(latexZip(draft));
  const portableTex = new TextDecoder().decode(zipFiles.get("main.tex"));
  assert.match(portableTex, /pdfborder=\{0 0 0\}/);
  assert.match(portableTex, /\\makebox\[97bp\]\[l\]\{\{\\ResumeAIFace/);
  assert.match(portableTex, /\\ResumeAIEmployer\{Northwind Fictional\}\{/);
  // Multi-line tab text must skip makebox safely
  const multiLine = { ...draft, children: [{ id: "m", type: "paragraph", text: "A\tB\nC", typography: { tabWidth: 97 } }] };
  assert.doesNotMatch(latex(multiLine), /\\makebox\[97bp\]/);
});

