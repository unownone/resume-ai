// Integration check; run only against an isolated synthetic Vite workspace.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";

const base = new URL(process.env.BASE_URL || "http://127.0.0.1:5253");
assert(["127.0.0.1", "localhost", "[::1]"].includes(base.hostname));
async function call(key, body) {
  const response = await fetch(new URL("/api/" + key, base), {
    method: "POST",
    headers: { Authorization: "Bearer dev", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await response.json();
  assert(response.ok, JSON.stringify(data));
  return data;
}
const holder = (id, type, text, children, extra) => ({
  id, type, text, ...(children && { children }), ...extra,
});
const url = "https://example.com/engineering";
const root = holder("synthetic-exp", "section", "Work Experience", [
  holder("synthetic-employer", "experience", "[Fictional Labs](" + url + ")", [
    holder("synthetic-role", "role", "Backend Engineer | 2024–Present", [
      holder("synthetic-list", "list", "", [
        holder("synthetic-bullet", "bullet", "Built **reliable pipelines** for fictional work."),
      ]),
    ]),
  ]),
], { kind: "experience" });
const start = await call("workspace", {});
const name = "Nested work sample " + Date.now();
const data = await call("draft_save", {
  name, folderId: start.folders[0].id, design: start.templates[0].design,
  children: [
    holder("synthetic-header", "header", "Fictional Candidate", [
      holder("synthetic-contact", "contact", "[Contact](mailto:candidate@example.com)"),
    ]),
    root,
  ],
});
const draft = data.drafts.find((entry) => entry.name === name);
assert(draft);
const savedWork = draft.children.find((entry) => entry.id === root.id);
assert.equal(savedWork.children[0].children[0].children[0].children[0].id, "synthetic-bullet");
const dir = mkdtempSync(join(tmpdir(), "resume-ai-fidelity-"));
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const route = new URL("?draft=" + encodeURIComponent(draft.id), base).href;
  for (const load of [() => page.goto(route), () => page.reload()]) {
    await load();
    const section = page.locator(".resume-preview");
    await section.locator("strong").filter({ hasText: "reliable pipelines" }).first().waitFor();
    const webLink = section.locator('a[href="' + url + '"]');
    assert.equal(await webLink.first().textContent(), "Fictional Labs");
    assert.equal(await section.locator('a[href="mailto:candidate@example.com"]').first().textContent(), "Contact");
    assert(!(await section.textContent()).includes("**reliable pipelines**"));
  }
  const pdf = join(dir, "resume.pdf");
  await page.evaluate(() => document.fonts.ready);
  await page.pdf({ path: pdf, preferCSSPageSize: true, printBackground: true });
  const pdfText = execFileSync("pdftotext", [pdf, "-"], { encoding: "utf8" });
  assert.match(pdfText, /reliable pipelines/);
  assert.doesNotMatch(pdfText, /\*\*reliable pipelines\*\*|\[Fictional Labs\]/);
  const links = execFileSync("pdfinfo", ["-url", pdf], { encoding: "utf8" });
  assert(links.includes(url));
  assert(links.includes("mailto:candidate@example.com"));
  assert.deepEqual(errors, []);
  console.log("Fidelity passed: nested save, preview, reload, PDF text and link annotations.");
} finally {
  await browser.close();
  rmSync(dir, { recursive: true, force: true });
}
