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
  const response = await fetch(new URL("/api/" + key, origin), {
    method: "POST",
    headers: { Authorization: "Bearer dev", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await response.json();
  assert(response.ok, JSON.stringify(data));
  return data;
}

const target = "https://example.org/studio";
const row = (sourceId, kind, text, extra = {}) => ({ sourceId, kind, runs: [{ text }], ...extra });
const before = await api("workspace", {});
const staged = await api("import_stage", { format: "pdf", rows: [
  row("name", "header", "Evan Fiction"),
  row("section", "experience-heading", "Work Experience", { observedFont: "Inter" }),
  row("company", "employer", "", { runs: [{
    text: "Example Studio", link: { href: target, evidence: "exact-annotation-span" },
  }] }),
  row("role", "role", "Platform Engineer", { date: {
    text: "Jan 2022 – Present", basis: "separate-right-aligned-cell",
  } }),
  row("achievement", "bullet", "", { runs: [{ text: "Reduced latency", bold: true }] }),
  row("education", "heading", "Education"),
] });
assert.equal(staged.status, "unverified_candidate");
assert.equal(staged.warnings[0].code, "observed_font_not_verified");
assert.equal((await api("workspace", {})).drafts.length, before.drafts.length, "Staging cannot write");
const design = { font: "Inter", size: 10, gap: 7, margin: 8, color: "#27536e", align: "left", paper: "A4" };
const saved = await api("draft_save", {
  name: "Fictional staged import", folderId: before.folders[0].id, children: staged.children, design,
});
const draft = saved.drafts.find(({ name }) => name === "Fictional staged import");
assert(draft);
const pinned = await api("resume_preview", { id: draft.id, revision: draft.revision });
const experience = pinned.draft.children[1];
const role = experience.children[0].children[0];
assert.equal(role.text, "Platform Engineer");
assert.equal(role.dates, "Jan 2022 – Present");
assert.equal(role.children[0].type, "list");

const dir = mkdtempSync(join(tmpdir(), "resume-stage-"));
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.CHROME || "/usr/bin/chromium", args: ["--no-sandbox"] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1024 }, acceptDownloads: true });
  await page.goto(new URL("/resumes/" + draft.id, origin).href);
  await page.getByText("Saved · Rev " + draft.revision, { exact: true }).waitFor();
  const sheet = page.locator(".preview-frame .resume-sheet");
  await sheet.getByRole("link", { name: "Example Studio" }).waitFor();
  assert.equal(await sheet.getByRole("link", { name: "Example Studio" }).getAttribute("href"), target);
  const renderedRole = sheet.locator('[data-block-id="' + role.id + '"]');
  assert.equal(await renderedRole.locator(".sheet-dates").innerText(), role.dates);
  const heading = sheet.locator('[data-block-id="' + experience.id + '"]');
  assert.equal(await heading.evaluate((el) => getComputedStyle(el).textAlign), "left");
  await exportTrigger(page).click();
  const options=exportDialog(page);
  const downloadLink = options.getByRole("link", { name: "Download PDF",exact:true });
  await downloadLink.waitFor({ timeout: 90_000 });
  const href = await downloadLink.getAttribute("href");
  assert.match(href, /^blob:/u);
  await setDisclosure(options,"Preview selected content");
  assert.equal(href, await options.getByRole("link", { name: "View final PDF" }).getAttribute("href"));
  // Inspect the exact bytes offered to download. Native download itself is
  // exercised by real-pdf-check in the same CI suite.
  const bytes = Buffer.from(await page.evaluate(async (url) =>
    Array.from(new Uint8Array(await (await fetch(url)).arrayBuffer())), href));
  assert.equal(bytes.subarray(0, 5).toString(), "%PDF-");
  const artifact = join(dir, "staged.pdf");
  writeFileSync(artifact, bytes);
  const text = execFileSync("pdftotext", ["-layout", artifact, "-"], { encoding: "utf8" });
  assert.match(text, /Platform Engineer[ \t]+Jan 2022\s*–\s*Present/u);
  assert.match(text, /Work Experience[\s\S]+Example Studio[\s\S]+Reduced latency[\s\S]+Education/u);
  const html = execFileSync("pdftohtml", ["-stdout", "-i", artifact], { encoding: "utf8" });
  assert(html.includes(target), "Export lost the exact source annotation");
  console.log("Staged import preserved editable hierarchy, dates and links through the real PDF artifact.");
} finally {
  await browser?.close();
  rmSync(dir, { recursive: true, force: true });
}
