import { documentAction, titleTrigger } from "./workspace-menu-helpers.mjs";
import { exportTrigger, exportDialog, selectFormat, setDisclosure, assertRevoked } from "./export-dialog-helpers.mjs";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
const base = new URL(process.env.BASE_URL ?? "http://127.0.0.1:5253");
assert(["localhost","127.0.0.1","[::1]"].includes(base.hostname));
const api = async (operation, payload) => {
  const r = await fetch(new URL("/api/" + operation, base), { method: "POST", headers: {
    Authorization: "Bearer dev", "Content-Type": "application/json", Origin: base.origin,
  }, body: JSON.stringify(payload) });
  assert(r.ok, await r.clone().text());
  return r.json();
};
const ws = await api("workspace", {});
const name = "Fictional lock browser fixture";
const saved = await api("draft_save", {
  name, folderId: ws.folders[0].id, design: ws.templates[0].design,
  children: [{ id: "lock-test-header", type: "header", text: "Avery Example" }],
});
const d = saved.drafts.find(item => item.name === name);
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? "/usr/bin/chromium", args: ["--no-sandbox"] });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(new URL("/resumes/" + d.id, base).href);
  const lock = async label => {
    await documentAction(page, "Resume settings");
    const wait = page.waitForResponse(r => r.url().endsWith("/api/draft_lock") && r.request().method() === "POST");
    await page.getByRole("button", { name: label, exact: true }).click();
    const r = await wait;
    assert(r.ok(), await r.text());
    await page.getByRole("dialog").waitFor({ state: "hidden" });
  };
  const title = titleTrigger(page);
  await title.waitFor();
  assert.equal(await title.getByRole("img", { name: /locked$/ }).count(), 0);
  await lock("Lock template");
  await title.getByRole("img", { name: "Template locked" }).waitFor();
  await page.getByText("Template locked. Edit the words here; formatting and structure stay fixed.").waitFor();
  await page.locator("#field-lock-test-header textarea").fill("Avery Revised");
  const reply = page.waitForResponse(r => r.url().endsWith("/api/draft_save") && r.ok());
  await page.getByRole("button", { name: "Save draft" }).click();
  await reply;
  await lock("Lock resume");
  await title.getByRole("img", { name: "Resume locked" }).waitFor();
  await page.goto(new URL("/resumes", base).href);
  const card = page.locator("button.open-doc").filter({ hasText: name });
  await card.getByRole("img", { name: "Resume locked" }).waitFor();
  await card.click();
  await page.getByText("Resume locked. You can still read the preview or export a PDF.").waitFor();
  assert.equal(await page.locator("[data-slot=editor-save]").count(),0);
  await page.getByRole("button",{name:"Share",exact:true}).click();
  assert(await page.getByRole("menuitem", { name: "Publish", exact: true }).isDisabled());
  await page.keyboard.press("Escape");
  assert(await exportTrigger(page).isEnabled());
  await page.reload();
  await page.getByText("Resume locked. You can still read the preview or export a PDF.").waitFor();
  await page.getByText("Avery Revised", { exact: true }).first().waitFor();
  await lock("Unlock");
  await title.getByRole("img", { name: /locked$/ }).waitFor({ state: "detached" });
  await page.goto(new URL("/resumes", base).href);
  await card.waitFor();
  assert.equal(await card.getByRole("img", { name: /locked$/ }).count(), 0);
  const final = (await api("workspace", {})).drafts.find(item => item.id === d.id);
  assert.equal(final.lockMode, undefined);
  assert.equal(final.children[0].text, "Avery Revised");
} finally {
  await browser.close();
}
