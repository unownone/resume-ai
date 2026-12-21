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
} finally { await browser.close(); }
