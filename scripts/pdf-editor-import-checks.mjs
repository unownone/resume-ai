import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright-core";

function fixture() {
  const stream = "BT /F1 12 Tf 40 760 Td (Local PDF evidence) Tj ET";
  const body = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R /Annots [6 0 R] >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Length "+stream.length+" >>\nstream\n"+stream+"\nendstream",
    "<< /Type /Annot /Subtype /Link /Rect [39 757 180 775] /A << /S /URI /URI (https://example.com/fixture) >> >>",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  for (const [i,value] of body.entries()) { offsets.push(pdf.length); pdf += (i+1)+" 0 obj\n"+value+"\nendobj\n"; }
  const xref = pdf.length;
  pdf += "xref\n0 "+offsets.length+"\n0000000000 65535 f \n"+offsets.slice(1).map(offset=>String(offset).padStart(10,"0")+" 00000 n \n").join("");
  pdf += "trailer\n<< /Root 1 0 R /Size "+offsets.length+" >>\nstartxref\n"+xref+"\n%%EOF\n";
  return pdf;
}


const origin = new URL(process.env.BASE_URL || "http://127.0.0.1:5253");
assert(["127.0.0.1", "localhost", "[::1]"].includes(origin.hostname));
async function api(key, body) {
  const response = await fetch(new URL("/api/" + key, origin), { method: "POST",
    headers: { Authorization: "Bearer dev", "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await response.json();
  assert(response.ok, JSON.stringify(data));
  return data;
}
const name = "Fictional PDF import browser test";
const text = "Local PDF evidence";
const href = "https://example.com/fixture";
const baseline = await api("workspace", {});
const browser = await chromium.launch({ executablePath: process.env.CHROME || "/usr/bin/chromium", args: ["--no-sandbox"] });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1024 }, acceptDownloads: true });
  const staging = [];
  page.on("request", request => {
    if (request.url() === new URL("/api/import_stage", origin).href) staging.push(request.postDataJSON());
  });
  await page.goto(new URL("/resumes", origin).href);
  await page.getByRole("button", { name: "Import", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Import resume" });
  const upload = dialog.getByLabel("Extracted resume evidence or PDF");
  const select = (buffer) => upload.setInputFiles({ name: "fictional.pdf", mimeType: "application/pdf", buffer });
  await select(Buffer.from("this is not a PDF"));
  await dialog.getByRole("alert").filter({ hasText: "valid PDF header" }).waitFor();
  assert.deepEqual(staging, []);
  await select(Buffer.from(fixture(), "ascii"));
  await dialog.getByRole("status").filter({ hasText: "· Review" }).waitFor();
  const linked = dialog.getByRole("link", { name: text, exact: true }).first();
  await linked.waitFor();
  assert.equal(await linked.getAttribute("href"), href);
  await dialog.getByText("Original PDF page geometry and warnings", { exact: true }).click();
  await dialog.getByText("Page 1: 595 × 842 pt", { exact: true }).waitFor();
  await dialog.getByText(/^pdf-row-1: 40, 70, .*82 pt$/u).waitFor();
  assert.equal(staging.length, 1);
  assert.deepEqual(Object.keys(staging[0]).sort(), ["format", "rows"]);
  assert.equal(staging[0].format, "pdf");
  assert.equal(staging[0].rows[0].runs[0].text, text);
  assert.equal(staging[0].rows[0].runs[0].link.href, href);
  assert.equal((await api("workspace", {})).drafts.length, baseline.drafts.length);
  await dialog.getByLabel("Draft name").fill(name);
  await dialog.getByRole("checkbox", { name: /reviewed the candidate/i }).check();
  await dialog.getByRole("button", { name: "Create private draft", exact: true }).click();
  await page.getByRole("status").filter({ hasText: "Private draft created and verified" }).waitFor();
  const workspace = await api("workspace", {});
  assert.equal(workspace.drafts.length, baseline.drafts.length + 1);
  const saved = workspace.drafts.find(draft => draft.name === name);
  assert(saved?.id && Number.isInteger(saved.revision), "A specific private revision was saved");
  assert.equal(saved.publishedRevision ?? null, null);
  assert.equal(saved.slug ?? null, null);
  const verify = async () => {
    const { draft } = await api("resume_preview", { id: saved.id, revision: saved.revision });
    assert.equal(draft.revision, saved.revision);
    assert.equal(draft.children[0].text, text);
    assert.equal(draft.children[0].richText[0].href, href);
    return draft.children;
  };
  const children = await verify();
  await page.goto(new URL("/resumes/" + encodeURIComponent(saved.id), origin).href);
  const after = page.getByRole("link", { name: text, exact: true }).first();
  await after.waitFor();
  assert.equal(await after.getAttribute("href"), href);
  assert.deepEqual(await verify(), children);
  console.log("PDF fixture: local extraction, geometry review, no file upload, private save and exact-revision browser reload verified.");

  // Export the freshly imported private revision, not a second unrelated authored draft.
  await page.getByRole("button", { name: "Export options", exact: true }).click();
  const options = page.getByRole("dialog", { name: "Export options" });
  const revisionLabel = "Saved revision " + saved.revision + ". Export does not save or publish.";
  await options.getByText(revisionLabel, { exact: true }).waitFor();
  await options.getByLabel("Format").selectOption("docx");
  await options.getByLabel("Page size").selectOption("Letter");
  await options.getByLabel("Filename").fill("fictional-pdf-import");
  const linkOption = options.getByRole("checkbox", { name: "Clickable link targets" });
  const wordLink = options.getByRole("link", { name: "Download Word", exact: true });
  const mime = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  async function downloadWord(includeLinks) {
    await options.getByRole("button", { name: "Prepare Word file", exact: true }).click();
    await wordLink.waitFor();
    assert.equal(await wordLink.getAttribute("type"), mime);
    const received = page.waitForEvent("download");
    await wordLink.click();
    const download = await received;
    assert.equal(download.suggestedFilename(), "fictional-pdf-import.docx");
    const bytes = await readFile(await download.path());
    assert.equal(bytes.readUInt32LE(), 0x04034b50);
    const authorized = await api("export_docx", { id: saved.id, revision: saved.revision, includeContact: true,
      includeLinks, includeImages: false, filename: "fictional-pdf-import", paper: "Letter" });
    assert.equal(authorized.mime, mime);
    assert.equal(authorized.revision, saved.revision);
    assert.deepEqual(bytes, Buffer.from(authorized.base64, "base64"));
    return bytes.toString("utf8"); // Our deterministic writer uses stored ZIP entries.
  }
  assert.equal(await linkOption.isChecked(), true);
  const linkedWord = await downloadWord(true);
  assert.ok(linkedWord.includes(text) && linkedWord.includes(href));
  assert.match(linkedWord, /<w:hyperlink\b/u);
  await linkOption.uncheck();
  await wordLink.waitFor({ state: "detached" });
  const redactedWord = await downloadWord(false);
  assert.ok(redactedWord.includes(text) && !redactedWord.includes(href));
  assert.match(redactedWord, /<w:pgSz w:w="12240" w:h="15840"/u);
  const current = (await api("workspace", {})).drafts.find(draft => draft.id === saved.id);
  assert.equal(current.revision, saved.revision);
  assert.equal(current.slug ?? null, null);
  assert.equal(current.publishedRevision ?? null, null);
  assert.deepEqual(await verify(), children);
  console.log("Joint transfer: imported private PDF revision exported to identical browser/API Word bytes; link redaction retained text without changing the saved revision.");
} finally { await browser.close(); }
