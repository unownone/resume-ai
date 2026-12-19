import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const base = new URL(process.env.BASE_URL || "http://127.0.0.1:5173");
assert(["127.0.0.1", "localhost", "[::1]"].includes(base.hostname));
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
    children: [{ id: "pub-header", type: "header", text: "Published Synthetic Candidate" }],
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
  const reader = await browser.newPage();
  await reader.goto(link.href);
  const pdf = reader.getByRole("link", { name: "View PDF", exact: true });
  await pdf.waitFor();
  const url = new URL(await pdf.getAttribute("href"), base);
  assert.equal(url.searchParams.get("revision"), String(draft.revision));
  const result = await fetch(url);
  assert.equal(result.headers.get("content-type"), "application/pdf");
  assert.deepEqual(Buffer.from(await result.arrayBuffer()), exactBytes);
  assert.equal(await reader.getByRole("button", { name: "Export PDF", exact: true }).count(), 0);

  const field = page.locator(".edit-field textarea:visible, .edit-field input[type=text]:visible").first();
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
  console.log("Browser publish, exact PDF, private save, revert, and revocation passed");
} finally {
  await browser.close();
}
