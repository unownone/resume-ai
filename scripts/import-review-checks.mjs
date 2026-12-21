import assert from "node:assert/strict";
import { crc32 } from "node:zlib";
import { mkdir } from "node:fs/promises";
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
  const mobile = await browser.newPage({ viewport: { width: 320, height: 568 }, colorScheme: "dark", reducedMotion: "reduce", isMobile: true, hasTouch: true });
  await mobile.goto(new URL("/resumes", origin).href);
  const mobileOpener = mobile.getByRole("button", { name: "Import", exact: true });
  await mobileOpener.focus();
  await mobile.keyboard.press("Enter");
  const mobileDialog = mobile.getByRole("dialog", { name: "Import resume" });
  await mobileDialog.waitFor();
  const mobileState = state => mobileDialog.locator('.transfer-state[data-state="' + state + '"]').waitFor();
  const mobileInput = mobileDialog.getByLabel("Extracted resume evidence");
  await mobile.locator(".shell.dark").waitFor();
  await mobileState("empty");
  const paperColor = node => getComputedStyle(node).backgroundColor;
  assert.equal(await mobileDialog.locator(".transfer-paper").evaluate(paperColor), "rgb(255, 255, 255)");
  await mobileInput.setInputFiles(file("broken.json", "{", "application/json"));
  await mobileState("retry");
  const longName = "fictional-resume-with-an-intentionally-unbroken-long-filename-for-testing-320-pixel-layout.tex";
  await mobileInput.setInputFiles(file(longName, document("\\input{roles}\n\\input{education}\n\\input{projects}")));
  await mobileState("blocked");
  await mobileDialog.getByText(longName, { exact: true }).waitFor();
  assert.equal(await mobileDialog.locator(".transfer-finding[data-state=blocked]").count(), 3);
  assert.ok(await mobileDialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  if (process.env.TRANSFER_EDITOR_SCREENSHOTS === "1") {
    await mkdir("transfer-editor-screenshots", { recursive: true });
    await mobileDialog.getByText(longName, { exact: true }).scrollIntoViewIfNeeded();
    await mobile.screenshot({ path: "transfer-editor-screenshots/editor-320-blocked.png", animations: "disabled" });
  }
  await mobileInput.setInputFiles(file("clean.json", JSON.stringify({ format: "pdf", rows: [{ sourceId: "clean", kind: "header", runs: [{ text: "Fictional clean candidate" }] }] }), "application/json"));
  await mobileState("success");
  await mobileInput.setInputFiles(fixture("Fictional mobile review"));
  await mobileState("warning");
  await mobileDialog.getByText("0 sections").waitFor();
  const paper = mobileDialog.locator(".preview-frame .resume-sheet").first();
  await paper.waitFor();
  assert.equal(await paper.evaluate(paperColor), "rgb(255, 255, 255)");
  await mobileDialog.getByLabel("Draft name").focus();
  const action = mobileDialog.getByRole("button", { name: "Create private draft", exact: true });
  assert.equal(await action.isEnabled(), false);
  await mobile.setViewportSize({ width: 320, height: 460 });
  const box = await action.boundingBox();
  assert.ok(box && box.height >= 44 && box.y + box.height <= 461, JSON.stringify(box));
  if (process.env.TRANSFER_EDITOR_SCREENSHOTS === "1") {
    await mkdir("transfer-editor-screenshots", { recursive: true });
    await mobile.screenshot({ path: "transfer-editor-screenshots/editor-320.png", animations: "disabled" });
  }
  await mobile.keyboard.press("Escape");
  await mobileDialog.waitFor({ state: "hidden" });
  await mobileOpener.evaluate(el => el.focus === undefined ? false : el === document.activeElement).then(value => {
    if (!value) return mobile.waitForFunction(() => document.activeElement?.textContent?.trim() === "Import");
  });
  await mobile.close();
  let page = await browser.newPage({ viewport: { width: 1440, height: 1024 } });
  await page.addInitScript(() => {
    const originalFetch = window.fetch.bind(window);
    window.fetch = (url, options) => {
      if (typeof url === "string" && url.endsWith("/api/import_stage") &&
          typeof options?.body === "string" && options.body.includes("Cancelled candidate")) {
        const signal = options?.signal;
        if (signal) {
          document.documentElement.dataset.importReviewCancellation = "attached";
          signal.addEventListener("abort", () => {
            document.documentElement.dataset.importReviewCancellation = "aborted";
          }, { once: true });
        }
      }
      return originalFetch(url, options);
    };
  });
  await page.goto(new URL("/resumes", origin).href);
  const open = () => page.getByRole("button", { name: "Import", exact: true }).click();
  let dialog = page.getByRole("dialog", { name: "Import resume" });
  const upload = (label) => dialog.getByLabel("Extracted resume evidence").setInputFiles(fixture(label));
  await open();
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  await page.route("**/api/import_stage", async route => {
    if (route.request().postData()?.includes("Cancelled candidate")) {
      await pending;
      await route.continue().catch(() => {}); // The read-only fetch was canceled by the UI.
      return;
    }
    await route.continue();
  });
  await dialog.getByRole("status").filter({ hasText: "· Choose file" }).waitFor();
  await dialog.getByRole("status").evaluate(el => {
    window.__transferAnnouncements = [];
    new MutationObserver(() => window.__transferAnnouncements.push(el.textContent))
      .observe(el, { childList: true, characterData: true, subtree: true });
  });
  await upload("Cancelled candidate");
  await dialog.getByRole("status").filter({ hasText: "· Match" }).waitFor();
  assert.equal(await dialog.locator(".transfer-skeleton").count(), 1);
  assert.equal(await dialog.locator(".transfer-sparkle").count(), 1);
  const announcements = await page.evaluate(() => window.__transferAnnouncements);
  assert.equal(announcements.filter(value => value.includes("· Match")).length, 1);
  await page.waitForFunction(() => document.documentElement.dataset.importReviewCancellation === "attached");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await page.waitForFunction(() => document.documentElement.dataset.importReviewCancellation === "aborted");
  release();
  await dialog.waitFor({ state: "hidden" });
  assert.equal((await api("workspace", {})).drafts.length, baseline.drafts.length);
  await open();
  await upload("Reviewed candidate");
  await dialog.getByText("0 sections").waitFor();
  assert.equal(await dialog.locator(".transfer-skeleton,.transfer-sparkle").count(), 0);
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
  await open();
  await rawUpload(file("fictional.zip", storedZip({
    "nested/main.tex": document(String.raw`\section{Skills}
\input{skill}
\includegraphics{avatar.png}`).replace("\\documentclass{article}", "\\documentclass{fictional-class}\n\\usepackage{fictional-style}\n\\setmainfont{FictionalFont}"),
    "nested/skill.tex": String.raw`\item Recovered archive skill`,
    "other.tex": document("Wrong archive entry"),
  }), "application/zip"));
  await dialog.getByText("Choose the document entry").waitFor();
  assert.equal(await dialog.getByRole("button", { name: "Create private draft" }).count(), 0);
  await dialog.getByRole("button", { name: "nested/main.tex", exact: true }).click();
  await dialog.getByText("1 sections").waitFor();
  const diagnostics = dialog.getByRole("region", { name: "TeX project issues" });
  async function finding(line, message) {
    const card = diagnostics.locator('.transfer-finding[data-state="warning"]')
      .filter({ hasText: message });
    await card.getByText("Warning: nested/main.tex:" + line, { exact: true }).waitFor();
    await card.getByText(message, { exact: true }).waitFor();
  }
  await finding(1, "Class fictional-class missing · not applied; supported body still parsed");
  await finding(2, "Style fictional-style missing · not applied; supported body still parsed");
  await finding(3, "Font FictionalFont missing · configured resume font used");
  await finding(7, "avatar.png missing · photo omitted");
  await dialog.getByLabel("Project-relative recovery path (optional)").fill("nested/avatar.png");
  await dialog.getByLabel("Add project asset and retry").setInputFiles(file("avatar.png",
    Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jH94AAAAASUVORK5CYII=", "base64"), "image/png"));
  await finding(7, "nested/avatar.png found · photo not automatically applied");
  await dialog.getByText("Document entry: nested/main.tex", { exact: true }).waitFor();
  const zipped = await saveCandidate("Chosen ZIP entry");
  assert(zipped.some(node => node.type === "bullet" && node.text === "Recovered archive skill"));
  assert(!zipped.some(node => node.text.includes("Wrong archive entry")));
  assert.equal((await api("workspace", {})).drafts.length, beforeRaw.drafts.length + 2);
  console.log("Shared import dialog: mobile keyboard/focus, abortable staging, JSON review and conflict, TeX recovery, explicit ZIP entry and exact private reload verified.");
} finally { await browser.close(); }
