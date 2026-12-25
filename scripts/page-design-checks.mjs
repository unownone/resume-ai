import { exportTrigger, exportDialog, selectFormat, setDisclosure, assertRevoked } from "./export-dialog-helpers.mjs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";

const origin = new URL(process.env.BASE_URL || "http://127.0.0.1:5253");
assert(["127.0.0.1", "localhost", "[::1]"].includes(origin.hostname));
const tmp = mkdtempSync(join(tmpdir(), "resume-page-design-"));
const browser = await chromium.launch({ executablePath: process.env.CHROME || "/usr/bin/chromium", args: ["--no-sandbox"] });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 920 }, acceptDownloads: true });
  const endpoint = async (name, body) => {
    const r = await fetch(new URL("/api/" + name, origin), {
      method: "POST", headers: { authorization: "Bearer dev", "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const value = await r.json();
    assert(r.ok, JSON.stringify(value));
    return value;
  };
  const workspace = await endpoint("workspace", {});
  const name = "Fictional asymmetric margins";
  const { drafts } = await endpoint("draft_save", {
    name, folderId: workspace.folders[0].id,
    design: { font: "Inter", size: 10, gap: 7, margin: 16, paper: "A4", align: "left", color: "#884444",
      nameSize: 24.79, marginTop: 8.25, marginRight: 21.5, marginBottom: 35.5, marginLeft: 12.25,
      typography: { date: { size: 10.91, italic: false } } },
    children: [
      { id: "exact-header", type: "header", text: "Avery Example" },
      { id: "exact-role", type: "role", text: "Fictional Engineer", dates: "2020–2025" },
      ...Array.from({ length: 36 }, (_, i) => ({
        id: "fictional-" + i, type: "paragraph", text: ("Built fictional reporting tools and improved shared synthetic documentation. ").repeat(5),
      })),
    ],
  });
  const draft = drafts.find((item) => item.name === name);
  assert.equal(draft.design.nameSize, 24.79);
  await page.goto(new URL("?draft=" + draft.id, origin).href);
  const first = page.locator(".preview-frame .resume-sheet").first();
  await first.getByText("Avery Example", { exact: true }).waitFor();
  const pxPerMm = 96 / 25.4;
  const near = (actual, expected, tol = 0.01) => assert(Math.abs(actual - expected) < tol, `${actual} vs ${expected}`);
  const css = await first.evaluate((sheet) => {
    const style = getComputedStyle(sheet);
    const font = getComputedStyle(sheet.querySelector(".sheet-header"));
    const date = getComputedStyle(sheet.querySelector(".sheet-dates"));
    return { edges: [style.paddingTop, style.paddingRight, style.paddingBottom, style.paddingLeft].map(parseFloat),
      nameSize: parseFloat(font.fontSize), titleX: sheet.querySelector(".sheet-role").getBoundingClientRect().x,
      dateX: sheet.querySelector(".sheet-dates").getBoundingClientRect().x, dateStyle: date.fontStyle, dateSize: parseFloat(date.fontSize) };
  });
  const edges = [8.25, 21.5, 35.5, 12.25];
  css.edges.forEach((actual, i) => near(actual, edges[i] * pxPerMm));
  near(css.nameSize, 24.79 * 96 / 72);
  assert(css.dateX > css.titleX);
  assert.equal(css.dateStyle, "normal");
  near(css.dateSize, 10.91 * 96 / 72);
  const ink = await page.evaluate(async (value) => {
    const { capturePrintPages } = await import("/web/Preview.tsx");
    return (await capturePrintPages(value)).flatMap((entry) => entry.text)
      .find((run) => run.text === "2020–2025");
  }, draft);
  assert.equal(ink.italic, false);
  near(ink.fontSize, 10.91);
  assert.equal(ink.align, "right");
  const count = await page.locator(".preview-frame .resume-sheet").count();
  assert(count > 1);
  await exportTrigger(page).click();
  const link=exportDialog(page).getByRole("link", { name: "Download PDF",exact:true });
  await link.waitFor({timeout:90_000});
  const download = page.waitForEvent("download");
  await link.click();
  const pdf = join(tmp, "resume.pdf");
  await (await download).saveAs(pdf);
  const pdfInfo = execFileSync("pdfinfo", [pdf], { encoding: "utf8" });
  assert.match(pdfInfo, /Page size:\s+595\.[23]\d* x 841\.[89]\d* pts/u);
  assert.equal(Number(pdfInfo.match(/^Pages:\s+(\d+)/mu)?.[1]), count);
  const layout = execFileSync("pdftotext", ["-bbox", pdf, "-"], { encoding: "utf8" });
  const firstWord = layout.match(/<word xMin="([^"]+)" yMin="([^"]+)"[^>]*>Avery<\/word>/u);
  assert(firstWord);
  near(Number(firstWord[1]), 12.25 * 72 / 25.4, 2);
  near(Number(firstWord[2]), 8.25 * 72 / 25.4, 8);
  assert.match(layout, />2020–2025<\/word>/u);
  await exportDialog(page).getByRole("button", { name: "Close", exact: true }).click();
  await exportDialog(page).waitFor({state:"hidden"});
  await page.getByRole("button", { name: "Design", exact: true }).click();
  const pageGroup = page.getByRole("button", { name: /^Page & spacing/ });
  assert.equal(await pageGroup.getAttribute("aria-expanded"), "false");
  await pageGroup.click();
  assert.equal(await pageGroup.getAttribute("aria-expanded"), "true");
  const marginControl = page.getByRole("button", { name: "Page margins", exact: true });
  assert.equal(await marginControl.getAttribute("aria-expanded"), "false");
  assert.match(await marginControl.innerText(), /8.25 \/ 21.5 \/ 35.5 \/ 12.25 mm/u);
  await marginControl.focus();
  await marginControl.press("Enter");
  assert.equal(await marginControl.getAttribute("aria-expanded"), "true");
  const top = page.getByRole("spinbutton", { name: "Top (mm)", exact: true });
  const right = page.getByRole("spinbutton", { name: "Right (mm)", exact: true });
  assert.equal(await top.inputValue(), "8.25");
  assert.equal(await right.inputValue(), "21.5");
  await top.fill("9.25");
  await top.press("Enter");
  assert.match(await marginControl.innerText(), /9.25 \/ 21.5 \/ 35.5 \/ 12.25 mm/u);
  await top.fill("");
  await top.press("Enter");
  assert.match(await marginControl.innerText(), /16 \/ 21.5 \/ 35.5 \/ 12.25 mm/u);
  await marginControl.press("Space");
  assert.equal(await marginControl.getAttribute("aria-expanded"), "false");
  const typography = page.getByRole("button", { name: /^Typography/ });
  assert.equal(await typography.getAttribute("aria-expanded"), "true", "Opening Page & spacing must preserve Typography");
  const textStyles = page.getByRole("button", { name: "Text styles", exact: true });
  await textStyles.click();
  assert.equal(await textStyles.getAttribute("aria-expanded"), "true");
  const nameSize = page.getByRole("spinbutton", { name: "Name size (pt)", exact: true });
  await nameSize.fill("25.31");
  await nameSize.press("Enter");
  near(await first.locator(".sheet-header").evaluate((title) => parseFloat(getComputedStyle(title).fontSize)), 25.31 * 96 / 72);
  await page.getByRole("combobox", { name: "Date style" }).selectOption("default");
  assert.equal(await first.locator(".sheet-dates").evaluate((date) => getComputedStyle(date).fontStyle), "italic");
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await page.waitForFunction(async (id) => {
    const r = await fetch("/api/workspace", {
      method: "POST", headers: { authorization: "Bearer dev", "content-type": "application/json" },
      body: "{}",
    });
    return r.ok && (await r.json()).drafts.some((d) => d.id === id && d.design.nameSize === 25.31 && d.design.marginTop === undefined && d.design.marginRight === 21.5 && d.design.typography?.date?.size === 10.91 && d.design.typography.date.italic === undefined);
  }, draft.id);
  console.log("Page design: exact editor values, fractional name size, split date row and matching downloadable multipage A4 PDF.");
} finally {
  await browser.close();
  rmSync(tmp, { recursive: true, force: true });
}
