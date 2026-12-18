import test from "node:test";
import assert from "node:assert/strict";
import { importTemplate, latex } from "./index.mjs";
import { presets, seed } from "../../server/seed.mjs";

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
