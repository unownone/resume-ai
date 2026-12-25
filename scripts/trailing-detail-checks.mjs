import { shareAction } from "./workspace-menu-helpers.mjs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";

const origin = new URL(process.env.BASE_URL || "http://127.0.0.1:5253");
assert(["127.0.0.1", "localhost", "[::1]"].includes(origin.hostname));
const temp = mkdtempSync(join(tmpdir(), "resume-trailing-details-"));
const browser = await chromium.launch({ executablePath: process.env.CHROME || "/usr/bin/chromium", args: ["--no-sandbox"] });
async function api(name, body) {
  const response = await fetch(new URL("/api/" + name, origin), {
    method: "POST", headers: { authorization: "Bearer dev", "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  assert(response.ok, await response.clone().text());
  return response.json();
}
try {
  const workspace = await api("workspace", {});
  const name = "Fictional trailing detail";
  const link = "https://example.test/docs";
  const titleLink = "https://example.test/project";
  const { drafts } = await api("draft_save", {
    name, folderId: workspace.folders[0].id, design: { ...workspace.templates[0].design, color: "#b22438",
      typography: { emphasisFont: "Source Serif 4", underlineLinks: false } },
    children: [
      { id: "candidate", type: "header", text: "Avery Synthetic" },
      { id: "work", type: "section", text: "Projects", children: [
        { id: "project", type: "subtitle", text: "Project Atlas",
          typography: { font: "Inter", size: 11.85 },
          richText: [{ text: "Project Atlas", href: titleLink, bold: true }],
          trailingDetail: { text: "Guide", href: link } },
        { id: "school", type: "paragraph", text: "Synthetic University", trailingDetail: { text: "Distinction" } },
        { id: "marker-list", type: "list", text: "", listStyle: { marker: "bullet", markerInset: 3.25 }, children: [
          { id: "marker-item", type: "bullet", text: "A distinct marker placement example." },
        ] },
        { id: "justified", type: "paragraph", typography: { align: "justify" },
          text: "Fictional engineers wrote thorough notes before reviewing the blue lantern and recording results from the interdisciplinary demonstration. The rest of this example adds enough words to show justification over several lines." },
      ] },
    ],
  });
  const draft = drafts.find(d => d.name === name);
  const editor = await browser.newPage({ viewport: { width: 1440, height: 920 } });
  await editor.goto(new URL("/resumes/" + draft.id, origin).href, { waitUntil: "domcontentloaded", timeout: 60_000 });
  const project = editor.locator('.preview-frame [data-block-id="project"]').first();
  await project.getByRole("link", { name: "Guide" }).waitFor({ timeout: 60_000 });
  assert.equal(await project.getByRole("link", { name: "Project Atlas" }).getAttribute("href"), titleLink);
  assert.match(await project.evaluate(e => getComputedStyle(e).fontFamily), /Inter Resume/u);
  assert.match(await project.locator("strong").evaluate(e => getComputedStyle(e).fontFamily), /Source Serif 4 Resume/u);
  assert.equal(await project.getByRole("link", { name: "Project Atlas" }).evaluate(e => getComputedStyle(e).textDecorationLine), "none");
  assert.equal(await project.getByRole("link", { name: "Project Atlas" }).evaluate(e => getComputedStyle(e).color), "rgb(178, 36, 56)");
  await project.click();
  const detail = editor.getByRole("textbox", { name: "Right-side detail" });
  assert.equal(await detail.inputValue(), "Guide");
  await detail.fill("Documentation");
  const save = editor.waitForResponse(r => r.url().endsWith("/api/draft_save") && r.ok());
  await editor.getByRole("button", { name: "Save draft", exact: true }).click();
  await save;
  const saved = (await api("workspace", {})).drafts.find(d => d.id === draft.id);
  assert.deepEqual(saved.children[1].children[0], {
    ...draft.children[1].children[0], trailingDetail: { text: "Documentation", href: link },
  });
  await shareAction(editor, "Publish");
  const dialog = editor.getByRole("dialog", { name: "Publish resume", exact: true });
  await dialog.locator('input[name="slug"]').fill("synthetic-trailing-detail");
  const published = editor.waitForResponse(r => r.url().endsWith("/api/publish") && r.ok());
  await dialog.getByRole("button", { name: "Publish publicly", exact: true }).click();
  const request = (await published).request().postDataJSON();
  assert.equal(request.revision, saved.revision);

  const reader = await browser.newPage({ viewport: { width: 320, height: 700 }, isMobile: true, hasTouch: true });
  await reader.goto(new URL("/r/synthetic-trailing-detail", origin).href, { waitUntil: "domcontentloaded", timeout: 60_000 });
  for (const mode of ["public-flow", "public-paper"]) {
    if (mode === "public-paper") await reader.getByRole("button", { name: "Page layout" }).click();
    const row = reader.locator(`.${mode} [data-block-id="project"]`);
    await row.getByRole("link", { name: "Documentation" }).waitFor();
    const values = await row.evaluate(el => {
      const title = el.querySelector(":scope > span:first-child").getBoundingClientRect();
      const detail = el.querySelector(".sheet-trailing-detail").getBoundingClientRect();
      return { right: detail.right - el.getBoundingClientRect().right, gap: detail.left - title.right, below: detail.top - title.bottom };
    });
    assert(Math.abs(values.right) < 2);
    assert(mode === "public-flow" ? values.below >= -1 : values.gap > 0);
    assert.equal(await row.getByRole("link", { name: "Project Atlas" }).getAttribute("href"), titleLink);
    assert.equal(await row.getByRole("link", { name: "Project Atlas" }).evaluate(e => getComputedStyle(e).textDecorationLine), "none");
    assert.equal(await row.getByRole("link", { name: "Documentation" }).getAttribute("href"), link);
    assert.equal(await reader.locator(`.${mode} [data-block-id="school"] .sheet-trailing-detail`).textContent(), "Distinction");
  }
  const pdfLink = reader.getByRole("link", { name: "Download PDF", exact: true });
  const downloaded = await fetch(new URL(await pdfLink.getAttribute("href"), origin));
  const bytes = Buffer.from(await downloaded.arrayBuffer());
  assert.deepEqual(bytes, Buffer.from(request.pdfBase64, "base64"));
  const pdf = join(temp, "resume.pdf");
  writeFileSync(pdf, bytes);
  const text = execFileSync("pdftotext", ["-layout", pdf, "-"], { encoding: "utf8" });
  assert.match(text, /Project Atlas {6,}Documentation/u);
  assert.match(text, /Synthetic University {6,}Distinction/u);
  const expectedLanternX = await editor.locator('.preview-frame [data-block-id="justified"]').first().evaluate(el => {
    const node = el.querySelector("span").firstChild;
    const range = document.createRange();
    const i = node.textContent.indexOf("lantern");
    range.setStart(node, i);
    range.setEnd(node, i + "lantern".length);
    const paper = el.closest(".resume-sheet").getBoundingClientRect();
    return (range.getBoundingClientRect().left - paper.left) * 595.28 / paper.width;
  });
  const positioned = execFileSync("pdftotext", ["-bbox", pdf, "-"], { encoding: "utf8" });
  const expectedMarkerX = await editor.locator('.preview-frame [data-block-id="marker-item"]').first().evaluate(el => {
    const block = el.getBoundingClientRect();
    const paper = el.closest(".resume-sheet").getBoundingClientRect();
    const inset = parseFloat(getComputedStyle(el, "::before").insetInlineStart) * .75;
    if (Math.abs(inset - 3.25) > .05) throw new Error("Marker inset did not survive draft storage");
    return (block.left - paper.left) * 595.28 / paper.width + inset;
  });
  const marker = positioned.match(/<word xMin="([\d.]+)"[^>]*>•<\/word>/u);
  assert(marker, "the marker must remain extractable in PDF");
  assert(Math.abs(Number(marker[1]) - expectedMarkerX) < .5,
    `marker drawn at ${marker[1]}, preview x=${expectedMarkerX}`);
  const foundLantern = positioned.match(/<word xMin="([\d.]+)"[^>]*>lantern<\/word>/u);
  assert(foundLantern, "justified text remains extractable as words");
  assert(Math.abs(Number(foundLantern[1]) - expectedLanternX) < .9,
    `justified word drawn at ${foundLantern[1]}, preview x=${expectedLanternX}`);
  const annotations = execFileSync("pdftohtml", ["-stdout", "-i", "-noframes", pdf], { encoding: "utf8" });
  assert(annotations.includes(link) && annotations.includes(titleLink), "both link annotations remain in the PDF");
  const fonts = execFileSync("pdffonts", [pdf], { encoding: "utf8" });
  assert.match(fonts, /SourceSerif4[^\n]*Bold/u, "inline emphasis uses the selected embedded bold face");
  const xml = execFileSync("pdftohtml", ["-xml", "-stdout", "-i", pdf], { encoding: "utf8" });
  assert.match(xml, /color="#b22438"/u, "PDF must keep the authored link accent");
  console.log("Right-side detail survives save, mobile reader, and pinned PDF with both annotations.");
} finally {
  await browser.close();
  rmSync(temp, { recursive: true, force: true });
}
