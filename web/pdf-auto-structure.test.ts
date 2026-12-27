import test from "node:test";
import assert from "node:assert/strict";
import { appendPdfPage, emptyPdfEvidence } from "./pdf-import-evidence.ts";
import { autoStructurePdfImport } from "./pdf-auto-structure.ts";
import { validateExperienceTree } from "../packages/domain/experience.ts";
import { catalog } from "../server/service.ts";

function buildFictionalEmbeddedPdf() {
  const source = emptyPdfEvidence();
  const item = (str: string, x: number, y: number, w: number, sz: number, fontName: string, hasEOL = true) => ({
    str, transform: [sz, 0, 0, sz, x, y], width: w, height: sz, fontName, hasEOL,
  });
  const fonts = new Map([
    ["f1", "ABCDEF+NotoSans-Regular"],
    ["f2", "GHIJKL+SpaceGrotesk-Bold"],
    ["f3", "MNOPQR+NotoSans-Italic"],
  ]);
  const visualRows: Record<string, { text: string; bbox: [number, number, number, number]; start: number; end: number; sizePt: number; faceName: string; color: string }[]> = {};
  const addVis = (id: string, text: string, x: number, yTop: number, w: number, sz: number, face: string, color: string) => {
    visualRows[id] = [{ text, bbox: [x, yTop, x + w, yTop + sz], start: 0, end: text.length, sizePt: sz, faceName: face, color }];
  };
  appendPdfPage(source, {
    number: 1, width: 595.28, height: 841.89, rotation: 0,
    items: [
      item("Avery Sample", 210, 800, 175.28, 24, "f1"),
      item("GitHub · avery@example.test", 200, 776, 195.28, 10.5, "f1"),
      item("Work Experience", 28, 740, 115, 14, "f2"),
      item("Acme Labs", 28, 710, 70, 10.5, "f2"),
      item("Senior Engineer", 28, 694, 95, 10.5, "f2", false),
      item("Jan 2024 – Present", 470, 694, 97, 10.5, "f3", true),
      item("• ", 31, 678, 8, 10.5, "f1", false),
      item("Built distributed billing platform handling traffic across", 40, 678, 527, 10.5, "f1", true),
      item("North America and Europe.", 40, 665, 160, 10.5, "f1", true),
      item("Beta Corp", 28, 638, 65, 10.5, "f2", false),
      item("Jan 2022 – Dec 2023", 465, 638, 102, 10.5, "f3", true),
      item("Software Engineer", 28, 622, 100, 10.5, "f2", true),
      item("• Shipped API gateway.", 31, 606, 140, 10.5, "f1", true),
      item("Skills", 28, 570, 45, 14, "f2"),
      item("Languages", 28, 545, 58, 10.5, "f2", false),
      item("Go, TypeScript, Rust", 125, 545, 110, 10.5, "f1", true),
      item("Databases", 28, 530, 56, 10.5, "f2", false),
      item("PostgreSQL, Redis", 125, 530, 100, 10.5, "f1", true),
      item("Projects", 28, 495, 60, 14, "f2"),
      item("SampleTool", 28, 470, 68, 10.5, "f2", false),
      item("tool.example.test", 480, 470, 87, 10.5, "f1", true),
    ],
    annotations: [
      { subtype: "Link", url: "https://tool.example.test", rect: [479, 468, 568, 482] },
    ],
    fonts,
    convert: (x, y) => [x, 841.89 - y],
  });
  // Attach synthetic embedded visual evidence + rules.
  for (const row of source.evidence.rows) {
    const geom = source.pages[0].rows.find(g => g.sourceId === row.sourceId)!;
    const text = row.runs.map(r => r.text).join("");
    const face = row.observedFont ?? "NotoSans-Regular";
    const color = row.runs.some(r => r.link) ? "#e6664c" : "#000000";
    addVis(row.sourceId, text, geom.bbox[0], geom.bbox[1], geom.bbox[2] - geom.bbox[0], geom.measuredSizePt ?? 10.5, face, color);
  }
  source.visualEvidence = {
    pages: [{
      page: 1, complete: true,
      elements: [
        { kind: "rule", bbox: [28, 105, 567, 105], color: "#000000", strokeWidthPt: 0.4 },
        { kind: "rule", bbox: [28, 275, 567, 275], color: "#000000", strokeWidthPt: 0.4 },
        { kind: "rule", bbox: [28, 350, 567, 350], color: "#000000", strokeWidthPt: 0.4 },
      ],
      verifiedBorderlessLinks: [{ href: "https://tool.example.test", text: "tool.example.test", bbox: [479, 359, 568, 373] }],
    }],
    rows: visualRows,
  };
  return source;
}

test("autoStructurePdfImport produces a valid structured, styled candidate on single-column embedded PDF", () => {
  const source = buildFictionalEmbeddedPdf();
  const result = autoStructurePdfImport(source, { font: "Inter", size: 10, gap: 7, margin: 10, color: "#000000", align: "left", paper: "A4" });
  assert.equal(result.summary.applied, true);
  assert.equal(result.summary.paper, "A4");
  assert.equal(result.summary.bodyFont, "Noto Sans");
  assert.equal(result.summary.emphasisFont, "Space Grotesk");
  assert.equal(result.summary.sections, 3);
  assert.equal(result.summary.employers, 2);
  assert.equal(result.summary.roles, 2);
  assert.equal(result.summary.bullets, 2);
  assert.equal(result.summary.continuations, 1);
  assert.equal(result.summary.dates, 2);
  assert.equal(result.summary.details, 1);
  assert.equal(result.summary.keyValues, 2);
  assert.equal(result.summary.dividers, 3);
  assert.equal(result.summary.borderlessLinks, true);
  assert.equal(result.summary.linkColor, "#e6664c");
  assert.equal(result.children[0].type, "header");
  assert.equal(result.children[0].typography?.align, "center");
  assert.equal(result.children[1].type, "contact");
  assert.equal(result.children[1].typography?.align, "center");
  assert.equal(result.children[2].kind, "experience");
  assert.equal(result.children[2].children?.[1].dates, "Jan 2022 – Dec 2023");
  assert.equal(result.children[3].children?.[0].typography?.tabWidth, 97);
  assert.deepEqual(result.children[4].children?.[0].trailingDetail?.href, "https://tool.example.test");
  validateExperienceTree(result.children);
  assert.equal(catalog.draft_save.inputSchema.safeParse({
    name: "Fictional Auto", folderId: "f", children: result.children, design: result.design,
  }).success, true);
});

test("autoStructurePdfImport strips bullet markers split across multiple runs without shifting emphasis", () => {
  const source = emptyPdfEvidence();
  const item = (str: string, x: number, y: number, w: number, sz: number, fontName: string, hasEOL = true) => ({
    str, transform: [sz, 0, 0, sz, x, y], width: w, height: sz, fontName, hasEOL,
  });
  const fonts = new Map([
    ["f1", "ABCDEF+NotoSans-Regular"],
    ["f2", "GHIJKL+SpaceGrotesk-Bold"],
  ]);
  appendPdfPage(source, {
    number: 1, width: 595.28, height: 841.89, rotation: 0,
    items: [
      item("Avery Sample", 210, 800, 175, 24, "f1"),
      item("Work Experience", 28, 760, 115, 14, "f2"),
      item("Acme Labs", 28, 735, 70, 10.5, "f2"),
      item("Senior Engineer", 28, 718, 95, 10.5, "f2"),
      item("•", 31, 702, 4, 10.5, "f1", false),
      item(" ", 35, 702, 4, 10.5, "f1", false),
      item("Built APIs.", 40, 702, 70, 10.5, "f1", true),
    ],
    annotations: [],
    fonts,
    convert: (x, y) => [x, 841.89 - y],
  });
  const bulletRow = source.evidence.rows.find(r => r.runs.some(run => run.text.includes("Built APIs.")))!;
  const bulletGeom = source.pages[0].rows.find(g => g.sourceId === bulletRow.sourceId)!;
  const visualRows: Record<string, { text: string; bbox: [number, number, number, number]; start: number; end: number; sizePt: number; faceName: string; color: string }[]> = {};
  for (const row of source.evidence.rows) {
    const g = source.pages[0].rows.find(x => x.sourceId === row.sourceId)!;
    const text = row.runs.map(r => r.text).join("");
    if (row.sourceId === bulletRow.sourceId) {
      visualRows[row.sourceId] = [
        { text: "• ", bbox: [31, g.bbox[1], 39, g.bbox[3]], start: 0, end: 2, sizePt: 10.5, faceName: "NotoSans-Regular", color: "#000000" },
        { text: "Built", bbox: [40, g.bbox[1], 68, g.bbox[3]], start: 2, end: 7, sizePt: 10.5, faceName: "SpaceGrotesk-Bold", color: "#000000" },
        { text: " APIs.", bbox: [68, g.bbox[1], 110, g.bbox[3]], start: 7, end: text.length, sizePt: 10.5, faceName: "NotoSans-Regular", color: "#000000" },
      ];
    } else {
      visualRows[row.sourceId] = [{ text, bbox: g.bbox, start: 0, end: text.length, sizePt: g.measuredSizePt ?? 10.5, faceName: row.observedFont ?? "NotoSans-Regular", color: "#000000" }];
    }
  }
  source.visualEvidence = { pages: [{ page: 1, complete: true, elements: [], verifiedBorderlessLinks: [] }], rows: visualRows };
  const result = autoStructurePdfImport(source, { font: "Inter", size: 10, gap: 7, margin: 10, color: "#000000", align: "left", paper: "A4" });
  const bullet = result.children[1]?.children?.[0]?.children?.[0]?.children?.[0]?.children?.[0];
  assert.ok(bullet && bullet.type === "bullet");
  assert.equal(bullet.text, "Built APIs.");
  assert.deepEqual(bullet.richText?.map(r => ({ text: r.text, bold: Boolean(r.bold) })), [
    { text: "Built ", bold: true },
    { text: "APIs.", bold: false },
  ]);
  assert.ok(bulletGeom);
});

test("autoStructurePdfImport sets pageBreakBefore only on early breaks and detects justified bullets", () => {
  const makeTwoPage = (page1LastY: number) => {
    const source = emptyPdfEvidence();
    const item = (str: string, x: number, y: number, w: number, sz: number, fontName: string, hasEOL = true) => ({
      str, transform: [sz, 0, 0, sz, x, y], width: w, height: sz, fontName, hasEOL,
    });
    const fonts = new Map([
      ["f1", "ABCDEF+NotoSans-Regular"],
      ["f2", "GHIJKL+SpaceGrotesk-Bold"],
    ]);
    appendPdfPage(source, {
      number: 1, width: 595.28, height: 841.89, rotation: 0,
      items: [
        item("Jordan Test", 220, 800, 155, 24, "f1"),
        item("Work Experience", 28, 760, 115, 14, "f2"),
        item("Acme Labs", 28, 735, 70, 10.5, "f2"),
        item("Engineer", 28, 718, 60, 10.5, "f2"),
        item("• Built a distributed queue handling millions of jobs reliably across", 31, 702, 536.28, 10.5, "f1"),
        item("multiple regions with strict latency targets.", 40, 688.5, 220, 10.5, "f1"),
        item("Additional experience details on page one.", 28, 841.89 - page1LastY, 220, 10.5, "f1"),
      ],
      annotations: [],
      fonts,
      convert: (x, y) => [x, 841.89 - y],
    });
    appendPdfPage(source, {
      number: 2, width: 595.28, height: 841.89, rotation: 0,
      items: [
        item("Education", 28, 800, 75, 14, "f2"),
        item("B.S. Computer Science at Fictional Institute", 28, 775, 240, 10.5, "f1"),
        item("Relevant coursework in distributed systems and compilers.", 28, 758, 290, 10.5, "f1"),
      ],
      annotations: [],
      fonts,
      convert: (x, y) => [x, 841.89 - y],
    });
    const visualRows: Record<string, { text: string; bbox: [number, number, number, number]; start: number; end: number; sizePt: number; faceName: string; color: string }[]> = {};
    for (const pg of source.pages) {
      for (const g of pg.rows) {
        const r = source.evidence.rows.find(x => x.sourceId === g.sourceId)!;
        const text = r.runs.map(x => x.text).join("");
        visualRows[g.sourceId] = [{ text, bbox: g.bbox, start: 0, end: text.length, sizePt: g.measuredSizePt ?? 10.5, faceName: r.observedFont ?? "NotoSans-Regular", color: "#000000" }];
      }
    }
    source.visualEvidence = {
      pages: [
        { page: 1, complete: true, elements: [{ kind: "rule", bbox: [28, 85, 567.28, 85], color: "#000000", strokeWidthPt: 0.4 }], verifiedBorderlessLinks: [] },
        { page: 2, complete: true, elements: [{ kind: "rule", bbox: [28, 45, 567.28, 45], color: "#000000", strokeWidthPt: 0.4 }], verifiedBorderlessLinks: [] },
      ],
      rows: visualRows,
    };
    return source;
  };

  // Natural overflow: page 1 ends at y=790 (remaining < 120pt) -> NO pageBreakBefore
  const natural = autoStructurePdfImport(makeTwoPage(790), { font: "Inter", size: 10, gap: 7, margin: 10, color: "#000000", align: "left", paper: "A4" });
  const eduNatural = natural.children.find(n => n.type === "section" && n.text === "Education")!;
  assert.equal(eduNatural.pageBreakBefore, undefined);

  // Intentional early break: page 1 ends at y=450 (remaining >= 120pt) -> pageBreakBefore: true
  const early = autoStructurePdfImport(makeTwoPage(450), { font: "Inter", size: 10, gap: 7, margin: 10, color: "#000000", align: "left", paper: "A4" });
  const eduEarly = early.children.find(n => n.type === "section" && n.text === "Education")!;
  assert.equal(eduEarly.pageBreakBefore, true);

  // Multi-line bullet whose non-final line ends flush at contentRight gets align: "justify"
  const findFirstBullet = (nodes: typeof natural.children): (typeof natural.children)[number] | undefined => {
    for (const n of nodes) {
      if (n.type === "bullet") return n;
      if (n.children) {
        const hit = findFirstBullet(n.children);
        if (hit) return hit;
      }
    }
    return undefined;
  };
  const bullet = findFirstBullet(natural.children);
  assert.equal(bullet?.typography?.align, "justify");
});

test("autoStructurePdfImport never fabricates colors or fonts on non-embedded PDFs", () => {
  const source = emptyPdfEvidence();
  const item = (str: string, x: number, y: number, w: number, sz = 10) => ({
    str, transform: [sz, 0, 0, sz, x, y], width: w, height: sz, fontName: "f", hasEOL: true,
  });
  appendPdfPage(source, {
    number: 1, width: 612, height: 792, rotation: 0,
    items: [
      item("Plain Name", 36, 750, 120, 22),
      item("Experience", 36, 708, 80, 13),
      item("Fictional Studio", 36, 680, 90, 10),
      item("Measured text", 36, 630, 80, 10),
    ],
    annotations: [], fonts: new Map(), convert: (x, y) => [x, 792 - y],
  });
  const result = autoStructurePdfImport(source, { font: "Inter", size: 10, gap: 7, margin: 10, color: "#112233", align: "left", paper: "A4" });
  assert.equal(result.design.font, "Inter");
  assert.equal(result.design.color, "#112233");
  assert.equal(result.design.typography?.emphasisFont, undefined);
  assert.equal(result.design.typography?.underlineLinks, undefined);
  assert.equal(result.children.every(n => n.typography?.color === undefined), true);
});
