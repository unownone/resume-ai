// Approved sectioned design UX, using only fictional content on a fresh local workspace.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const origin = new URL(process.env.BASE_URL || "http://127.0.0.1:5253");
assert(["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname));
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium", args: ["--no-sandbox"],
});
const api = async (name, body) => {
  const response = await fetch(new URL("/api/" + name, origin), {
    method: "POST", headers: { authorization: "Bearer dev", "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  assert(response.ok, await response.clone().text());
  return response.json();
};
try {
  const workspace = await api("workspace", {});
  const { drafts } = await api("draft_save", {
    name: "Fictional design controls", folderId: workspace.folders[0].id,
    design: { font: "Inter", size: 10, gap: 7, margin: 12, paper: "A4", align: "left", color: "#a43245" },
    children: [
      { id: "design-title", type: "header", text: "Avery Example" },
      { id: "design-text", type: "paragraph", text: "Synthetic design check.", typography: { font: "Source Serif 4" } },
    ],
  });
  const draft = drafts.find(d => d.name === "Fictional design controls");
  assert(draft);
  for (const width of [1280, 390, 320]) {
    const page = await browser.newPage({ viewport: { width, height: 840 },
      reducedMotion: width === 320 ? "reduce" : "no-preference" });
    try {
      const errors = [];
      page.on("pageerror", error => errors.push(error.message));
      let saves = 0;
      page.on("request", request => { if (request.url().endsWith("/api/draft_save")) saves++; });
      await page.goto(new URL("/?draft=" + draft.id, origin).href);
      await page.getByRole("button", { name: "Design", exact: true }).click();
      const settings = page.locator(".workspace-design-settings");
      await settings.waitFor();
      const typography = settings.getByRole("button", { name: /^Typography/ });
      const pageGroup = settings.getByRole("button", { name: /^Page & spacing/ });
      const appearance = settings.getByRole("button", { name: /^Appearance/ });
      const template = settings.getByRole("button", { name: /^Template(?:\s|$)/ });
      assert.equal(await typography.getAttribute("aria-expanded"), "true");
      for (const group of [pageGroup, appearance, template])
        assert.equal(await group.getAttribute("aria-expanded"), "false");
      await pageGroup.press("Enter");
      await appearance.click();
      await template.click();
      for (const group of [typography, pageGroup, appearance, template])
        assert.equal(await group.getAttribute("aria-expanded"), "true");
      await settings.getByRole("button", { name: "Increase Body size", exact: true }).click();
      assert.match(await typography.innerText(), /10\.5 pt/);
      await settings.getByRole("button", { name: "Decrease Body size", exact: true }).click();
      await settings.getByRole("button", { name: "Page margins", exact: true }).click();
      await settings.getByRole("spinbutton", { name: "Top (mm)" }).waitFor();
      await appearance.click();
      await pageGroup.click();
      const pageSection = pageGroup.locator("xpath=../..");
      await page.waitForFunction(el => {
        const btn = el.querySelector("[data-slot=accordion-trigger]");
        return el.getBoundingClientRect().height <= btn.getBoundingClientRect().height + 3;
      }, await pageSection.elementHandle());
      assert.equal(await pageGroup.getAttribute("aria-expanded"), "false");
      assert.equal(await typography.getAttribute("aria-expanded"), "true");
      const trigger = settings.getByRole("button", { name: "Manage fonts", exact: true });
      await trigger.click();
      const dialog = page.getByRole("dialog", { name: "Manage fonts", exact: true });
      await dialog.waitFor();
      assert(await dialog.evaluate(el => Boolean(el.closest(".destiny"))), "The font manager must stay in the themed portal");
      assert(await dialog.evaluate(el => el.getBoundingClientRect().x >= -1 && el.getBoundingClientRect().right <= innerWidth + 1));
      await dialog.getByRole("button", { name: "Font assignments & licenses", exact: true }).click();
      await dialog.getByText("Source Serif 4", { exact: true }).waitFor();
      await dialog.getByRole("button", { name: "Google font: Inter", exact: true }).click();
      const choices = dialog.getByRole("group", { name: "Font choices" });
      assert.equal(await choices.getByRole("button", { name: "Inherit", exact: true }).count(), 0);
      await dialog.getByRole("searchbox", { name: "Search fonts", exact: true }).fill("Instrument Sans");
      await choices.getByRole("button", { name: "Instrument Sans", exact: true }).click();
      await dialog.getByRole("button", { name: "Done", exact: true }).click();
      await dialog.waitFor({ state: "hidden" });
      assert.match(await typography.innerText(), /Instrument Sans/);
      assert.equal(saves, 0, "Design changes remain staged until explicit save");
      assert.equal((await api("workspace", {})).drafts.find(d => d.id === draft.id).design.font, "Inter");
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, width + "px overflow");
      assert.deepEqual(errors, []);
      console.log("Design workspace passed", width);
    } finally { await page.close(); }
  }
} finally { await browser.close(); }
