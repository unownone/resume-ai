// Synthetic, loopback-only acceptance for the Destiny workspace chrome and
// dashboard drop region. Selecting files must not mutate or publish a draft.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
const base = new URL(process.env.BASE_URL || "http://127.0.0.1:5253");
assert(["127.0.0.1", "localhost", "[::1]"].includes(base.hostname));
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
const call = async (name, input = {}) => {
  const response = await fetch(new URL("/api/" + name, base), {
    method: "POST",
    headers: {
      Authorization: "Bearer dev",
      "Content-Type": "application/json",
      Origin: base.origin,
    },
    body: JSON.stringify(input),
  });
  assert(response.ok, await response.clone().text());
  return response.json();
};
try {
  const fixture = await call("workspace");
  const result = await call("draft_save", {
    name: "Workspace navigation fixture",
    folderId: fixture.folders[0].id,
    design: fixture.templates[0].design,
    children: [{ id: "nav-header", type: "header", text: "Fictional Person" }],
  });
  const draft = result.drafts.find(
    (d) => d.name === "Workspace navigation fixture",
  );
  assert(draft);
  const otherFolder =
    fixture.folders.find((f) => f.id !== draft.folderId) ??
    (
      await call("folder_save", { name: "Secondary navigation folder" })
    ).folders.at(-1);
  assert(otherFolder && otherFolder.id !== draft.folderId);
  const otherName = "Second folder navigation fixture";
  await call("draft_save", {
    name: otherName,
    folderId: otherFolder.id,
    design: fixture.templates[0].design,
    children: [
      { id: "other-header", type: "header", text: "Another Fictional Person" },
    ],
  });
  const owner = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    reducedMotion: "reduce",
  });
  const page = await owner.newPage();
  page.setDefaultTimeout(20_000);
  const errors = [],
    ownerWrites = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("request", (request) => {
    if (
      /\/api\/(draft_save|publish|public_save)$/u.test(
        new URL(request.url()).pathname,
      )
    )
      ownerWrites.push(request.url());
  });
  await page.goto(new URL("/connect", base).href);
  const skills = page.getByRole("link", { name: "Browse skills and installation steps" });
  await skills.waitFor();
  assert.equal(await skills.getAttribute("href"), "https://ikr.one/skills/resume-ai/");
  await page.goto(new URL("/resumes/" + draft.id, base).href);
  const title = page.getByRole("button", {
    name: "Resume actions for " + draft.name,
    exact: true,
  });
  await title.waitFor();
  assert.equal(
    await page.locator(".shell").getAttribute("data-scheme"),
    "paper",
  );
  await title.click();
  await page
    .getByRole("menuitem", { name: "Resume settings", exact: true })
    .waitFor();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Share", exact: true }).click();
  await page.getByRole("menu").waitFor();
  await page.keyboard.press("Escape");
  const rail = page.locator(".workspace-nav-rail");
  const canvas = page.locator(".canvas");
  await rail
    .getByRole("button", { name: "Collapse sidebar", exact: true })
    .click();
  await page.waitForFunction(
    () =>
      Math.abs(
        document.querySelector(".workspace-nav-rail").getBoundingClientRect()
          .width - 56,
      ) < 1,
  );
  const before = await canvas.boundingBox();
  await rail
    .getByRole("button", { name: "Browse folders", exact: true })
    .click();
  const peek = page.locator(".destiny-sidebar-peek");
  await peek.waitFor();
  const during = await canvas.boundingBox();
  assert.equal(during.x, before.x);
  assert.equal(during.width, before.width);
  await peek.getByRole("button", { name: "Close", exact: true }).click();
  await peek.waitFor({ state: "detached" });
  assert.equal((await canvas.boundingBox()).width, before.width);
  assert.equal(await rail.getAttribute("data-collapsed"), "true");
  await rail
    .getByRole("button", { name: "Expand sidebar", exact: true })
    .click();
  await page.waitForFunction(
    () =>
      document.querySelector(".workspace-nav-rail").getBoundingClientRect()
        .width > 200,
  );
  await rail.getByRole("button", { name: "Folders", exact: true }).click();
  assert.equal(
    await rail
      .getByRole("button", { name: "Folders", exact: true })
      .getAttribute("aria-expanded"),
    "false",
  );
  await rail.getByRole("button", { name: "Folders", exact: true }).click();
  await rail.getByRole("button", { name: "Settings", exact: true }).click();
  const settings = page.getByRole("dialog", { name: "Settings" });
  await settings.waitFor();
  assert.equal(
    await settings.getByRole("button", { name: /Grove|Orchid/ }).count(),
    0,
  );
  await settings.getByRole("button", { name: "Dark", exact: true }).click();
  assert.equal(
    await page.locator(".shell").getAttribute("data-scheme"),
    "paper",
  );
  await settings
    .getByRole("button", { name: "Close settings", exact: true })
    .click();
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await page
      .getByRole("button", { name: "Open navigation", exact: true })
      .click();
    await peek.waitFor();
    await peek.getByRole("button", { name: "Close", exact: true }).click();
    await peek.waitFor({ state: "detached" });
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    );
  }
  // Existing populated folder has a persistent compact picker.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page
    .getByRole("button", { name: "Resume AI home", exact: true })
    .click();
  await page
    .locator('[data-slot="file-drop-zone"][data-variant="compact"]')
    .waitFor();
  await page
    .getByRole("heading", { name: "All resumes", exact: true })
    .waitFor();
  await page.getByText(draft.name, { exact: true }).waitFor();
  await page.getByText(otherName, { exact: true }).waitFor();
  await page
    .locator(".workspace-dashboard-drop-region input[type=file]")
    .setInputFiles({
      name: "owner-review.json",
      mimeType: "application/json",
      buffer: Buffer.from(
        JSON.stringify({
          format: "other",
          rows: [
            {
              sourceId: "header",
              kind: "header",
              runs: [{ text: "Import Fictional Person" }],
            },
          ],
        }),
      ),
    });
  const ownerReview = page.getByRole("dialog", { name: "Import resume" });
  await ownerReview.waitFor();
  assert.equal(
    await ownerReview.locator(".transfer-state").getAttribute("data-state"),
    "selected",
  );
  assert.equal(
    (await ownerReview.locator(".transfer-state").innerText()).trim(),
    "File selected",
  );
  const syncedFile = await ownerReview
    .locator("#import-resume-file")
    .evaluate((el) => ({
      count: el.files?.length ?? 0,
      name: el.files?.[0]?.name ?? "",
    }));
  assert.deepEqual(syncedFile, { count: 1, name: "owner-review.json" });
  const readButtonBox = await ownerReview
    .getByRole("button", { name: "Read and review", exact: true })
    .boundingBox();
  const vpHeight = page.viewportSize()?.height ?? 0;
  assert.ok(
    readButtonBox && readButtonBox.y + readButtonBox.height <= vpHeight + 1,
    `Read and review button clipped: ${JSON.stringify({ readButtonBox, vpHeight })}`,
  );
  await ownerReview
    .getByRole("button", { name: "Read and review", exact: true })
    .click();
  // The compact review keeps creation destination inside Draft settings.
  const draftSettings = ownerReview.getByRole("button", {
    name: "Draft settings & actions",
  });
  await draftSettings.waitFor();
  assert.equal(await draftSettings.getAttribute("aria-expanded"), "false");
  await draftSettings.click();
  await ownerReview
    .getByText(fixture.folders[0].name + " · New private resume", {
      exact: true,
    })
    .waitFor();
  await ownerReview
    .getByRole("button", { name: "Cancel", exact: true })
    .click();
  await ownerReview.waitFor({ state: "hidden" });
  // Open a different folder tile. The global dashboard remains accessible,
  // but the folder view only shows resumes from the chosen folder.
  await page
    .locator(".workspace-folder-tiles")
    .getByRole("button")
    .filter({ has: page.getByText(otherFolder.name, { exact: true }) })
    .click();
  await page
    .getByRole("heading", { name: otherFolder.name, exact: true })
    .waitFor();
  await page.getByText(otherName, { exact: true }).waitFor();
  assert.equal(await page.getByText(draft.name, { exact: true }).count(), 0);
  assert.deepEqual(ownerWrites, []);
  assert.equal(
    await call("workspace").then(
      (w) => w.drafts.find((d) => d.id === draft.id).revision,
    ),
    draft.revision,
  );
  assert.deepEqual(errors, []);
  await owner.close();

  const guest = await browser.newContext({
    viewport: { width: 390, height: 800 },
    reducedMotion: "reduce",
  });
  const guestPage = await guest.newPage();
  guestPage.setDefaultTimeout(20_000);
  const writes = [];
  guestPage.on("request", (r) => {
    if (r.method() !== "GET" && /\/api\//u.test(new URL(r.url()).pathname))
      writes.push(r.url());
  });
  await guestPage.goto(new URL("/?guest-test", base).href);
  const region = guestPage.locator(".workspace-dashboard-drop-region");
  const zone = region.locator(
    '.workspace-import-zone.empty [data-slot="file-drop-zone"][data-variant="compact"]',
  );
  await zone.waitFor();
  await region.getByRole("button", { name: "Get your AI to start" }).click();
  await region.getByRole("button", { name: "Copy setup prompt" }).waitFor();
  const evidence = JSON.stringify({
    format: "other",
    rows: [
      {
        sourceId: "header",
        kind: "header",
        runs: [{ text: "Fictional Person" }],
      },
    ],
  });
  await region.evaluate((element, body) => {
    const dt = new DataTransfer();
    dt.items.add(
      new File([body], "fictional-drop.json", { type: "application/json" }),
    );
    element.dispatchEvent(
      new DragEvent("dragenter", {
        bubbles: true,
        cancelable: true,
        dataTransfer: dt,
      }),
    );
    element.dispatchEvent(
      new DragEvent("dragover", {
        bubbles: true,
        cancelable: true,
        dataTransfer: dt,
      }),
    );
    window.__fictionalDrop = dt;
  }, evidence);
  await region.locator('[data-slot="file-drop-overlay"]').waitFor();
  await region.evaluate((element) => {
    element.dispatchEvent(
      new DragEvent("drop", {
        bubbles: true,
        cancelable: true,
        dataTransfer: window.__fictionalDrop,
      }),
    );
    delete window.__fictionalDrop;
  });
  const review = guestPage.getByRole("dialog", { name: "Import resume" });
  await review.waitFor();
  await review
    .locator(".transfer-tile")
    .getByText("fictional-drop.json", { exact: true })
    .waitFor();
  assert.equal(
    await review
      .getByRole("button", { name: "Read and review", exact: true })
      .isEnabled(),
    true,
  );
  assert.equal(
    await review
      .getByRole("button", { name: "Create imported resume" })
      .count(),
    0,
    "mere file selection must not read or create",
  );
  assert.deepEqual(writes, []);
  await review.getByRole("button", { name: "Cancel", exact: true }).click();
  await review.waitFor({ state: "hidden" });
  const fileInput = zone.locator('input[type="file"]');
  await fileInput.setInputFiles({
    name: "not-supported.docx",
    mimeType:
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    buffer: Buffer.from("not a docx"),
  });
  await region
    .getByRole("alert")
    .filter({ hasText: "Word documents require extracted evidence JSON" })
    .waitFor();
  assert.equal(await review.isVisible(), false);
  await fileInput.setInputFiles({
    name: "fictional-picker.json",
    mimeType: "application/json",
    buffer: Buffer.from(evidence),
  });
  await review
    .locator(".transfer-tile")
    .getByText("fictional-picker.json", { exact: true })
    .waitFor();
  assert.deepEqual(writes, []);
  await review.getByRole("button", { name: "Cancel", exact: true }).click();
  await guest.close();
  console.log(
    "Workspace navigation, Paper appearance, 56px peek, mobile drawer, empty/populated import, drop and picker safety passed",
  );
} finally {
  await browser.close();
}
