// Run against a fresh synthetic demo. No writes to the workspace.
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
const base = new URL(process.env.BASE_URL || "http://127.0.0.1:5253");
assert(
  ["127.0.0.1", "localhost", "[::1]"].includes(base.hostname),
  "Use a loopback demo",
);
const widths = [320, 360, 390, 760, 761, 820, 925, 926, 1170, 1171, 1440];
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    colorScheme: "light",
    reducedMotion: "reduce",
  });
  page.setDefaultTimeout(7000);
  const failures = [];
  page.on("pageerror", (e) => failures.push(e.message));
  const button = (name) => page.getByRole("button", { name, exact: true });
  const visible = (selector) =>
    page.locator(selector).first().waitFor({ state: "visible" });
  async function inspect(view) {
    for (const width of widths) {
      await page.setViewportSize({ width, height: width === 320 ? 568 : 900 });
      const issues = await page.evaluate(async () => {
        await new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        );
        const issues = [];
        for (const e of document.querySelectorAll(
          "html,.workspace-header,.tabs,.pane,.manage,.template,.template-list,.block-fields,.mobile-tabs,.preview-bar,[role=dialog],.doc-grid,.gallery,.template-entry,.private-template-grid,.private-template-card,.private-template-toolbar,.tpl-explore,.tpl-gallery,.tpl-card,.tpl-dataset",
        )) {
          if (e.clientWidth && e.scrollWidth > e.clientWidth + 1)
            issues.push(
              (e.className || e.tagName) +
                " " +
                e.scrollWidth +
                ">" +
                e.clientWidth,
            );
        }
        for (const tile of document.querySelectorAll(".template-list .template")) {
          const next = tile.nextElementSibling;
          if (next && next.offsetTop > tile.offsetTop && next.offsetTop < tile.offsetTop + tile.offsetHeight)
            issues.push("overlapping template rows");
        }
        for (const sample of document.querySelectorAll(".sample")) {
          const box = sample.getBoundingClientRect(),
            sheet = sample
              .querySelector(".resume-sheet")
              .getBoundingClientRect(),
            parent = sample.parentElement.getBoundingClientRect();
          if (
            box.height < 60 ||
            box.bottom > parent.bottom + 1 ||
            Math.abs(box.width - sheet.width) > 2 ||
            Math.abs(box.height - sheet.height) > 2
          ) {
            issues.push(
              "sample " +
                [
                  box.width,
                  box.height,
                  sheet.width,
                  sheet.height,
                  parent.height,
                ].map(Math.round),
            );
            break;
          }
        }
        return issues;
      });
      if (issues.length)
        failures.push(view + " at " + width + "px: " + issues.join(", "));
    }
  }
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto(base.href,{waitUntil:"domcontentloaded",timeout:30000});
  await page.locator(".shell .editor .pane .block").first().waitFor({state:"visible",timeout:30000});
  await page.evaluate(() => document.fonts.ready);
  await inspect("Content");
  await button("Add portrait").click();
  await page.getByRole("button", { name: "Add portrait", expanded: true }).waitFor();
  await page.getByLabel("Upload portrait").waitFor({ state: "visible" });
  await button("Add portrait").click();
  await page.getByLabel("Upload portrait").waitFor({ state: "hidden" });
  const checkZoomLabel = async () => {
    const reset = page.locator('.preview-zoom button[title="Reset zoom"]');
    const value = (await reset.textContent()).trim();
    assert.match(value, /^\d+%$/u);
    assert.equal(await reset.getAttribute("aria-label"), value + " · Reset zoom");
  };
  await checkZoomLabel();
  const field = page.locator('.edit-field [data-slot="textarea"]').first();
  await field.focus();
  await page.waitForFunction(() => {
    const style = getComputedStyle(document.activeElement);
    return style.outlineStyle === "none" && style.boxShadow.includes("inset") && !style.boxShadow.includes("),");
  });
  const inactive = page.locator('.edit-field:not(.chosen) :is(input,textarea):visible').first();
  await inactive.focus();
  const menu=page.getByRole("button",{name:"More block actions",exact:true});
  await menu.click();
  await page.getByRole("button",{name:"Copy block ID",exact:true}).click();
  await page.waitForFunction(async () =>
    (await navigator.clipboard.readText()).startsWith("resume-ai:v1:draft:"),
  );
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  await field.focus();
  await menu.click();
  await page.getByRole("button",{name:"Copy block ID",exact:true}).click();
  await page.waitForFunction(async old => (await navigator.clipboard.readText()) !== old,copied);
  await button("Design").click();
  const templateGroup = page.getByRole("button", { name: /^Template(?:\s|$)/ });
  assert.equal(await templateGroup.getAttribute("aria-expanded"), "false");
  await templateGroup.click();
  assert.equal(await templateGroup.getAttribute("aria-expanded"), "true");
  const gallery = button("Browse templates");
  assert.equal(await gallery.getAttribute("aria-expanded"), "false");
  assert.equal(await page.getByLabel("Upload portrait").count(), 0);
  await page.getByRole("searchbox", { name: "Find a template" }).waitFor({ state: "hidden" });
  await inspect("Design with templates closed");
  await gallery.click();
  await visible(".pane .template");
  await inspect("Design with templates open");
  await button("Next").click();
  await button("Previous").click();
  const filter = page.getByRole("searchbox", { name: "Find a template" });
  await filter.fill("no such design");
  await page.getByText("No matching templates.").waitFor();
  await filter.fill("Double Column");
  await visible(".template");
  await filter.fill("");
  await button("History").click();
  await visible(".tabs [aria-pressed=true]:text('History')");
  await button("Settings").click();
  await button("Dark").focus();
  await page.keyboard.press("Enter");
  await button("Close settings").click();
  await visible(".shell.dark");
  await checkZoomLabel();
  await inspect("History");
  await page.setViewportSize({ width: 390, height: 844 });
  await button("Preview").click();
  await visible(".editor.viewing .preview-frame");
  await button("Content").click();
  await visible(".editor.editing .pane");
  const open = button("Open navigation");
  await open.focus();
  await page.keyboard.press("Enter");
  await visible(".destiny-sidebar-peek");
  await page.keyboard.press("Escape");
  await page.waitForFunction(() =>
    document.activeElement.getAttribute("aria-label") === "Open navigation",
  );
  await open.click();
  await page.getByRole("dialog").getByRole("button", {name:"Resumes",exact:true}).click();
  await visible(".manage .doc-grid:not(.headings)");
  const search = page.getByRole("searchbox");
  await search.fill("no match 731905");
  await page.getByText("No matching resumes.").waitFor();
  await search.fill("");
  await inspect("Resumes");
  await button("New draft").click();
  await visible("[role=dialog] .template");
  await inspect("New draft");
  await page.keyboard.press("Escape");
  await page.locator("[role=dialog]").waitFor({ state: "detached" });
  await page.waitForFunction(() => document.activeElement?.textContent?.trim() === "New draft");
  await button("Templates").click();
  await page.waitForURL(/\/templates\/$/u);
  await visible(".tpl-explore .tpl-card");
  await inspect("Explore templates");
  assert.equal(await page.locator(".tpl-explore .tpl-thumbnail").first().evaluate(el=>getComputedStyle(el).transitionDuration),"0s");
  await page.getByRole("link",{name:"My templates",exact:true}).click();
  await page.waitForURL(/\/resumes\/templates$/u);
  await page.getByText("No saved templates yet.",{exact:true}).waitFor();
  await inspect("Private template shelf");
  assert.deepEqual(failures, []);
  console.log(
    "UI passed at " +
      widths.join(", ") +
      "px across Content, Design, History, Resumes, New draft and Templates. Checked keyboard, drawer focus, mobile preview, search, dark theme and reduced motion.",
  );
} finally {
  await browser.close();
}
