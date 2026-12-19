import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";

const base = new URL(process.env.BASE_URL || "http://127.0.0.1:5173");
assert(["127.0.0.1", "localhost", "[::1]"].includes(base.hostname));
const temp = mkdtempSync(join(tmpdir(), "resume-public-date-"));
const browser = await chromium.launch({ executablePath: process.env.CHROME || "/usr/bin/chromium", args: ["--no-sandbox"] });
const post = async (tool, input) => {
  const response = await fetch(new URL("/api/" + tool, base), {
    method: "POST", headers: { Authorization: "Bearer dev", "Content-Type": "application/json" }, body: JSON.stringify(input),
  });
  const value = await response.json();
  assert(response.ok, JSON.stringify(value));
  return value;
};
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
  page.setDefaultTimeout(30_000);
  const workspace = await post("workspace", {});
  const { drafts } = await post("draft_save", {
    folderId: workspace.folders[0].id, name: "Public PDF fixture",
    children: [
      { id: "pub-header", type: "header", text: "Published Synthetic Candidate" },
      { id: "pub-experience", type: "section", kind: "experience", text: "Experience", children: [
        { id: "pub-company", type: "experience", text: "Example Studio", dates: "2018–2024", children: [
          { id: "pub-collapsed", type: "role", text: "Legacy Designer Jan 2021 – Dec 2023" },
          { id: "pub-typed", type: "role", text: "Platform Engineer", dates: "2024–Present" },
          { id: "pub-pipe", type: "role", text: "Staff Designer | 2020–2021" },
        ] },
      ] },
      { id: "pub-legacy", type: "section", text: "Other Experience", children: [
        { id: "pub-company-subtitle", type: "subtitle", text: "Other Studio | Apr 2018 – Jul 2020" },
        { id: "pub-project", type: "subtitle", text: "Example Project | [Documentation](https://example.test/example)" },
      ] },
    ],
    design: workspace.templates[0].design,
  });
  const draft = drafts.find(d => d.name === "Public PDF fixture");
  await page.goto(new URL("/resumes/" + draft.id, base).href);
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Publish resume", exact: true });
  await dialog.locator('input[name="slug"]').fill("public-pdf-fixture");
  const published = page.waitForResponse(r => r.url().endsWith("/api/publish") && r.ok());
  await dialog.getByRole("button", { name: "Publish publicly", exact: true }).click();
  const request = (await published).request().postDataJSON();
  assert.equal(request.revision, draft.revision);
  const exactBytes = Buffer.from(request.pdfBase64, "base64");
  assert.equal(exactBytes.subarray(0, 5).toString(), "%PDF-");
  await dialog.waitFor({ state: "hidden" });

  const link = new URL("/r/public-pdf-fixture", base);
  const reader = await browser.newPage({ viewport: { width: 320, height: 700 }, isMobile: true, hasTouch: true });
  const privateRequests = [];
  reader.on("request", request => {
    if (/\/api\/(?:workspace|resume_preview|draft_save)\b/u.test(request.url())) privateRequests.push(request.url());
  });
  await reader.goto(link.href);
  const pdf = reader.getByRole("link", { name: "View PDF", exact: true });
  await pdf.waitFor();
  const url = new URL(await pdf.getAttribute("href"), base);
  assert.equal(url.searchParams.get("revision"), String(draft.revision));
  const result = await fetch(url);
  assert.equal(result.headers.get("content-type"), "application/pdf");
  assert.deepEqual(Buffer.from(await result.arrayBuffer()), exactBytes);
  assert.equal(await reader.getByRole("button", { name: "Export PDF", exact: true }).count(), 0);

  const fixtures = [
    ["pub-company", "Example Studio", "2018–2024"],
    ["pub-company-subtitle", "Other Studio", "Apr 2018 – Jul 2020"],
    ["pub-collapsed", "Legacy Designer", "Jan 2021 – Dec 2023"],
    ["pub-typed", "Platform Engineer", "2024–Present"],
    ["pub-pipe", "Staff Designer", "2020–2021"],
  ];
  const assertDates = async (mode) => {
    for (const [id, title, dates] of fixtures) {
      const row = reader.locator(`.${mode} [data-block-id="${id}"]`);
      const titleElt = row.locator(".sheet-dated-title");
      const dateElt = row.locator(".sheet-dates");
      await dateElt.waitFor();
      assert.equal(await titleElt.textContent(), title);
      assert.equal(await dateElt.textContent(), dates);
      const relative = await row.evaluate(el => {
        const role = el.getBoundingClientRect();
        const title = el.querySelector(".sheet-dated-title").getBoundingClientRect();
        const date = el.querySelector(".sheet-dates").getBoundingClientRect();
        return { right: role.right - date.right, titleRight: title.right, dateLeft: date.left, titleBottom: title.bottom, dateTop: date.top };
      });
      assert(Math.abs(relative.right) < 2, "Date should stay aligned to the row's right edge");
      if (mode === "public-flow") assert(relative.dateTop >= relative.titleBottom - 1, "Narrow mobile dates use their own line");
      else assert(relative.dateLeft > relative.titleRight, "Exact page layout places titles and dates on opposite sides");
    }
  };
  await assertDates("public-flow");
  const project = reader.locator('.public-flow [data-block-id="pub-project"]');
  assert.equal(await project.locator(".sheet-dates").count(), 0);
  assert.equal(await project.getByRole("link", { name: "Documentation" }).getAttribute("href"), "https://example.test/example");
  assert.equal(await reader.evaluate(() => document.documentElement.scrollWidth), 320);
  await reader.getByRole("button", { name: "Page layout" }).click();
  await assertDates("public-paper");
  assert.deepEqual(privateRequests, [], "public reading does not enter the account workspace");
  const downloadUrl = new URL(await reader.getByRole("link", { name: "Download PDF", exact: true }).getAttribute("href"), base);
  assert.equal(downloadUrl.href, url.href);
  const artifact = join(temp, "public-resume.pdf");
  writeFileSync(artifact, Buffer.from(await (await fetch(downloadUrl)).arrayBuffer()));
  const pdfText = execFileSync("pdftotext", ["-layout", artifact, "-"], { encoding: "utf8" });
  // The stored PDF retains physical columns even on a narrow reader viewport.
  for (const [, title, date] of fixtures) {
    const line = pdfText.split("\n").find(value => value.includes(title));
    assert(line?.includes(date), "PDF should retain a complete role/date row: " + title);
    assert(line.indexOf(date) - (line.indexOf(title) + title.length) > 5, "PDF date is not separated from its title");
  }

  await page.getByRole("button", { name: "Content", exact: true }).click();
  await page.locator('.preview-frame [data-block-id="pub-header"]').first().click();
  const field = page.locator("#field-pub-header");
  await field.fill("Private changed text");
  const save = page.getByRole("button", { name: "Save draft", exact: true });
  const advanced = page.waitForResponse(r => r.url().endsWith("/api/draft_save") && r.ok());
  await save.click();
  await advanced;
  await page.getByText("Saved · Rev " + (draft.revision + 1), { exact: true }).waitFor();
  assert.deepEqual(Buffer.from(await (await fetch(url)).arrayBuffer()), exactBytes, "save must not alter the public PDF");
  await page.getByRole("button", { name: "History", exact: true }).click();
  await page.getByRole("button", { name: "Revert to published version" }).click();
  await page.getByRole("button", { name: "Load published version", exact: true }).click();
  await page.getByText("Unsaved changes. Save to keep them in your account.").waitFor();
  await page.getByRole("button", { name: "Content", exact: true }).click();
  assert.equal(await field.inputValue(), "Published Synthetic Candidate");
  const preserved = (await post("workspace", {})).drafts.find(d => d.id === draft.id);
  assert.equal(preserved.revision, draft.revision + 1, "revert must not write until save");
  assert.equal(preserved.children[0].text, "Private changed text");
  await post("publish", { id: draft.id, revision: preserved.revision, slug: null });
  assert.equal((await fetch(url)).status, 404);
  console.log("Browser publish, mobile reading and exact PDF role/date parity, private save, revert, and revocation passed");
} finally {
  await browser.close();
  rmSync(temp, { recursive: true, force: true });
}
