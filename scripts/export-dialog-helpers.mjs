import assert from "node:assert/strict";

const labels = { pdf: "PDF", docx: "Word", latex: "LaTeX" };
export function exportTrigger(page) {
  return page.getByRole("button", { name: "Export resume", exact: true });
}
export function exportDialog(page) {
  return page.getByRole("dialog", { name: "Export resume", exact: true });
}
export async function selectFormat(dialog, value) {
  const radio = dialog.getByRole("radio", { name: labels[value], exact: true });
  await radio.waitFor();
  if (!(await radio.isChecked())) await radio.locator("xpath=..").click();
  assert.equal(await radio.isChecked(), true);
}
export async function setDisclosure(dialog, name, open = true) {
  const button = dialog.getByRole("button", { name: name instanceof RegExp ? name : new RegExp("^" + name) });
  const expanded = await button.getAttribute("aria-expanded");
  if ((expanded === "true") !== open) await button.click();
  assert.equal(await button.getAttribute("aria-expanded"), String(open));
}
/** A new filename, format or projection must revoke the old blob, even when
 * the replacement is pre-prepared before the test sees the intermediate UI. */
export async function assertRevoked(page, url) {
  assert.match(url, /^blob:/u);
  await page.waitForFunction(async path => {
    try { await fetch(path); return false; } catch { return true; }
  }, url, { timeout: 15_000 });
}
