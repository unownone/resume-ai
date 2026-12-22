import {prepareEditorPdf} from "./editor-export-helpers.mjs";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync, readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright-core";
import { children, design } from "../test/fixtures/fidelity-resume.mjs";

const origin = new URL(process.env.BASE_URL || "http://127.0.0.1:5253");
assert(["127.0.0.1", "localhost", "[::1]"].includes(origin.hostname));
const dest = resolve(process.env.FIDELITY_DIR || "fidelity-artifacts");
const corpus = process.env.FIDELITY_CORPUS && resolve(process.env.FIDELITY_CORPUS);
const cases = corpus
  ? readdirSync(corpus, { withFileTypes: true }).filter((p) => p.isDirectory() &&
      (!process.env.FIDELITY_SAMPLE || p.name === process.env.FIDELITY_SAMPLE))
      .map((p) => resolve(corpus,p.name))
  : [dest];
if (!cases.length) throw Error("No prepared corpus cases.");
const api = async (key, body) => {
  const response = await fetch(new URL("/api/" + key, origin), {
    method: "POST", headers: { Authorization: "Bearer dev", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await response.json();
  assert(response.ok, JSON.stringify(data));
  return data;
};
const workspace = await api("workspace", {});
const canonical = (nodes) => nodes.map(({ children: descendants = [], ...node }) => ({ ...node, children: canonical(descendants) }));
const failures = [];
for (const dir of cases) {
  // Use a fresh browser process per fixture. Rendering PDFs and full-size
  // screenshots in several layouts can leave native allocations behind.
  let browser;
  const diagnostics = [];
  try {
  browser = await chromium.launch({ executablePath: process.env.CHROME || "/usr/bin/chromium", args: ["--no-sandbox"] });
  mkdirSync(dir, { recursive: true });
  const input = corpus
    ? JSON.parse(readFileSync(resolve(dir, "import.json"), "utf8"))
    : { name: "Synthetic Fidelity Fixture", design, children };
  const saved = await api("draft_save", { ...input, folderId: workspace.folders[0].id });
  const draft = saved.drafts.find((d) => d.name === input.name);
  const pinned = await api("resume_preview", { id: draft.id, revision: draft.revision });
  assert.deepEqual(canonical(pinned.draft.children), canonical(input.children), "The import payload changed during save/readback.");
  assert.deepEqual(pinned.draft.design, input.design);
  writeFileSync(resolve(dir, "fixture.json"), JSON.stringify({revision:draft.revision,design:input.design,children:input.children}, null, 2));
  const page = await browser.newPage({ viewport: { width: 1860, height: 1350 }, deviceScaleFactor: 1, acceptDownloads: true,
    reducedMotion: "reduce", colorScheme: "light" });
  page.on("pageerror", (error) => diagnostics.push(error.message));
  page.on("crash", () => diagnostics.push("Chromium page crashed"));
  await page.goto(new URL("/resumes/" + draft.id, origin).href);
  await page.getByText("Saved · Rev " + draft.revision, { exact: true }).waitFor();
  await page.locator(".preview-frame .resume-sheet .sheet-block").first().waitFor();
  await page.waitForFunction((id) => Boolean(document.querySelector('.preview-frame [data-block-id="' + id + '"]')), input.children[0].id);
  await page.evaluate(() => document.fonts.ready);
  await page.mouse.move(0, 0);
  await page.locator(".preview-frame [data-selected]").evaluateAll((nodes) => {
    for (const node of nodes) node.removeAttribute("data-selected");
  });
  const paper = input.design.paper === "Letter" ? {width:816,height:1056} : {width:210*96/25.4,height:297*96/25.4};
  await page.addStyleTag({content:`
    .preview-frame { width: ${paper.width}px !important; height: ${paper.height}px !important; margin-block-end: 25px !important }
    .preview-frame .resume-sheet { transform: none !important }
    .preview-frame .sheet-block { box-shadow: none !important; outline: none !important }
    .sheet-copy { display: none !important }
  `});
  const frames = page.locator(".preview-frame");
  const pages = await frames.count();
  // A fractional viewport origin can make Chromium round opposite raster
  // edges differently (e.g. the same A4 page captures as 1123 or 1124px).
  // Translate the *whole* unchanged sheet onto an integer raster origin, then
  // capture the real DOM. Never crop/pad or resize a captured image.
  for (let i = 0; i < pages; i++) {
    const sheet = frames.nth(i).locator(".resume-sheet");
    await sheet.scrollIntoViewIfNeeded();
    const prior = await sheet.evaluate(el => {
      const box = el.getBoundingClientRect();
      const old = { value:el.style.getPropertyValue("transform"), priority:el.style.getPropertyPriority("transform") };
      el.style.setProperty("transform", `translate(${Math.round(box.x)-box.x}px,${Math.round(box.y)-box.y}px)`, "important");
      const translated = el.getBoundingClientRect();
      return { old, width:box.width, height:box.height, translated:{x:translated.x,y:translated.y,width:translated.width,height:translated.height} };
    });
    try {
      assert(Math.abs(prior.translated.width-prior.width)<.01 && Math.abs(prior.translated.height-prior.height)<.01, "Raster translation changed physical page size");
      assert(Math.abs(prior.translated.x-Math.round(prior.translated.x))<.01 && Math.abs(prior.translated.y-Math.round(prior.translated.y))<.01, "Raster origin was not aligned");
      const png = await sheet.screenshot({path: resolve(dir, "preview-" + (i + 1) + ".png"), scale:"css"});
      assert.equal(png.readUInt32BE(16), Math.ceil(prior.width), "Unexpected raster width");
      assert.equal(png.readUInt32BE(20), Math.ceil(prior.height), "Unexpected raster height");
    } finally {
      await sheet.evaluate((el, old) => { if(old.value) el.style.setProperty("transform",old.value,old.priority); else el.style.removeProperty("transform"); },prior.old);
    }
  }
  const preview = await frames.evaluateAll((els) => els.map((frame, idx) => {
    const sheet = frame.querySelector(".resume-sheet");
    const paper = sheet.getBoundingClientRect();
    const px = 72 / 96;
    function read(node) {
      const c = getComputedStyle(node);
      const b = node.getBoundingClientRect();
      const range = document.createRange(); range.selectNodeContents(node);
      const t = range.getBoundingClientRect();
      return { text: node.innerText, color: c.color, family: c.fontFamily, size: parseFloat(c.fontSize) * px,
        italic: c.fontStyle === "italic", align: c.textAlign, transform: c.textTransform,
        rect: [b.left - paper.left, b.top - paper.top, b.right - paper.left, b.bottom - paper.top].map(v=>v*px),
        ink: [t.left - paper.left, t.top - paper.top, t.right - paper.left, t.bottom - paper.top].map(v=>v*px), href: node.getAttribute("href") };
    }
    // Visible monogram initials are actual printed text outside normal blocks.
    // Read their DOM content in document order instead of ignoring extra PDF text.
    const renderedText = [...sheet.querySelectorAll(".sheet-block, .sheet-portrait:not(:has(img))")]
      .map(node => node.innerText).join("\n");
    return { page: idx + 1, renderedText, images: sheet.querySelectorAll("img").length, size: [paper.width * px, paper.height * px], inset: parseFloat(getComputedStyle(sheet).paddingLeft) * px,
      blocks: [...sheet.querySelectorAll(".sheet-block")].map(block => ({ id:block.dataset.blockId, ...read(block),
        dates: block.querySelector(".sheet-dates") ? read(block.querySelector(".sheet-dates")) : null,
        links: [...block.querySelectorAll("a[href]")].map((anchor) => ({
          ...read(anchor),
          fragments: [...anchor.getClientRects()].map(r =>
            [r.left - paper.left, r.top - paper.top, r.right - paper.left, r.bottom - paper.top].map(v => v * px)),
        })),
      })) };
  }));
  writeFileSync(resolve(dir, "preview.json"), JSON.stringify({revision:draft.revision,design:input.design,pages:preview}, null, 2));
  await prepareEditorPdf(page);
  const download = page.getByRole("link", { name: "Download again" });
  const retryExport = page.getByRole("alert").filter({hasText:/Could not|invalid|failed/i});
  await download.or(retryExport).waitFor({ timeout: 90_000 });
  assert.equal(await retryExport.isVisible(), false, "The editor reported PDF preparation failure.");
  const href = await download.getAttribute("href");
  assert.match(href, /^blob:/u);
  assert.equal(await page.getByRole("link", { name: "View final PDF" }).count(), 0);
  assert.match(await download.getAttribute("download"), /\.pdf$/u);
  // Read the exact artifact offered by the UI; the separate mobile browser suite
  // also clicks this same link and waits for the native download event.
  const bytes = await page.evaluate(async (url) => {
    const response = await fetch(url);
    return Array.from(new Uint8Array(await response.arrayBuffer()));
  }, href);
  assert.equal(Buffer.from(bytes).subarray(0, 5).toString(), "%PDF-");
  writeFileSync(resolve(dir, "export.pdf"), Buffer.from(bytes));
  console.log(input.name + ": captured revision " + draft.revision + ", " + pages + " preview pages.");
  await page.close();
  } catch (error) {
    failures.push({ case: dir.split("/").at(-1), message: error instanceof Error ? error.message : String(error),
      diagnostics: diagnostics.slice(-10) });
    console.error(failures.at(-1));
  } finally {
    await browser?.close();
  }
}
if (failures.length) {
  writeFileSync(resolve(corpus || dest, "capture-failures.json"), JSON.stringify(failures, null, 2));
  process.exitCode = 1;
}
