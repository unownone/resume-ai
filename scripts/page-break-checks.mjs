import { exportTrigger, exportDialog, selectFormat, setDisclosure, assertRevoked } from "./export-dialog-helpers.mjs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";

const origin = new URL(process.env.BASE_URL || "http://127.0.0.1:5253");
assert(["127.0.0.1", "localhost", "[::1]"].includes(origin.hostname));
async function api(key, body) {
  const res = await fetch(new URL("/api/" + key, origin), {
    method: "POST", headers: { Authorization: "Bearer dev", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  assert(res.ok, JSON.stringify(data));
  return data;
}
const ws = await api("workspace", {});
const name = "Fictional explicit section break";
const design = { font: "Inter", size: 10, gap: 7, margin: 10, color: "#27536e", align: "left", paper: "A4" };
const result = await api("draft_save", { name, folderId: ws.folders[0].id, design, children: [
  { id: "break-title", type: "header", text: "Avery Example" },
  { id: "break-work", type: "section", text: "Experience", children: [
    { id: "break-last-work", type: "paragraph", text: "The last fictional work entry." },
  ] },
  { id: "break-study", type: "section", text: "Education", typography: { spaceBefore: 4.25 }, children: [
    { id: "break-college", type: "paragraph", text: "Example College" },
  ] },
] });
const draft = result.drafts.find(x => x.name === name);
assert(draft);
const dir = mkdtempSync(join(tmpdir(), "resume-page-break-"));
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.CHROME || "/usr/bin/chromium", args: ["--no-sandbox"] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1024 }, acceptDownloads: true });
  await page.goto(new URL("/resumes/" + draft.id, origin).href, { waitUntil: "domcontentloaded", timeout: 60_000 });
  const sheets = page.locator(".preview-frame .resume-sheet");
  await sheets.locator('[data-block-id="break-college"]').first().waitFor();
  assert.equal(await sheets.count(), 1, "Both sections fit without a manual boundary.");
  const education = page.locator("li.block").filter({
    has: page.locator(".block-title").getByRole("button", { name: "Education", exact: true }),
  });
  await education.locator(".block-title").getByRole("button", { name: "Education", exact: true }).click();
  const toggle = education.getByRole("button", { name: "Start on a new page", exact: true });
  assert.equal(await toggle.getAttribute("aria-pressed"), "false");
  await toggle.click();
  assert.equal(await toggle.getAttribute("aria-pressed"), "true");
  const save = page.waitForResponse(r => r.url().endsWith("/api/draft_save") && r.ok());
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await save;
  const recorded = (await api("workspace", {})).drafts.find(x => x.id === draft.id);
  assert.equal(recorded.children.find(x => x.id === "break-study").pageBreakBefore, true);
  const preview = await api("resume_preview", { id: draft.id, revision: recorded.revision });
  assert.equal(preview.draft.children.find(x => x.id === "break-study").pageBreakBefore, true);
  const latex = await api("export_latex", { id: draft.id, revision: recorded.revision });
  assert.match(latex.source, /\\newpage[\s\S]*Education/u);
  await page.reload({ waitUntil: "domcontentloaded", timeout: 60_000 });
  await sheets.nth(1).locator('[data-block-id="break-college"]').waitFor();
  assert.equal(await sheets.count(), 2);
  assert(Math.abs(await sheets.nth(1).locator('[data-block-id="break-study"]').evaluate(
    e => parseFloat(getComputedStyle(e).marginTop)) - 4.25 * 96 / 72) < .05);
  assert.equal(await sheets.nth(0).locator('[data-block-id="break-last-work"]').count(), 1);
  assert.equal(await sheets.nth(0).locator('[data-block-id="break-study"]').count(), 0);
  await exportTrigger(page).click();
  const options=exportDialog(page);
  const download = options.getByRole("link", { name: "Download PDF",exact:true });
  const retry = options.getByRole("button", { name: "Retry PDF export" });
  await download.or(retry).waitFor({ timeout: 90_000 });
  assert.equal(await retry.isVisible(), false, "The editor reported PDF preparation failure.");
  const href = await download.getAttribute("href");
  assert.match(href, /^blob:/u);
  const bytes = Buffer.from(await page.evaluate(async u =>
    Array.from(new Uint8Array(await (await fetch(u)).arrayBuffer())), href));
  const path = join(dir, "sections.pdf");
  writeFileSync(path, bytes);
  const pdfPages = execFileSync("pdftotext", [path, "-"], { encoding: "utf8" }).split("\f");
  assert.equal(pdfPages.filter(t => t.trim()).length, 2);
  assert.match(pdfPages[0], /last fictional work entry/);
  assert.doesNotMatch(pdfPages[0], /Education/);
  assert.match(pdfPages[1], /Education\s+Example College/);
  assert.doesNotMatch(pdfPages[1], /last fictional work entry/);
  console.log("Manual section boundary survives browser save, reload, and PDF export.");
} finally {
  await browser?.close();
  rmSync(dir, { recursive: true, force: true });
}
