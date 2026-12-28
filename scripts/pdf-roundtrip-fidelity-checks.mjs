// 100% fictional end-to-end PDF import -> preview -> save -> export (PDF, DOCX, LaTeX ZIP) roundtrip checks.
// Generates synthetic PDFs at runtime in a temporary directory and deletes all temp files on exit.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright-core";
import { woffToTrueType } from "../packages/latex/portable-fonts.ts";
import { readTexZip } from "../packages/latex/project-import.ts";
import { openImportDetails, openImportReview } from "./workspace-import-ui.mjs";

const origin = new URL(process.env.BASE_URL || "http://127.0.0.1:5253");
assert(["127.0.0.1", "localhost", "[::1]"].includes(origin.hostname));

const api = async (key, body) => {
  const response = await fetch(new URL("/api/" + key, origin), {
    method: "POST",
    headers: { Authorization: "Bearer dev", Origin: origin.origin, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await response.json();
  assert(response.ok, `${key}: ${JSON.stringify(data)}`);
  return data;
};

function buildPlainHelveticaPdf() {
  const stream = [
    "BT /F1 22 Tf 36 750 Td (Plain Sample) Tj ET",
    "BT /F1 13 Tf 36 708 Td (Experience) Tj ET",
    "BT /F1 10 Tf 36 680 Td (Sample Studio) Tj ET",
    "BT /F1 11 Tf 36 658 Td (Engineer) Tj ET",
    "BT /F1 9 Tf 510 658 Td (2021-2024) Tj ET",
    "0.8 0 0 rg BT /F1 10 Tf 36 630 Td (Unembedded colored line) Tj ET 0 g",
    "BT /F1 10 Tf 36 610 Td (Sample body sentence.) Tj ET",
  ].join("\n");
  const content = `<< /Length ${Buffer.byteLength(stream, "latin1")} >>\nstream\n${stream}\nendstream`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    content,
  ];
  let out = "%PDF-1.4\n";
  const offsets = [];
  for (const [i, object] of objects.entries()) {
    offsets.push(Buffer.byteLength(out, "latin1"));
    out += `${i + 1} 0 obj\n${object}\nendobj\n`;
  }
  const xref = Buffer.byteLength(out, "latin1");
  out +=
    `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n` +
    offsets.map((x) => String(x).padStart(10, "0") + " 00000 n \n").join("") +
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

async function generateFictionalPdfs(workDir) {
  const toTtf = async (woffRel, outName) => {
    const raw = readFileSync(woffRel);
    const bytes = await woffToTrueType(new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength));
    const dest = join(workDir, outName);
    writeFileSync(dest, bytes);
    return dest;
  };
  const notoReg = await toTtf("public/fonts/pinned/notosans-normal-400-1329cf63606f.woff", "NotoSans-Regular.ttf");
  const notoIt = await toTtf("public/fonts/pinned/notosans-italic-400-d8a8002e5a0d.woff", "NotoSans-Italic.ttf");
  const sgBold = await toTtf("public/fonts/pinned/spacegrotesk-normal-700-7b0b511c616f.woff", "SpaceGrotesk-Bold.ttf");

  const a4Path = join(workDir, "fictional-2page-a4.pdf");
  const letterPath = join(workDir, "fictional-1page-letter.pdf");

  const pyScript = `
import sys
from reportlab.pdfgen import canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib.colors import HexColor

noto_reg, noto_it, sg_bold, a4_path, letter_path = sys.argv[1:6]
pdfmetrics.registerFont(TTFont("NotoSans-Regular", noto_reg))
pdfmetrics.registerFont(TTFont("NotoSans-Italic", noto_it))
pdfmetrics.registerFont(TTFont("SpaceGrotesk-Bold", sg_bold))

INK = HexColor("#000000")
ACCENT = HexColor("#d05a42")

def draw_link(c, text, x, y, font, size, url):
    c.setFont(font, size)
    c.setFillColor(ACCENT)
    c.drawString(x, y, text)
    w = pdfmetrics.stringWidth(text, font, size)
    c.linkURL(url, (x, y - 2, x + w, y + size), relative=0)
    c.setFillColor(INK)
    return w

def draw_section(c, title, y, left, right):
    c.setFont("SpaceGrotesk-Bold", 14)
    c.setFillColor(INK)
    c.drawString(left, y, title)
    c.setStrokeColor(INK)
    c.setLineWidth(0.4)
    c.line(left, y - 4, right, y - 4)

def draw_right(c, text, y, right, font, size, color=INK):
    w = pdfmetrics.stringWidth(text, font, size)
    c.setFont(font, size)
    c.setFillColor(color)
    c.drawString(right - w, y, text)
    c.setFillColor(INK)
    return right - w

def build_a4():
    W, H = 595.28, 841.89
    L, R = 28.0, W - 28.0
    c = canvas.Canvas(a4_path, pagesize=(W, H))

    # Centered header
    name = "Casey Alder"
    c.setFont("NotoSans-Regular", 24)
    c.setFillColor(INK)
    c.drawString((W - pdfmetrics.stringWidth(name, "NotoSans-Regular", 24)) / 2, H - 46, name)

    # Centered contact row with borderless accent links
    parts = [
        ("GitHub", "https://github.example.test/casey", ACCENT),
        (" · ", None, INK),
        ("casey@example.test", "mailto:casey@example.test", ACCENT),
        (" · ", None, INK),
        ("Portland, OR (PST)", None, INK),
    ]
    total_w = sum(pdfmetrics.stringWidth(t, "NotoSans-Regular", 10.5) for t, _, _ in parts)
    cx = (W - total_w) / 2
    cy = H - 66
    for t, url, col in parts:
        if url:
            cx += draw_link(c, t, cx, cy, "NotoSans-Regular", 10.5, url)
        else:
            c.setFont("NotoSans-Regular", 10.5)
            c.setFillColor(col)
            c.drawString(cx, cy, t)
            cx += pdfmetrics.stringWidth(t, "NotoSans-Regular", 10.5)

    # Summary paragraph (2 lines)
    c.setFont("NotoSans-Regular", 10.5)
    c.setFillColor(INK)
    c.drawString(L, H - 90, "Systems engineer focused on reliable messaging pipelines and high-throughput APIs across cloud regions.")
    c.drawString(L, H - 103.5, "Delivered distributed telemetry and billing infrastructure serving fictional enterprise teams at scale.")

    # Work Experience section (intentional early break on page 1 so Education starts cleanly on page 2)
    draw_section(c, "Work Experience", H - 134, L, R)

    # Employer 1 with nested roles + italic dates on role
    y = H - 158
    c.setFont("SpaceGrotesk-Bold", 10.5)
    c.setFillColor(ACCENT)
    c.drawString(L, y, "Northwind Labs")
    c.setFillColor(INK)
    y -= 15
    c.drawString(L, y, "Senior Backend Engineer")
    draw_right(c, "Jan 2024 – Present", y, R, "NotoSans-Italic", 10.5)

    y -= 16
    c.setFont("NotoSans-Regular", 10.5)
    c.drawString(L + 3, y, "•")
    bx = L + 12
    c.drawString(bx, y, "Designed ")
    bx += pdfmetrics.stringWidth("Designed ", "NotoSans-Regular", 10.5)
    c.setFont("SpaceGrotesk-Bold", 10.5)
    c.drawString(bx, y, "LedgerFlow")
    bx += pdfmetrics.stringWidth("LedgerFlow", "SpaceGrotesk-Bold", 10.5)
    c.setFont("NotoSans-Regular", 10.5)
    c.drawString(bx, y, " event ingestion handling millions of daily messages across clusters with strict ordering")
    y -= 13.5
    c.drawString(L + 12, y, "PostgreSQL advisory locks and deterministic retry queues kept balances consistent.")

    y -= 18
    c.setFont("SpaceGrotesk-Bold", 10.5)
    c.drawString(L, y, "Backend Engineer")
    draw_right(c, "Jun 2022 – Dec 2023", y, R, "NotoSans-Italic", 10.5)
    y -= 16
    c.setFont("NotoSans-Regular", 10.5)
    c.drawString(L + 3, y, "• Shipped automated billing checks cutting manual triage time by 45% across teams.")

    # Employer 2 with employer-level date + role
    y -= 26
    c.setFont("SpaceGrotesk-Bold", 10.5)
    c.setFillColor(ACCENT)
    c.drawString(L, y, "Cascade Cloud")
    c.setFillColor(INK)
    draw_right(c, "Mar 2020 – May 2022", y, R, "NotoSans-Italic", 10.5)
    y -= 15
    c.setFont("SpaceGrotesk-Bold", 10.5)
    c.drawString(L, y, "Software Engineer")
    y -= 16
    c.setFont("NotoSans-Regular", 10.5)
    c.drawString(L + 3, y, "• Built Go workers syncing catalog snapshots into search indexes under 200ms p95.")

    c.showPage()

    # Page 2: Education + single GPA trailing detail, Projects + linked right URL, Skills 5-row tab table
    draw_section(c, "Education", H - 46, L, R)
    y = H - 70
    c.setFont("NotoSans-Regular", 10.5)
    c.drawString(L, y, "B.S. in Computer Science at ")
    ex = L + pdfmetrics.stringWidth("B.S. in Computer Science at ", "NotoSans-Regular", 10.5)
    draw_link(c, "Pacific Technical Institute", ex, y, "NotoSans-Regular", 10.5, "https://institute.example.test")
    draw_right(c, "(GPA: 3.9/4.0)", y, R, "NotoSans-Regular", 10.5)

    draw_section(c, "Projects", H - 106, L, R)
    y = H - 130
    c.setFont("SpaceGrotesk-Bold", 10.5)
    c.setFillColor(ACCENT)
    c.drawString(L, y, "Toolkit")
    c.setFillColor(INK)
    rx = draw_right(c, "toolkit.example.test", y, R, "NotoSans-Regular", 10.5, ACCENT)
    c.linkURL("https://toolkit.example.test", (rx, y - 2, R, y + 10.5), relative=0)
    y -= 16
    c.setFont("NotoSans-Regular", 10.5)
    c.drawString(L + 3, y, "• Built an open-source CLI analyzer producing structured benchmark summaries in Go.")

    draw_section(c, "Skills", H - 182, L, R)
    tab_x = L + 97.0
    rows = [
        ("Languages", "Go, TypeScript, Python, Rust"),
        ("Backend", "Kafka, Kubernetes, Node.js, gRPC"),
        ("Databases", "PostgreSQL, Redis, ClickHouse"),
        ("Cloud", "Containers, Queues, Observability"),
        ("Frontend / Tools", "React, Vite, Playwright, SQLite"),
    ]
    y = H - 206
    for k, v in rows:
        c.setFont("SpaceGrotesk-Bold", 10.5)
        c.drawString(L, y, k)
        c.setFont("NotoSans-Regular", 10.5)
        c.drawString(tab_x, y, v)
        y -= 14.5

    c.save()

def build_letter():
    W, H = 612.0, 792.0
    L, R = 36.0, W - 36.0
    c = canvas.Canvas(letter_path, pagesize=(W, H))
    c.setFont("NotoSans-Regular", 22)
    c.setFillColor(INK)
    c.drawString(L, H - 54, "Jordan River")
    c.setFont("NotoSans-Regular", 10)
    draw_link(c, "jordan@example.test", L, H - 72, "NotoSans-Regular", 10, "mailto:jordan@example.test")
    draw_section(c, "Experience", H - 104, L, R)
    y = H - 128
    c.setFont("SpaceGrotesk-Bold", 10)
    c.drawString(L, y, "Alder Works")
    y -= 15
    c.drawString(L, y, "Platform Engineer")
    draw_right(c, "2023 – Present", y, R, "NotoSans-Italic", 10)
    y -= 16
    c.setFont("NotoSans-Regular", 10)
    c.drawString(L + 3, y, "• Automated release validation pipelines across staging environments.")
    draw_section(c, "Education", H - 196, L, R)
    c.setFont("NotoSans-Regular", 10)
    c.drawString(L, H - 220, "M.S. Software Systems, Harbor State College")
    c.save()

build_a4()
build_letter()
`;
  execFileSync("python3", ["-c", pyScript, notoReg, notoIt, sgBold, a4Path, letterPath], { stdio: "inherit" });
  return { a4Path, letterPath };
}

function inspectPdfWithPyMuPdf(pdfPath) {
  const out = execFileSync(
    "python3",
    [
      "-c",
      `import json, sys, pymupdf
d = pymupdf.open(sys.argv[1])
text = "\\n".join(p.get_text("text") for p in d)
links = sorted({l.get("uri") for p in d for l in p.get_links() if l.get("uri")})
size = [round(d[0].rect.width, 1), round(d[0].rect.height, 1)]
print(json.dumps({"pages": len(d), "size": size, "links": links, "text": text}))`,
      pdfPath,
    ],
    { encoding: "utf8" },
  );
  return JSON.parse(out);
}

const workDir = mkdtempSync(join(tmpdir(), "resume-ai-roundtrip-"));
let browser;
try {
  const { a4Path, letterPath } = await generateFictionalPdfs(workDir);
  const plainPdf = buildPlainHelveticaPdf();
  const a4Bytes = readFileSync(a4Path);
  const letterBytes = readFileSync(letterPath);

  browser = await chromium.launch({ executablePath: process.env.CHROME, args: ["--no-sandbox"] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
  const page = await context.newPage();
  const dialog = page.getByRole("dialog", { name: "Import resume" });

  // ---------------------------------------------------------------------------
  // 1) 2-page A4 embedded fictional resume (ONLY "Read and review" clicked!)
  // ---------------------------------------------------------------------------
  await page.goto(origin.href);
  const before = await api("workspace", {});
  await openImportReview(page, { name: "fictional-2page-a4.pdf", mimeType: "application/pdf", buffer: a4Bytes });
  await dialog.getByRole("button", { name: "Read and review" }).click();
  await openImportDetails(dialog);
  await dialog.getByText(/Reset to raw rows for manual review/).waitFor({ timeout: 60000 });
  await delay(600);
  await page.evaluate(() => document.fonts.ready);

  const summaryText = await dialog.innerText();
  assert.match(summaryText, /A4/);
  assert.match(summaryText, /Noto Sans \+ Space Grotesk/);
  assert.match(summaryText, /#d05a42 · no underline/);

  // Accept and save
  const accept = dialog.getByLabel("I reviewed the original values, proposed changes and remaining limitations");
  await accept.scrollIntoViewIfNeeded();
  await accept.check();
  await dialog.getByRole("button", { name: "Create imported resume" }).click();
  await dialog.waitFor({ state: "hidden", timeout: 60000 });
  await page.waitForURL(/\/resumes\/[a-f0-9-]+$/u);
  const a4Id = new URL(page.url()).pathname.split("/").at(-1);

  const { draft: a4Draft } = await api("resume_preview", { id: a4Id, revision: 1 });
  const verify = await api("draft_verify", {
    id: a4Id,
    revision: 1,
    expected: a4Draft.children,
  });
  assert.equal(verify.matches, true, "draft_verify must match saved imported tree");
  assert.equal(JSON.stringify(a4Draft).includes("visualEvidence"), false);
  assert.equal(JSON.stringify(a4Draft).includes("bbox"), false);
  assert.equal(a4Draft.design.paper, "A4");
  assert.equal(a4Draft.design.font, "Noto Sans");
  assert.equal(a4Draft.design.typography?.emphasisFont, "Space Grotesk");
  assert.equal(a4Draft.design.typography?.underlineLinks, false);
  assert.equal(a4Draft.design.color, "#d05a42");
  assert.equal(a4Draft.children[0].type, "header");
  assert.equal(a4Draft.children[0].typography?.align, "center");
  assert.equal(a4Draft.children[1].type, "contact");
  assert.equal(a4Draft.children[1].typography?.align, "center");

  // Confirm employer-level date, linked trailingDetail, dividers, and tabWidth rows
  const expSec = a4Draft.children.find((n) => n.type === "section" && n.kind === "experience");
  assert.ok(expSec?.dividerAfter, "Work Experience divider missing");
  assert.equal(expSec.children.length, 2, "Expected 2 employers");
  assert.equal(expSec.children[1].dates, "Mar 2020 – May 2022", "Employer-level date missing");
  const projSec = a4Draft.children.find((n) => n.type === "section" && n.text === "Projects");
  assert.equal(projSec?.children?.[0]?.trailingDetail?.href, "https://toolkit.example.test");
  const skillsSec = a4Draft.children.find((n) => n.type === "section" && n.text === "Skills");
  assert.equal(skillsSec?.children?.length, 5, "Expected 5 tab-aligned skill rows");
  assert.ok(skillsSec.children.every((r) => r.text.includes("\t") && r.typography?.tabWidth > 40));

  // Export PDF, DOCX, and LaTeX ZIP
  await page.getByRole("button", { name: "Export resume" }).click();
  const expDialog = page.getByRole("dialog", { name: "Export resume" });
  await expDialog.waitFor({ timeout: 10000 });

  await expDialog.getByRole("link", { name: /Download/i }).first().waitFor({ timeout: 60000 });
  const [pdfDl] = await Promise.all([
    page.waitForEvent("download", { timeout: 30000 }),
    expDialog.getByRole("link", { name: /Download/i }).first().click(),
  ]);
  const expPdfPath = join(workDir, "a4-export.pdf");
  await pdfDl.saveAs(expPdfPath);
  const expPdfInfo = inspectPdfWithPyMuPdf(expPdfPath);
  assert.equal(expPdfInfo.pages, 2, `Expected 2 exported A4 pages, got ${expPdfInfo.pages}`);
  for (const snippet of ["Casey Alder", "Work Experience", "Northwind Labs", "LedgerFlow", "Cascade Cloud", "Education", "Pacific Technical Institute", "Projects", "toolkit.example.test", "Skills", "Frontend / Tools"]) {
    assert(expPdfInfo.text.includes(snippet), `Missing text in exported PDF: ${snippet}`);
  }
  for (const url of ["https://github.example.test/casey", "mailto:casey@example.test", "https://institute.example.test", "https://toolkit.example.test"]) {
    assert(expPdfInfo.links.includes(url), `Missing link in exported PDF: ${url} (got ${JSON.stringify(expPdfInfo.links)})`);
  }

  // Word DOCX export + OOXML structural validation
  await expDialog.getByText("Word", { exact: true }).click();
  const wordBtn = expDialog.getByRole("button", { name: /Download Word DOCX/i });
  await wordBtn.waitFor({ timeout: 15000 });
  const [docxDl] = await Promise.all([
    page.waitForEvent("download", { timeout: 30000 }),
    wordBtn.click(),
  ]).catch(async () => {
    await expDialog.getByRole("link", { name: /Download Word again/i }).waitFor({ timeout: 30000 });
    return await Promise.all([
      page.waitForEvent("download", { timeout: 30000 }),
      expDialog.getByRole("link", { name: /Download Word again/i }).click(),
    ]);
  });
  const expDocxPath = join(workDir, "a4-export.docx");
  await docxDl.saveAs(expDocxPath);
  execFileSync("python3", ["scripts/validate-docx-structure.py", expDocxPath], { stdio: "inherit" });

  // LaTeX ZIP export + content checks
  await expDialog.getByText("LaTeX", { exact: true }).click();
  const texLink = expDialog.getByRole("link", { name: /Download LaTeX ZIP/i });
  await texLink.waitFor({ timeout: 60000 });
  const [zipDl] = await Promise.all([
    page.waitForEvent("download", { timeout: 30000 }),
    texLink.click(),
  ]);
  const expZipPath = join(workDir, "a4-export.zip");
  await zipDl.saveAs(expZipPath);
  const zipFiles = await readTexZip(readFileSync(expZipPath));
  assert.ok(zipFiles.has("main.tex") && zipFiles.has("fonts.json") && zipFiles.has("README.txt"));
  const mainTex = new TextDecoder().decode(zipFiles.get("main.tex"));
  assert.match(mainTex, /pdfborder=\{0 0 0\}/);
  assert.match(mainTex, /\\makebox\[/);
  assert.match(mainTex, /\\ResumeAIEmployer\{Cascade Cloud\}/);
  await expDialog.getByRole("button", { name: /Close|Cancel/i }).first().click().catch(() => {});

  // ---------------------------------------------------------------------------
  // 2) 1-page Letter left-aligned embedded fictional resume
  // ---------------------------------------------------------------------------
  await page.goto(new URL("/resumes", origin).href);
  await openImportReview(page, { name: "fictional-1page-letter.pdf", mimeType: "application/pdf", buffer: letterBytes });
  await dialog.getByRole("button", { name: "Read and review" }).click();
  await openImportDetails(dialog);
  await dialog.getByText(/Reset to raw rows for manual review/).waitFor({ timeout: 60000 });
  await delay(400);
  await accept.scrollIntoViewIfNeeded();
  await accept.check();
  await dialog.getByRole("button", { name: "Create imported resume" }).click();
  await dialog.waitFor({ state: "hidden", timeout: 60000 });
  await page.waitForURL(/\/resumes\/[a-f0-9-]+$/u);
  const letterId = new URL(page.url()).pathname.split("/").at(-1);
  const { draft: letterDraft } = await api("resume_preview", { id: letterId, revision: 1 });
  assert.equal(letterDraft.design.paper, "Letter");
  assert.equal(letterDraft.children[0].typography?.align, undefined, "Left-aligned header should not be centered");

  await page.getByRole("button", { name: "Export resume" }).click();
  await expDialog.waitFor({ timeout: 10000 });
  await expDialog.getByRole("link", { name: /Download/i }).first().waitFor({ timeout: 60000 });
  const [letterDl] = await Promise.all([
    page.waitForEvent("download", { timeout: 30000 }),
    expDialog.getByRole("link", { name: /Download/i }).first().click(),
  ]);
  const letterExpPath = join(workDir, "letter-export.pdf");
  await letterDl.saveAs(letterExpPath);
  const letterInfo = inspectPdfWithPyMuPdf(letterExpPath);
  assert.equal(letterInfo.pages, 1, `Expected 1 exported Letter page, got ${letterInfo.pages}`);
  assert(Math.abs(letterInfo.size[0] - 612) <= 1 && Math.abs(letterInfo.size[1] - 792) <= 1, `Expected Letter size, got ${letterInfo.size}`);

  // ---------------------------------------------------------------------------
  // 3) Non-embedded Helvetica negative PDF: never fabricate fonts or colors
  // ---------------------------------------------------------------------------
  await page.goto(new URL("/resumes", origin).href);
  await openImportReview(page, { name: "plain-helvetica.pdf", mimeType: "application/pdf", buffer: plainPdf });
  await dialog.getByRole("button", { name: "Read and review" }).click();
 await openImportDetails(dialog);
  await dialog.getByRole("button", { name: "Review source grouping (7 rows)" }).waitFor({ timeout: 60000 });
  assert.equal(await dialog.getByText(/Reset to raw rows for manual review/).count(), 0, "Minimal non-embedded PDF must stay in manual review");
  assert.equal(await dialog.getByLabel(/Use measured uniform source text colors/).count(), 0, "Unembedded PDF must not fabricate colors");
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();

  assert.equal((await api("workspace", {})).drafts.length, before.drafts.length + 2);
  console.log("Fictional PDF roundtrip fidelity checks passed (2p A4 + 1p Letter + non-embedded negative).");
} finally {
  if (browser) await browser.close();
  rmSync(workDir, { recursive: true, force: true });
}
