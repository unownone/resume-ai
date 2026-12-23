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
