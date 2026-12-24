// Fictional, loopback-only regression coverage of selected text, compact styling,
// responsive control placement, collapse, and persistence through the real app.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
const base = new URL(process.env.BASE_URL ?? "http://127.0.0.1:5253");
assert(["localhost", "127.0.0.1", "[::1]"].includes(base.hostname));
async function api(name, body) {
  const r = await fetch(new URL("/api/" + name, base), {
    method: "POST",
    headers: {
      Authorization: "Bearer dev",
      "Content-Type": "application/json",
      Origin: base.origin,
    },
    body: JSON.stringify(body),
  });
  assert(r.ok, await r.clone().text());
  return r.json();
}
const workspace = await api("workspace", {}),
  title = "Contextual fictional editor";
const { drafts } = await api("draft_save", {
  name: title,
  folderId: workspace.folders[0].id,
  design: { ...workspace.templates[0].design, font: "Inter" },
  children: [
    { id: "context-name", type: "header", text: "Avery Example" },
    {
      id: "context-work",
      type: "section",
      text: "Experience",
      kind: "experience",
      children: [
        {
          id: "context-role",
          type: "experience",
          text: "Example Studio",
          children: [
            {
              id: "context-list",
              type: "list",
              text: "",
              children: [
                {
                  id: "context-bullet",
                  type: "bullet",
                  text: "Wrote reliable evidence.",
                },
                {
                  id: "context-second",
                  type: "bullet",
                  text: "Another fictional result.",
                },
              ],
            },
          ],
        },
      ],
    },
    {
      id: "context-edu",
      type: "section",
      text: "Education",
      children: [
        { id: "context-school", type: "paragraph", text: "Example College" },
      ],
    },
  ],
});
const draft = drafts.find((d) => d.name === title);
assert(draft);
const browser = await chromium.launch({
  executablePath: process.env.CHROME ?? "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
try {
  const page = await (
    await browser.newContext({
      viewport: { width: 1440, height: 900 },
      reducedMotion: "reduce",
      permissions: ["clipboard-read", "clipboard-write"],
    })
  ).newPage();
  page.setDefaultTimeout(12000);
  let saves = 0;
  page.on("request", (r) => {
    if (r.url().endsWith("/api/draft_save")) saves++;
  });
  await page.goto(new URL("/resumes/" + draft.id, base).href);
  const toolbar = page.getByRole("toolbar", { name: "Text editing tools" });
  await toolbar.waitFor();
  assert.equal(await toolbar.count(), 1);
  assert.equal(await page.locator(".edit-field [role=toolbar]").count(), 0);
  const preview = page
    .locator('.preview-frame [data-block-id="context-bullet"]')
    .first();
  await preview.click();
  const bullet = page.locator("#field-context-bullet");
  await bullet.waitFor();
  async function select(text) {
    await bullet.focus();
    await bullet.evaluate((el, value) => {
      const from = el.value.indexOf(value);
      if (from < 0) throw Error("Text missing");
      el.setSelectionRange(from, from + value.length);
      el.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    }, text);
    await toolbar.getByRole("button", { name: "Bold", exact: true }).waitFor();
    await page.waitForFunction(
      () =>
        !document.querySelector("[role=toolbar] button[aria-label=Bold]")
          ?.disabled,
    );
  }
  await select("reliable");
  await toolbar.getByRole("button", { name: "Bold", exact: true }).click();
  await preview
    .locator("strong")
    .getByText("reliable", { exact: true })
    .waitFor();
  // Toggle nested italic without losing the existing bold mark.
  await select("reliable");
  assert.equal(
    await toolbar
      .getByRole("button", { name: "Italic", exact: true })
      .getAttribute("aria-pressed"),
    "false",
  );
  await toolbar.getByRole("button", { name: "Italic", exact: true }).click();
  await preview
    .locator("strong em, em strong")
    .getByText("reliable", { exact: true })
    .waitFor();
  await select("reliable");
  await toolbar.getByRole("button", { name: "Italic", exact: true }).click();
  await preview
    .locator("strong")
    .getByText("reliable", { exact: true })
    .waitFor();
  assert.equal(await preview.locator("em").count(), 0);
  await select("evidence");
  await toolbar
    .getByRole("button", { name: "Link selected text", exact: true })
    .click();
  const linkInput = page
    .locator(".context-mark-prompt")
    .getByRole("textbox", { name: "Link selected text", exact: true });
  await linkInput.fill("javascript:alert(1)");
  assert(
    await page
      .locator(".context-mark-prompt")
      .getByRole("button", { name: "Apply", exact: true })
      .isDisabled(),
  );
  await linkInput.fill("https://example.test/evidence_(notes)");
  await page
    .locator(".context-mark-prompt")
    .getByRole("button", { name: "Apply", exact: true })
    .click();
  await preview.getByRole("link", { name: "evidence", exact: true }).waitFor();
  assert.equal(
    await preview
      .getByRole("link", { name: "evidence", exact: true })
      .getAttribute("href"),
    "https://example.test/evidence_(notes)",
  );
  await select("Wrote");
  await toolbar
    .getByRole("button", { name: "Color selected text", exact: true })
    .click();
  await page
    .locator(".context-mark-prompt")
    .getByRole("textbox", { name: "Color selected text", exact: true })
    .fill("#aa2233");
  await page
    .locator(".context-mark-prompt")
    .getByRole("button", { name: "Apply", exact: true })
    .click();
  await preview.getByText("Wrote", { exact: true }).waitFor();
  await select("Wrote");
  await toolbar
    .getByRole("button", { name: "Size selected text (pt)", exact: true })
    .click();
  await page
    .locator(".context-mark-prompt")
    .getByRole("spinbutton", { name: "Size selected text (pt)", exact: true })
    .fill("11.5");
  await page
    .locator(".context-mark-prompt")
    .getByRole("button", { name: "Apply", exact: true })
    .click();
  const selected = page.locator(".edit-field.chosen");
  assert.equal(await selected.locator("#field-context-bullet").count(), 1);
  await toolbar
    .getByRole("button", { name: "Block style", exact: true })
    .click();
  const dock = page.locator("[data-slot=responsive-inspector]");
  await dock.waitFor();
  await dock.getByRole("button", { name: /^Font: / }).click();
  await dock.getByRole("searchbox", { name: "Search fonts" }).fill("Inter");
  await dock.getByRole("button", { name: "Inter", exact: true }).click();
  await dock.getByRole("button", { name: "Align right", exact: true }).click();
  await dock
    .getByRole("button", { name: "Italic: Inherit", exact: true })
    .click();
  await dock.getByRole("button", { name: "Italic: On", exact: true }).click();
  await dock
    .getByRole("button", { name: "Italic: Off", exact: true })
    .waitFor();
  await dock
    .getByRole("button", { name: "Advanced typography", exact: true })
    .click();
  await dock.getByLabel("Line height", { exact: true }).fill("1.3");
  await dock.getByRole("button", { name: "Done", exact: true }).click();
  await dock.waitFor({ state: "detached" });
  // No draft writes while editing; block actions respect dirty guard.
  await toolbar.getByRole("button", { name: "More block actions" }).click();
  assert(
    await page
      .getByRole("button", { name: "Copy block ID", exact: true })
      .isDisabled(),
  );
  await page.keyboard.press("Escape");
  assert.equal(saves, 0);
  const save = page.getByRole("button", { name: "Save draft", exact: true });
  const write = page.waitForResponse(
    (r) => r.url().endsWith("/api/draft_save") && r.ok(),
  );
  await save.click();
  await write;
  assert.equal(saves, 1);
  const next = (await api("workspace", {})).drafts.find(
    (d) => d.id === draft.id,
  );
  const saved = next.children[1].children[0].children[0].children[0];
  assert.equal(saved.text, "Wrote reliable evidence.");
  assert(saved.richText.some((r) => r.text === "reliable" && r.bold));
  assert(
    saved.richText.some(
      (r) =>
        r.text === "evidence" &&
        r.href === "https://example.test/evidence_(notes)",
    ),
  );
  assert(
    saved.richText.some(
      (r) => r.text === "Wrote" && r.color === "#aa2233" && r.sizePt === 11.5,
    ),
  );
  assert.equal(saved.typography.font, "Inter");
  assert.equal(saved.typography.align, "right");
  assert.equal(saved.typography.italic, false);
  assert.equal(saved.typography.lineHeight, 1.3);
  // Collapse intrinsic height and hidden stale range, then reopen with exact text.
  const branch = page
    .locator(".editor-branch-toggle")
    .filter({ hasText: "Example Studio" });
  await branch.click();
  assert.equal(await branch.getAttribute("aria-expanded"), "false");
  const branchId = await branch.getAttribute("aria-controls");
  await page.locator('[id="' + branchId + '"]').waitFor({ state: "hidden" });
  assert(
    await branch.evaluate(
      (el) =>
        el.parentElement.getBoundingClientRect().height <=
        el.getBoundingClientRect().height + 2,
    ),
  );
  assert(
    await toolbar
      .getByRole("button", { name: "Bold", exact: true })
      .isDisabled(),
  );
  await branch.click();
  await bullet.waitFor();
  assert.match(await bullet.inputValue(), /\*\*reliable\*\*/);
  // Copy exact saved reference via compact palette.
  await bullet.focus();
  await toolbar.getByRole("button", { name: "More block actions" }).click();
  await page
    .getByRole("button", { name: "Copy block ID", exact: true })
    .click();
  const ref = await page.evaluate(() => navigator.clipboard.readText());
  const result = await api("block_get", { reference: ref });
  assert.equal(result.node.id, "context-bullet");
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await select("reliable");
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      width,
    );
    await toolbar
      .getByRole("button", { name: "Block style", exact: true })
      .click();
    const sheet = page.locator("[data-slot=responsive-inspector-sheet]");
    await sheet.waitFor();
    await page.waitForFunction(() => {
      const el = document.querySelector(
        "[data-slot=responsive-inspector-sheet]",
      );
      return el && Math.abs(el.getBoundingClientRect().width - innerWidth) <= 2;
    });
    await sheet
      .getByRole("button", { name: "Close inspector", exact: true })
      .click();
    await sheet.waitFor({ state: "detached" });
    await toolbar.getByRole("button", { name: "More block actions" }).click();
    const palette = page.locator("[data-slot=editor-action-palette]");
    await palette.waitFor();
    assert(
      await palette
        .getByRole("button", { name: "Strikethrough", exact: true })
        .isVisible(),
    );
    assert((await palette.boundingBox()).width <= width);
    const copy = palette.getByRole("button", {
        name: "Copy block ID",
        exact: true,
      }),
      box = await copy.boundingBox();
    await copy.dispatchEvent("pointerdown", {
      pointerType: "touch",
      clientX: box.x + 10,
      clientY: box.y + 10,
      isPrimary: true,
      button: 0,
    });
    await page.waitForTimeout(550);
    await palette
      .getByRole("status")
      .getByText("Copy block ID", { exact: true })
      .waitFor();
    await copy.dispatchEvent("pointerup", {
      pointerType: "touch",
      button: 0,
      isPrimary: true,
    });
    await copy.dispatchEvent("click", { detail: 1 });
    await page.waitForTimeout(350);
    assert(await palette.isVisible());
    await page.keyboard.press("Escape");
    await palette.waitFor({ state: "detached" });
  }
  assert.equal(saves, 1);
  console.log(
    "Contextual editor: formatting, validated links, typography, dirty guard, explicit save, collapse, copied revision, phone sheets and hold passed.",
  );
} finally {
  await browser.close();
}
