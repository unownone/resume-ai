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
  const initial = await call("workspace");
  const prefix = "Avery " + String(Date.now()).slice(-6);
  const folder = initial.folders[0];
  for (const suffix of ["Design", "Engineering", "Untouched"])
    await call("draft_save", {
      name: prefix + " " + suffix,
      folderId: folder.id,
      design: initial.templates[0].design,
      children: [{ id: "header", type: "header", text: "Fictional Person" }],
    });
  const page = await browser.newPage({
    viewport: { width: 1440, height: 940 },
    reducedMotion: "reduce",
  });
  page.setDefaultTimeout(45000);
  const button = (name) => page.getByRole("button", { name, exact: true });
  const click = async (name) => button(name).click();
  const search = page.getByRole("searchbox");
  const rows = page.locator(".doc-grid .open-doc");
  page.on("pageerror", (e) => console.log(e.message));
  page.on("response", (r) => {
    if (r.url().endsWith("draft_batch")) console.log("Batch", r.status());
  });
  await page.goto(new URL("/resumes", base).href);
  await search.fill(prefix);
  await click("Select");
  await rows.first().click();
  await rows.nth(1).click();
  await click("Tag as AI");
  await click("AI only");
  assert.equal(await rows.count(), 2);
  await click("Select");
  await click("Select all");
  if (process.env.ARCHIVE_SHOTS)
    await page.screenshot({ path: "/tmp/selection.png" });
  await page
    .getByRole("group", { name: "Resume actions", exact: true })
    .getByRole("button", { name: "Archive", exact: true })
    .click();
  await button("Select").waitFor();
  assert.equal(await rows.count(), 1);
  await click("Archive");
  await page.getByRole("heading", { name: "Archive", exact: true }).waitFor();
  await search.fill(prefix);
  assert.equal(await rows.count(), 2);
  assert((await rows.first().innerText()).includes("From " + folder.name));
  await click("Select");
  await rows.first().click();
  await click("Restore");
  await button("Select").waitFor();
  assert.equal(await rows.count(), 1);
  for (const width of [768, 390, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await page.waitForTimeout(400);
    await click("Select");
    await click("Select all");
    if (process.env.ARCHIVE_SHOTS)
      await page.screenshot({ path: "/tmp/archive-" + width + ".png" });
    assert(
      await page
        .locator(".manage")
        .evaluate((e) => e.scrollWidth <= e.clientWidth + 1),
    );
    await click("Delete");
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    await click("Cancel");
  }
  await click("Select");
  await click("Select all");
  await click("Delete");
  await click("Delete permanently");
  await page
    .getByText("Archive is empty.", { exact: true })
    .or(page.getByText("No matching resumes.", { exact: true }))
    .first()
    .waitFor();
  const result = (await call("workspace")).drafts.filter((d) =>
    d.name.startsWith(prefix),
  );
  assert.equal(result.length, 2);
  assert(result.every((d) => !d.archivedAt && d.folderId === folder.id));
  await page.setViewportSize({ width: 1440, height: 940 });
  await click("Resumes");
  await search.fill(prefix);
  await click("Select");
  await click("Select all");
  await click("Delete");
  const names = await page.locator(".resume-delete-list li").allTextContents();
  assert.deepEqual(names.sort(), result.map((d) => d.name).sort());
  await click("Delete permanently");
  await page.getByText("No matching resumes.", { exact: true }).waitFor();
  assert(
    !(await call("workspace")).drafts.some((d) => d.name.startsWith(prefix)),
  );
  console.log("Archive, restore and direct bulk deletion passed");
} finally {
  await browser.close();
}
