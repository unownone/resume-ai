import assert from "node:assert/strict";
import test from "node:test";
import { resolvePageMargins } from "../packages/domain/page-design.ts";
import { latex, importTemplate } from "../packages/latex/index.ts";
import { catalog } from "../server/service.ts";

const design = { font: "Inter", size: 10, gap: 7, margin: 16, align: "left", color: "#884444", paper: "A4" };
const children = [{ id: "design-header", type: "header", text: "Avery Example" }];
const overrides = { ...design, nameSize: 24.79, marginTop: 7.5, marginRight: 12.75, marginLeft: 0 };

test("margin overrides fall back independently and preserve zero", () => {
  assert.deepEqual(resolvePageMargins(design), [16, 16, 16, 16]);
  assert.deepEqual(resolvePageMargins(overrides), [7.5, 12.75, 16, 0]);
});

test("MCP design contract accepts fractional controls and rejects impossible values", () => {
  const schema = catalog.draft_save.inputSchema;
  const body = { name: "Synthetic", folderId: "design-folder", children };
  assert.deepEqual(schema.parse({ ...body, design: overrides }).design, overrides);
  for (const invalid of [{ nameSize: 60.01 }, { marginLeft: -0.01 }, { marginTop: 60.01 }]) {
    assert.equal(schema.safeParse({ ...body, design: { ...overrides, ...invalid } }).success, false);
  }
});

test("LaTeX design interchange retains exact controls and legacy symmetric margins", () => {
  const source = latex({ design: overrides, children });
  assert.deepEqual(importTemplate(source), overrides);
  assert.match(source, /top=7\.5mm,right=12\.75mm,bottom=16mm,left=0mm/u);
  assert.match(source, /\\fontsize\{24\.79bp\}/u);
  assert.match(latex({ design, children }), /a4paper,margin=16mm/u);
});

test("semantic date typography round-trips fractional values and an explicit upright style", () => {
  const style = { ...design, typography: { date: { size: 10.91, italic: false } } };
  const role = { id: "design-role", type: "role", text: "Fictional Engineer", dates: "2020–2025" };
  const input = { name: "Synthetic", folderId: "design-folder", children: [role], design: style };
  assert.deepEqual(catalog.draft_save.inputSchema.parse(input).design, style);
  const exportSource = latex({ design: style, children: [role] });
  assert.deepEqual(importTemplate(exportSource), style);
  assert.match(exportSource, /Fictional Engineer\\hfill \{\\fontseries\{m\}\\fontshape\{n\}\\fontsize\{10\.91bp\}[^\n]+2020–2025/u);
  const bad = { ...style, typography: { date: { size: 10.91, font: "Unresolved token" } } };
  assert.equal(catalog.draft_save.inputSchema.safeParse({ ...input, design: bad }).success, false);
});

test("a valid date family round-trips independently of the role title font", () => {
  const style = { ...design, typography: { date: { font: "Noto Sans", size: 10.91, italic: true } } };
  const role = {
    id: "split-family", type: "role", text: "Fictional Engineer", dates: "2020–2025",
    typography: { font: "Space Grotesk" },
  };
  const input = { name: "Synthetic", folderId: "design-folder", children: [role], design: style };
  assert.deepEqual(catalog.draft_save.inputSchema.parse(input).design, style);
  const exportSource = latex({ design: style, children: [role] });
  assert.deepEqual(importTemplate(exportSource), style);
  assert.match(exportSource, /Inter, Noto Sans, Space Grotesk/u);
  assert.match(exportSource, /\\fontspec\{Space Grotesk\}[^\n]+\n[^\n]+\nFictional Engineer/u);
  assert.match(exportSource, /\\hfill \{\\fontspec\{Noto Sans\}\\fontseries\{m\}\\fontshape\{it\}/u);
});


test("LaTeX keeps canonical employer and legacy subtitle dates separate without splitting project text", () => {
  const source = latex({ design, children: [
    { id: "company", type: "experience", text: "Example Employer", dates: "2024–Present" },
    { id: "older", type: "subtitle", text: "Earlier Employer | Apr 2018 – Jul 2020" },
    { id: "project", type: "subtitle", text: "Example Project | Documentation" },
  ] });
  assert.match(source, /Example Employer\\hfill [^\n]+2024–Present/u);
  assert.match(source, /Earlier Employer\\hfill [^\n]+Apr 2018 – Jul 2020/u);
  assert.match(source, /Example Project \| Documentation/u);
});
