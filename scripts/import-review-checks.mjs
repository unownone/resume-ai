import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crc32 } from "node:zlib";
import { chromium } from "playwright-core";

const origin = new URL(process.env.BASE_URL || "http://127.0.0.1:5253");
assert(["127.0.0.1", "localhost", "[::1]"].includes(origin.hostname));
async function api(key, body) {
  const response = await fetch(new URL("/api/" + key, origin), { method: "POST",
    headers: { Authorization: "Bearer dev", "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await response.json();
  assert(response.ok, JSON.stringify(data));
  return data;
}
const fixture = (text) => ({ name: "fictional.resume.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({
  evidence: { format: "pdf", rows: [{ sourceId: "first", page: 1, kind: "header", observedFont: "Unverified Example Font", runs: [{ text }] }] }
})) });

const document = (body) => [String.raw`\documentclass{article}`, String.raw`\begin{document}`, body, String.raw`\end{document}`].join("\n");
const file = (name, contents, mimeType = "text/plain") => ({ name, buffer: Buffer.from(contents), mimeType });
function storedZip(files) {
  const local = [], central = [];
  let offset = 0;
  for (const [filename, text] of Object.entries(files)) {
    const name = Buffer.from(filename), body = Buffer.from(text), crc = crc32(body);
    const entry = Buffer.alloc(30);
    entry.writeUInt32LE(0x04034b50, 0); entry.writeUInt16LE(20, 4);
    entry.writeUInt32LE(crc, 14); entry.writeUInt32LE(body.length, 18); entry.writeUInt32LE(body.length, 22);
    entry.writeUInt16LE(name.length, 26); local.push(entry, name, body);
    const index = Buffer.alloc(46);
    index.writeUInt32LE(0x02014b50, 0); index.writeUInt16LE(0x0314, 4); index.writeUInt16LE(20, 6);
    index.writeUInt32LE(crc, 16); index.writeUInt32LE(body.length, 20); index.writeUInt32LE(body.length, 24);
    index.writeUInt16LE(name.length, 28); index.writeUInt32LE(0x80000000, 38); index.writeUInt32LE(offset, 42);
    central.push(index, name); offset += entry.length + name.length + body.length;
  }
  const index = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(central.length / 2, 8); end.writeUInt16LE(central.length / 2, 10);
  end.writeUInt32LE(index.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, index, end]);
}
const flatten = (nodes) => nodes.flatMap((node) => [node, ...flatten(node.children ?? [])]);

const baseline = await api("workspace", {});
const browser = await chromium.launch({ executablePath: process.env.CHROME || "/usr/bin/chromium", args: ["--no-sandbox"] });
try {
  let page = await browser.newPage({ viewport: { width: 1440, height: 1024 } });
  await page.goto(new URL("/resumes", origin).href);
  const open = () => page.getByRole("button", { name: "Import", exact: true }).click();
  let dialog = page.getByRole("dialog", { name: "Import resume" });
  const upload = (label) => dialog.getByLabel("Extracted resume evidence").setInputFiles(fixture(label));
  await open();
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  await page.route("**/api/import_stage", async route => {
    if (route.request().postData()?.includes("Cancelled candidate")) await pending;
    await route.continue();
  });
  await upload("Cancelled candidate");
  await dialog.getByRole("status").filter({ hasText: "· Match" }).waitFor();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  release();
  await dialog.waitFor({ state: "hidden" });
  assert.equal((await api("workspace", {})).drafts.length, baseline.drafts.length);
  await open();
  await upload("Reviewed candidate");
  await dialog.getByText("0 sections").waitFor();
  await dialog.getByText(/Page 1.*observed font not in catalog/).waitFor();
  await dialog.getByRole("checkbox", { name: /reviewed the candidate/i }).check();
  const fail = route => route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: "Synthetic save failed" }) });
  await page.route("**/api/draft_save", fail);
  await dialog.getByRole("button", { name: "Create private draft" }).click();
  await dialog.getByRole("alert").filter({ hasText: "Synthetic save failed" }).waitFor();
  assert.equal((await api("workspace", {})).drafts.length, baseline.drafts.length);
  await page.unroute("**/api/draft_save", fail);
  await dialog.getByRole("button", { name: "Create private draft" }).click();
  await page.getByRole("status").filter({ hasText: "Private draft created and verified" }).waitFor();
  const after = await api("workspace", {});
  const saved = after.drafts.at(-1);
  assert.equal(after.drafts.length, baseline.drafts.length + 1);
  const preview = await api("resume_preview", { id: saved.id, revision: saved.revision });
  assert.equal(preview.draft.children[0].text, "Reviewed candidate");
  await open();
  await upload("Replacement to undo");
  await dialog.getByText("0 sections").waitFor();
  await dialog.getByRole("checkbox", { name: /replace content in/i }).check();
  await dialog.getByRole("checkbox", { name: /reviewed the candidate/i }).check();
  await dialog.getByRole("button", { name: "Stage replacement" }).click();
  await dialog.waitFor({ state: "hidden" });
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  const afterUndo = await api("workspace", {});
  assert.equal(afterUndo.drafts.find(draft => draft.id === saved.id).revision, saved.revision);
  await open();
  await upload("Pending replacement");
  await dialog.getByText("0 sections").waitFor();
  await dialog.getByRole("checkbox", { name: /replace content in/i }).check();
  await dialog.getByRole("checkbox", { name: /reviewed the candidate/i }).check();
  await dialog.getByRole("button", { name: "Stage replacement" }).click();
  await dialog.waitFor({ state: "hidden" });
  await api("draft_save", { id: saved.id, name: saved.name, folderId: saved.folderId,
    children: [{ id: "concurrent-source", type: "header", text: "Concurrent save" }],
    design: saved.design, revision: saved.revision });
  const newer = await api("workspace", {});
  const concurrent = newer.drafts.find(draft => draft.id === saved.id);
  assert.equal(concurrent.revision, saved.revision + 1);
  const conflict = page.waitForResponse(r => r.url().endsWith("/api/draft_save") && r.status() === 400);
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await conflict;
  const afterConflict = await api("workspace", {});
  const unchanged = afterConflict.drafts.find(draft => draft.id === saved.id);
  assert.equal(unchanged.revision, concurrent.revision);
  assert.equal(unchanged.children[0].text, "Concurrent save");

  // Do not carry the deliberately unsaved stale replacement into raw file review.
  await page.close();
  page = await browser.newPage({ viewport: { width: 1440, height: 1024 } });
  await page.goto(new URL("/resumes", origin).href);
  dialog = page.getByRole("dialog", { name: "Import resume" });
  const rawUpload = (selected) => dialog.getByLabel("Extracted resume evidence").setInputFiles(selected);
  const beforeRaw = await api("workspace", {});
  async function saveCandidate(name) {
    await dialog.getByLabel("Draft name").fill(name);
    await dialog.getByRole("checkbox", { name: /reviewed the candidate/i }).check();
    await dialog.getByRole("button", { name: "Create private draft" }).click();
    await dialog.waitFor({ state: "hidden" });
    await page.getByRole("status").filter({ hasText: "Private draft created and verified" }).waitFor();
    const saved = (await api("workspace", {})).drafts.find(draft => draft.name === name);
    assert(saved, "review created the named private draft");
    await page.reload();
    const exact = await api("resume_preview", { id: saved.id, revision: saved.revision });
    assert.equal(exact.draft.revision, saved.revision);
    return flatten(exact.draft.children);
  }
  await open();
  await rawUpload(file("standalone.tex", document(String.raw`\section{Experience}
\input{roles}`)));
  await dialog.getByRole("alert").filter({ hasText: "Add missing content before continuing" }).waitFor();
  assert.equal(await dialog.getByRole("button", { name: "Create private draft" }).count(), 0);
  await dialog.getByLabel("Add project asset and retry").setInputFiles(file("roles.tex",
    String.raw`\item Built \textbf{fictional systems} with \href{https://example.com/resume}{portfolio}`));
  await dialog.getByText("1 sections").waitFor();
  const tex = await saveCandidate("Recovered standalone TeX");
  assert(tex.some(node => node.type === "bullet" && node.richText?.some(run => run.text === "fictional systems" && run.bold)));
  assert(tex.some(node => node.richText?.some(run => run.text === "portfolio" && run.href === "https://example.com/resume")));
  const zipExport = process.env.FIDELITY_ZIP_EXPORT === "1";
  await open();
  await rawUpload(file("fictional.zip", storedZip({
    "nested/main.tex": document(String.raw`\section{Skills}
\input{skill}`),
    "nested/skill.tex": (zipExport ? String.raw`\item Recovered archive skill
\item View the \href{https://example.com/archive-proof}{archive proof}` : String.raw`\item Recovered archive skill`),
    "other.tex": document("Wrong archive entry"),
  }), "application/zip"));
  await dialog.getByText("Choose the document entry").waitFor();
  assert.equal(await dialog.getByRole("button", { name: "Create private draft" }).count(), 0);
  await dialog.getByRole("button", { name: "nested/main.tex", exact: true }).click();
  await dialog.getByText("1 sections").waitFor();
  const zipped = await saveCandidate("Chosen ZIP entry");
  assert(zipped.some(node => node.type === "bullet" && node.text === "Recovered archive skill"));
  assert(!zipped.some(node => node.text.includes("Wrong archive entry")));
  assert.equal((await api("workspace", {})).drafts.length, beforeRaw.drafts.length + 2);
  if (zipExport) {
    const expected = ["Skills", "Recovered archive skill", "View the archive proof"];
    const excluded = "Wrong archive entry";
    const url = "https://example.com/archive-proof";
    assert.deepEqual(zipped.map(node => [node.type, node.text]), [
      ["section", expected[0]], ["list", ""], ["bullet", expected[1]], ["bullet", expected[2]],
    ]);
    const saved = (await api("workspace", {})).drafts.find(draft => draft.name === "Chosen ZIP entry");
    assert(saved);
    await page.goto(new URL("/resumes/" + saved.id, origin).href);
    await page.getByText("Saved · Rev " + saved.revision, { exact: true }).waitFor();
    const preview = page.locator(".preview-frame .resume-sheet");
    await preview.locator(".sheet-block").first().waitFor();
    assert.equal(await preview.count(), 1, "The short selected entry fits the default paper");
    assert.equal(await preview.getByRole("link", {name:"archive proof",exact:true}).getAttribute("href"), url);
    const ordered = (text) => {
      const normalized = text.replace(/\s+/g, " ");
      let cursor = 0;
      for (const phrase of expected) {
        const next = normalized.indexOf(phrase.toLowerCase(), cursor);
        assert(next >= cursor, "Missing or out-of-order witness: " + phrase);
        cursor = next + phrase.length;
      }
      assert(!normalized.includes(excluded.toLowerCase()), "Nonselected ZIP entry leaked");
    };
    ordered((await preview.innerText()).toLowerCase());
    const dir = mkdtempSync(join(tmpdir(),"zip-pdf-proof-"));
    try {
      await page.getByRole("button", { name: "Export PDF" }).click();
      const link = page.getByRole("link", {name:"Download PDF"});
      await link.waitFor({timeout:90000});
      const downloaded = page.waitForEvent("download");
      await link.click();
      const pdf = join(dir,"download.pdf");
      await (await downloaded).saveAs(pdf);
      const inspect = spawnSync(process.env.PYTHON || "python3", ["-c", `
import fitz,json,sys
doc=fitz.open(sys.argv[1])
assert len(doc)==1, "Expected one PDF page"
p=doc[0]
print(json.dumps({"text":p.get_text(),"size":[p.rect.width,p.rect.height],
 "links":[dict(uri=link["uri"],rect=list(link["from"])) for link in p.get_links() if "uri" in link],
 "label":[list(r) for r in p.search_for("archive proof")]}))
`, pdf], {encoding:"utf8"});
      assert.equal(inspect.status,0, inspect.stderr || String(inspect.error));
      const proof = JSON.parse(inspect.stdout);
      ordered(proof.text.toLowerCase());
      const wanted = saved.design.paper === "Letter" ? [612,792] : [595.27559,841.88976];
      for (const [i, value] of proof.size.entries()) assert(Math.abs(value-wanted[i]) < 0.1, "Physical paper size changed");
      const [annotation] = proof.links.filter(link => link.uri === url);
      assert(annotation && proof.label.some(([x0,y0,x1,y1]) =>
        annotation.rect[0] < x1 && annotation.rect[1] < y1 && annotation.rect[2] > x0 && annotation.rect[3] > y0),
        "Expected URI annotation over the authored label");
      const after = await api("resume_preview", {id:saved.id,revision:saved.revision});
      assert.equal(after.draft.revision,saved.revision);
      assert.deepEqual(flatten(after.draft.children),zipped);
      console.log("Synthetic nested ZIP kept selected text order, annotated link, paper, and revision in the downloaded PDF.");
    } finally { rmSync(dir,{recursive:true,force:true}); }
  }
} finally { await browser.close(); }
