import { documentAction } from "./workspace-menu-helpers.mjs";
// Local integration: browser edits must not persist until the single explicit save.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
const base = new URL(process.env.BASE_URL || "http://127.0.0.1:5173");
assert(["127.0.0.1", "localhost", "[::1]"].includes(base.hostname));
const browser = await chromium.launch({ executablePath: process.env.CHROME || "/usr/bin/chromium", args: ["--no-sandbox"] });
const post = async (name, input) => {
  const r = await fetch(new URL("/api/" + name, base), {
    method: "POST", headers: { Authorization: "Bearer dev", "Content-Type": "application/json" }, body: JSON.stringify(input),
  });
  assert.equal(r.ok, true, await r.clone().text());
  return r.json();
};
try {
  const page = await browser.newPage({ viewport: { width: 1350, height: 880 }, reducedMotion: "reduce" });
  page.setDefaultTimeout(12_000);
  const before = (await post("workspace", {})).drafts[0];
  let writes = 0;
  page.on("request", r => { if (r.url().endsWith("/api/draft_save")) writes++; });
  page.on("dialog", d => d.accept());
  page.on("pageerror", error => console.error(error.message));
  await page.goto(base.href);
  const field = page.locator(".edit-field textarea:visible, .edit-field input[type=text]:visible").first();
  const save = page.locator("[data-slot=editor-save]");
  const undo = page.getByRole("button", { name: "Undo", exact: true });
  const redo = page.getByRole("button", { name: "Redo", exact: true });
  await field.waitFor().catch(async (error) => { console.error((await page.locator("body").innerText()).slice(0,1000)); throw error; });
  const original = await field.inputValue();
  await field.fill("Synthetic local edit, not yet shared");
  await page.getByText("Unsaved changes").waitFor();
  await page.waitForTimeout(650); // Old implementation wrote after 450 ms.
  assert.equal(writes, 0);
  assert.equal((await post("workspace", {})).drafts.find(d => d.id === before.id)?.revision, before.revision);
  await undo.press("Enter");
  assert.equal(await field.inputValue(), original);
  assert.equal(await save.count(), 0, "Save is not offered when the working copy matches the saved revision");
  await redo.press("Enter");
  assert.equal(await field.inputValue(), "Synthetic local edit, not yet shared");

  await page.reload();
  assert.equal(await field.inputValue(), "Synthetic local edit, not yet shared");
  assert.equal(writes, 0);
  const saved = page.waitForResponse(r => r.url().endsWith("/api/draft_save") && r.ok());
  await save.click();
  await saved;
  await page.getByText("Saved · Rev " + (before.revision + 1), { exact:true }).waitFor();
  assert.equal(writes, 1);
  await field.fill("Another working edit");
  await undo.press("Enter");
  await field.fill("A different edit");
  assert.equal(await redo.isDisabled(), true, "a new branch of edits drops redo");
  await documentAction(page, "Discard edits");
  assert.equal(await field.inputValue(), "Synthetic local edit, not yet shared");
  assert.equal(writes, 1);
  console.log("Explicit save, local edit recovery, undo, redo and discard passed");
} finally {
  await browser.close();
}
