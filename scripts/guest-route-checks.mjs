import { shareAction, openDocumentMenu, documentAction } from "./workspace-menu-helpers.mjs";
import { exportTrigger, exportDialog, selectFormat, setDisclosure, assertRevoked } from "./export-dialog-helpers.mjs";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
const origin = new URL(process.env.BASE_URL);
assert(["127.0.0.1", "localhost", "[::1]"].includes(origin.hostname));
const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ["--no-sandbox"] });
try {
  const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1200, height: 850 } });
  const page = await context.newPage();
  const writes = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/api/") && request.method() !== "GET") writes.push(request.url());
  });
  const start = await page.request.get(new URL("/", origin).href);
  const startHtml = await start.text();
  assert.match(startHtml, /<h1>Resume AI<\/h1>/);
  assert.match(startHtml, /property="og:image" content="https:\/\/resumes\.ikr\.one\/og\.png"/);
  assert.match(startHtml, /twitter:image:alt" content="Resume AI editor previewing a complete fictional staff engineer resume/);
  assert.match(startHtml, /href="https:\/\/jobs\.ikr\.one\/"/);
  assert.match(startHtml, /href="https:\/\/resume\.ikr\.one\/"/);
  assert.match(startHtml, /href="https:\/\/hire-a-cat\.com\/"/);
  assert.match(startHtml, /application\/ld\+json/);
  const favicon = await page.request.get(new URL("/favicon.ico", origin).href);
  assert.equal(favicon.status(), 200);
  assert.match(favicon.headers()["content-type"] || "", /image\/(x-icon|vnd\.microsoft\.icon|ico)/i);
  assert.equal((await page.request.get(new URL("/not-a-resume-page", origin).href)).status(), 404);
  await page.goto(new URL("/?guest-test", origin).href);
  const guestCredit = page.getByRole("link", { name: "ikr.one", exact: true });
  await guestCredit.waitFor();
  assert.equal(await guestCredit.getAttribute("href"), "https://ikr.one/");
  assert.equal(
    await page.getByRole("link", { name: "GitHub", exact: true }).getAttribute("href"),
    "https://github.com/unownone",
  );
  assert.equal(await page.getByRole("link", { name: "jobOS", exact: true }).getAttribute("href"), "https://jobs.ikr.one/");
  assert.equal(await page.getByRole("link", { name: "Prosume", exact: true }).getAttribute("href"), "https://resume.ikr.one/");
  assert.equal(await page.getByRole("link", { name: "Hire a Cat", exact: true }).getAttribute("href"), "https://hire-a-cat.com/");
  await page.getByRole("button", { name: "Start with a blank resume", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "Name" }).fill("Guest sandbox résumé");
  await dialog.getByRole("button", { name: "Create draft" }).click();
  await page.waitForURL(/\/resumes\/[a-f0-9-]+$/u);
  await page.getByText("Guest draft", { exact: true }).waitFor();
  const portraitTrigger = page.getByRole("button", { name: "Add portrait", exact: true });
  await portraitTrigger.click();
  const buffer = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 2;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#006b58";
    ctx.fillRect(0, 0, 2, 2);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  await page.getByLabel("Upload portrait").setInputFiles({
    name: "fictional-portrait.png",
    mimeType: "image/png",
    buffer: Buffer.from(buffer, "base64"),
  });
  const portrait = page.getByAltText("Resume portrait", { exact: true });
  await portrait.waitFor({ state: "visible" });
  assert.match(await portrait.getAttribute("src"), /^data:image\/jpeg;base64,/);
  await page.getByRole("button", { name: "Remove portrait", exact: true }).click();
  await portrait.waitFor({ state: "detached" });
  await portraitTrigger.click();
  const evidence = await page.getByRole("textbox", { name: "Bullet", exact: true }).first();
  await evidence.fill("Built TypeScript services for billing.")
  await page.locator(".resume-sheet").first().getByText("Built TypeScript services for billing.", { exact: true }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Review against a job…" }).count(), 0);
  await openDocumentMenu(page);
  const resumeSettings = page.getByRole("menuitem", { name: "Resume settings", exact: true });
  assert.equal(await resumeSettings.isDisabled(), true, "Unsaved changes should not open settings for a stale revision");
  await page.keyboard.press("Escape");
  await resumeSettings.waitFor({state:"hidden"});
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await page.getByText("Guest draft", { exact: true }).waitFor();
  assert.deepEqual(writes, [], "Saving a guest draft must stay in this tab");
  await documentAction(page,"Resume settings");
  const settings = page.getByRole("dialog", { name: "Resume settings" });
  await settings.getByRole("button", { name: "Review against a job…" }).click();
  const review = page.getByRole("complementary", { name: "Resume review" });
  await review.getByRole("button",{name:"Check evidence locally · free"}).click();
  await review.getByRole("textbox", { name: "Job description" }).fill("Requirements\n- Experience with TypeScript\n- Kubernetes experience");
  await review.getByRole("button", { name: "Find criteria" }).click();
  const check = review.getByRole("button", { name: "Check selected evidence" });
  assert.equal(await check.isDisabled(), true);
  await review.getByRole("checkbox", { name: "TypeScript", exact: true }).check();
  await check.click();
  await review.getByText("Shown in experience or projects", { exact: true }).first().waitFor();
  assert.equal(await review.getByText("Not visible in this draft", { exact: true }).count(), 0);
  await review.getByRole("button", { name: "View evidence for TypeScript" }).click();
  await review.waitFor({ state: "hidden" });
  await page.waitForFunction(() => document.activeElement?.value === "Built TypeScript services for billing.");
  assert.equal(await evidence.inputValue(), "Built TypeScript services for billing.");
  await exportTrigger(page).click();
  const options=exportDialog(page);
  assert.equal(await options.getByRole("button",{name:"Save draft first",exact:true}).count(),0,"Guest export must not require sign-in or save");
  await setDisclosure(options,"Preview selected content");
  await options.getByRole("link", { name: "View final PDF" }).waitFor({timeout:90_000});
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    options.getByRole("link", { name: "Download PDF",exact:true }).click(),
  ]);
  assert.match(download.suggestedFilename(), /\.pdf$/u);
  await options.getByRole("button",{name:"Close",exact:true}).click();
  await options.waitFor({state:"hidden"});
  await shareAction(page, "Save to account");
  const saveDialog = page.getByRole("dialog", { name: "Save to account" });
  await saveDialog.getByText("Your draft stays private", { exact: false }).waitFor();
  assert.equal(await saveDialog.getByRole("link", { name: "ikr.one", exact: true }).getAttribute("href"), "https://ikr.one/");
  await page.getByRole("button", { name: "Keep editing as guest" }).click();
  const guestDraftUrl=page.url();
  await page.getByRole("button", { name: "Templates", exact: true }).click();
  await page.waitForURL(/\/templates\/$/u);
  await page.locator(".tpl-explore .tpl-card").first().waitFor();
  await page.getByRole("link",{name:"My templates",exact:true}).click();
  await page.waitForURL(/\/resumes\/templates$/u);
  const privateShelf=page.getByRole("region",{name:"My templates"});
  await privateShelf.getByText("Keep your templates in one place.",{exact:true}).waitFor();
  assert.equal(await page.getByRole("button",{name:"New template",exact:true}).count(),0);
  assert.equal(await privateShelf.getByRole("article").count(),0);
  await page.goBack();
  await page.waitForURL(/\/templates\/$/u);
  await page.locator(".tpl-explore .tpl-card").first().waitFor();
  await page.goForward();
  await privateShelf.getByText("Keep your templates in one place.",{exact:true}).waitFor();
  await page.goBack();
  await page.goBack();
  await page.waitForURL(guestDraftUrl);
  await page.getByText("Guest draft", { exact: true }).waitFor();
  await page.locator(".resume-sheet").first().getByText("Built TypeScript services for billing.",{exact:true}).waitFor();
  assert.deepEqual(writes, [], "Guest editing and PDF export must not write through the API");
  const stored = await page.evaluate(() => Object.keys(sessionStorage).filter((key) => key.startsWith("resume-")));
  assert.deepEqual(stored, [], "Normal guest edits may not persist in browser storage.");
  await page.getByRole("button",{name:"Templates",exact:true}).click();
  await page.getByRole("button",{name:"Editor presets",exact:true}).click();
  const usePreset=page.locator('.tpl-explore a[href="/resumes/new?preset=preset-single"]').first();
  await usePreset.waitFor();await usePreset.click();
  const presetDialog=page.getByRole("dialog",{name:"New draft"});await presetDialog.locator('.template[aria-pressed="true"]').waitFor();
  await presetDialog.getByRole("textbox",{name:"Name",exact:true}).fill("Guest preset sandbox");
  await presetDialog.getByRole("button",{name:"Create draft",exact:true}).click();
  await page.getByText("Guest draft",{exact:true}).waitFor();
  assert.deepEqual(writes,[],"Embedded Explore preset creation must remain guest-local.");
  assert.deepEqual(await page.evaluate(()=>Object.keys(sessionStorage).filter(key=>key.startsWith("resume-"))),[]);
  await page.getByRole("button",{name:"Design",exact:true}).click();
  const templateSettings=page.getByRole("button",{name:/^Template(?:\s|$)/});await templateSettings.click();
  await page.getByRole("button",{name:"Sign in to save template",exact:true}).waitFor();
  assert.equal(await page.getByRole("button",{name:"Save as new template",exact:true}).count(),0);
} finally { await browser.close(); }
