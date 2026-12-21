import { mkdir } from "node:fs/promises";
import assert from "node:assert/strict";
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
const baseline = await api("workspace", {});
const browser = await chromium.launch({ executablePath: process.env.CHROME || "/usr/bin/chromium", args: ["--no-sandbox"] });
try {
  const mobile = await browser.newPage({ viewport: { width: 320, height: 568 }, reducedMotion: "reduce" });
  await mobile.goto(new URL("/resumes", origin).href);
  const mobileOpener = mobile.getByRole("button", { name: "Import", exact: true });
  await mobileOpener.focus();
  await mobile.keyboard.press("Enter");
  const mobileDialog = mobile.getByRole("dialog", { name: "Import resume" });
  await mobileDialog.waitFor();
  await mobileDialog.getByLabel("Extracted resume evidence").setInputFiles(fixture("Fictional mobile review"));
  await mobileDialog.getByText("0 sections").waitFor();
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
  const page = await browser.newPage({ viewport: { width: 1440, height: 1024 } });
  await page.goto(new URL("/resumes", origin).href);
  const open = () => page.getByRole("button", { name: "Import", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Import resume" });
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
} finally { await browser.close(); }
