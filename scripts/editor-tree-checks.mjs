// Browser checks mutate only a fresh, fictional localhost workspace.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const base = new URL(process.env.BASE_URL || "http://127.0.0.1:5253");
assert(["127.0.0.1", "localhost", "[::1]"].includes(base.hostname), "Use a fresh synthetic loopback demo");
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  page.setDefaultTimeout(10_000);
  await page.goto(base.href);
  await page.getByText("Alder · Senior designer", { exact: true }).first().waitFor();
  const pane = page.locator(".block-fields").filter({ has: page.getByRole("button", { name: "Rename section", exact: true }) });
  const oldRole = "Senior product designer, Alder | 2022 – Present";
  const styleTrigger = page.getByRole("button", { name: "Block style", exact: true });
  await styleTrigger.click();
  const style = page.locator("[data-slot=responsive-inspector]");
  await style.waitFor();
  assert(await style.isVisible());
  await style.getByRole("button",{name:/^Font: /}).click();
  await style.getByRole("searchbox",{name:"Search fonts"}).fill("Inter");
  await style.getByRole("button",{name:"Inter",exact:true}).click();
  await style.getByRole("button",{name:"Font: Inter",exact:true}).focus();
  await page.keyboard.press("Escape");
  await style.waitFor({ state: "hidden" });
  await styleTrigger.click();
  assert(await style.getByRole("button",{name:"Font: Inter",exact:true}).isVisible());
  await style.getByRole("button", { name: "Close inspector" }).click();
  await style.waitFor({ state: "hidden" });
  const managed = pane.first();
  // Renaming a flat legacy section must keep the suggestion and not auto-group.
  await managed.getByRole("button", { name: "Rename section", exact: true }).click();
  const firstRename = page.getByRole("dialog", { name: "Rename section" });
  await firstRename.locator('input[name="name"]').fill("Selected Experience");
  await firstRename.getByRole("button", { name: "Rename section", exact: true }).click();
  await managed.getByText("Grouping suggestion", { exact: true }).waitFor();
  assert.equal(await managed.locator(".editor-branch").count(), 0, "suggestion must not mutate the old tree");
  await managed.getByText("Grouping suggestion", { exact: true }).click();
  await managed.getByRole("button", { name: "Apply grouping", exact: true }).click();
  const employer = managed.getByRole("button", { name: oldRole, exact: true });
  await employer.waitFor();
  assert.equal(await employer.getAttribute("aria-expanded"), "true");
  const branch = employer.locator("..");
  const savedBullet = page.waitForResponse((response) =>
    response.url().endsWith("/api/draft_save") && response.ok() &&
    response.request().postData()?.includes("Built reliable workflows."),
  );
  await branch.getByRole("textbox", { name: "Bullet", exact: true }).first().fill("Built **reliable** workflows.");
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await savedBullet;
  const save = page.getByText(/^Saved.*Rev/).first();
  await save.waitFor();
  await managed.getByRole("button", { name: "Rename section", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Rename section" });
  await dialog.locator('input[name="name"]').fill("Professional Journey");
  await dialog.getByRole("button", { name: "Rename section", exact: true }).click();
  await page.getByRole("button", { name: "Professional Journey", exact: true }).first().waitFor();
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await page.waitForFunction(() => !![...document.querySelectorAll(".workspace-save-status")].find((e) => /^Saved.*Rev/.test(e.textContent)));
  await page.reload();
  await page.getByRole("button", { name: "Professional Journey", exact: true }).first().waitFor();
  const title = page.locator(".block-title").getByRole("button", { name: "Professional Journey", exact: true });
  if ((await title.getAttribute("aria-expanded")) === "false") await title.click();
  await page.locator(".resume-sheet").first().getByText("reliable", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Design", exact: true }).click();
  const size = page.getByRole("group", { name: "Body size", exact: true });
  const value = async () => Number((await size.locator("output").innerText()).replace(" pt", ""));
  const original = await value();
  const inc = size.getByRole("button", { name: "Increase Body size", exact: true });
  const dec = size.getByRole("button", { name: "Decrease Body size", exact: true });
  await inc.press("Enter"); await inc.press("Enter");
  assert.equal(await value(), original + 1);
  await dec.press("Enter"); await dec.press("Enter");
  assert.equal(await value(), original);
} finally {
  await browser.close();
}
