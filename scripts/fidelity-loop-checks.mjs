import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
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
  for (let i = 0; i < pages; i++) {
    const frame = frames.nth(i);
    const sheet = frame.locator(".resume-sheet");
    await sheet.scrollIntoViewIfNeeded();
    const capture = await frame.evaluate((element) => {
      const sheet = element.querySelector(".resume-sheet");
      const geometry = () => {
        const { x, y, width, height } = sheet.getBoundingClientRect();
        return { x: x + window.scrollX, y: y + window.scrollY, width, height,
          blocks: [...sheet.querySelectorAll(".sheet-block")].map((block) => {
            const box = block.getBoundingClientRect();
            return [box.x - x, box.y - y, box.width, box.height];
          }) };
      };
      const original = element.getAttribute("style");
      const before = geometry();
      // Every native PDF page is rasterized at its own origin. Place the
      // DOM sheet on the same integer CSS-pixel grid without resizing it.
      element.style.setProperty("translate", `${Math.round(before.x) - before.x}px ${Math.round(before.y) - before.y}px`, "important");
      return { original, before, after: geometry() };
    });
    try {
      const { before, after } = capture;
      assert.equal(after.x, Math.round(before.x), "Capture paper x must be pixel-aligned");
      assert.equal(after.y, Math.round(before.y), "Capture paper y must be pixel-aligned");
      assert.equal(after.width, before.width, "Capture alignment must not change paper width");
      assert.equal(after.height, before.height, "Capture alignment must not change paper height");
      assert.equal(after.blocks.length, before.blocks.length);
      for (let j = 0; j < after.blocks.length; j++) {
        for (let k = 0; k < 4; k++) {
          assert(Math.abs(after.blocks[j][k] - before.blocks[j][k]) < 0.001,
            "Capture alignment must not change relative block geometry");
        }
      }
      const png = await sheet.screenshot({
        path: resolve(dir, "preview-" + (i + 1) + ".png"), scale: "css",
      });
      assert.equal(png.readUInt32BE(16), Math.ceil(after.width), "Capture width rounds once at the page origin");
      assert.equal(png.readUInt32BE(20), Math.ceil(after.height), "Capture height rounds once at the page origin");
    } finally {
      await frame.evaluate((element, style) => {
        if (style === null) element.removeAttribute("style");
        else element.setAttribute("style", style);
      }, capture.original);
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
    return { page: idx + 1, size: [paper.width * px, paper.height * px], inset: parseFloat(getComputedStyle(sheet).paddingLeft) * px,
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
  await page.getByRole("button", { name: "Export PDF" }).click();
  const download = page.getByRole("link", { name: "Download PDF" });
  const retryExport = page.getByRole("button", { name: "Retry PDF export" });
  await download.or(retryExport).waitFor({ timeout: 90_000 });
  assert.equal(await retryExport.isVisible(), false, "The editor reported PDF preparation failure.");
  const href = await download.getAttribute("href");
  assert.match(href, /^blob:/u);
  assert.equal(href, await page.getByRole("link", { name: "View final PDF" }).getAttribute("href"));
  assert.match(await download.getAttribute("download"), /\.pdf$/u);
  // Read the exact artifact offered by the UI; the separate mobile browser suite
  // also clicks this same link and waits for the native download event.
  const bytes = await page.evaluate(async (url) => {
    const response = await fetch(url);
    return Array.from(new Uint8Array(await response.arrayBuffer()));
  }, href);
  assert.equal(Buffer.from(bytes).subarray(0, 5).toString(), "%PDF-");
  writeFileSync(resolve(dir, "export.pdf"), Buffer.from(bytes));
  if (!corpus && process.env.FIDELITY_STRICT_PIXELS) {
    // Optional diagnostic, after the real export. Retain original DOM ancestry
    // so inherited styles and selectors remain the same in the Chromium control.
    try {
      const fingerprint = (frame) => frame.locator(".resume-sheet").evaluate((sheet) => {
        const paper = sheet.getBoundingClientRect();
        return [...sheet.querySelectorAll(".sheet-block")].map((block) => {
          const box = block.getBoundingClientRect();
          const style = getComputedStyle(block);
          return [block.innerText, box.x - paper.x, box.y - paper.y, box.width, box.height,
            style.fontFamily, style.fontWeight, style.color];
        });
      });
      const before = await fingerprint(frames.first());
      const dom = await page.evaluate(() => {
        const clone = document.documentElement.cloneNode(true);
        clone.querySelectorAll("script").forEach((script) => script.remove());
        const base = document.createElement("base");
        base.href = document.baseURI;
        clone.querySelector("head").prepend(base);
        return "<!doctype html>" + clone.outerHTML;
      });
      const print = await browser.newPage({viewport:page.viewportSize()});
      await print.goto(origin.href);
      await print.setContent(dom, {waitUntil:"load"});
      await print.emulateMedia({media:"screen"});
      await print.evaluate(() => document.fonts.ready);
      const first = print.locator(".preview-frame").first();
      await first.evaluate((frame) => {
        frame.dataset.printControl = "";
        for (let element = frame.parentElement; element; element = element.parentElement) {
          element.dataset.printChain = "";
          if (element === document.body) break;
        }
      });
      await print.addStyleTag({content:`
        @page { size:${input.design.paper === "Letter" ? "Letter" : "A4"}; margin:0; }
        html { overflow:visible !important; }
        [data-print-chain] { display:block !important; overflow:visible !important; position:static !important;
          width:auto !important; height:auto !important; min-height:0 !important; padding:0 !important;
          margin:0 !important; transform:none !important; }
        [data-print-chain] > :not([data-print-chain]):not([data-print-control]) { display:none !important; }
        [data-print-control] { position:absolute !important; top:0 !important; left:0 !important;
          margin:0 !important; overflow:visible !important; }
      `});
      const after = await fingerprint(first);
      assert.equal(before.length, after.length);
      for (let j = 0; j < before.length; j++) {
        assert.equal(before[j][0], after[j][0]);
        for (let k = 1; k < 5; k++) assert(Math.abs(before[j][k] - after[j][k]) < 0.1, "Print control changed block geometry");
        assert.deepEqual(before[j].slice(5), after[j].slice(5));
      }
      const control = resolve(dir, "chromium-control.pdf");
      await print.pdf({path: control, preferCSSPageSize: true, printBackground: true});
      await print.close();
      const inspect = spawnSync(process.env.PYTHON || "python3", ["-c", `
import json,sys,fitz
from PIL import Image,ImageChops,ImageStat
preview=Image.open(sys.argv[1]).convert("RGB")
export=fitz.open(sys.argv[2])
control=fitz.open(sys.argv[3])
print("Chromium control page count:",len(control))
assert len(control)==1
def raster(page):
    p=page.get_pixmap(matrix=fitz.Matrix(96/72,96/72),alpha=False)
    return Image.frombytes("RGB",(p.width,p.height),p.samples)
def pair(a,b):
    if a.size != b.size:
        return {"sizes":[a.size,b.size],"comparable":False}
    diff=ImageChops.difference(a,b)
    mask=diff.convert("RGB")
    bands=mask.split()
    changed=ImageChops.lighter(ImageChops.lighter(bands[0],bands[1]),bands[2]).histogram()
    return {"changedFraction":1-changed[0]/(a.width*a.height),"meanRGB":sum(ImageStat.Stat(diff).mean)/3}
result={"browserPDF_vs_preview":pair(raster(control[0]),preview),
        "browserPDF_vs_export":pair(raster(control[0]),raster(export[0]))}
for name in ("Platform Engineer","Backend Engineer","2021–2024","2018–2021","Experience"):
    result[name]=[[list(rect) for rect in pdf[0].search_for(name)] for pdf in (control,export)]
print("Chromium control metrics:",json.dumps(result,ensure_ascii=False))
`, resolve(dir,"preview-1.png"), resolve(dir,"export.pdf"), control], {stdio:"inherit"});
      if (inspect.status !== 0) console.warn("Chromium control invalid; strict comparison still evaluates real artifacts.");
    } catch (error) {
      console.warn("Chromium control invalid; strict comparison still evaluates real artifacts:", error.message);
    }
  }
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
