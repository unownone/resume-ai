// Run against the synthetic local workspace, with Chromium and Poppler.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { chromium, devices, webkit } from "playwright-core";
import { exportTrigger, exportDialog, selectFormat, setDisclosure, assertRevoked } from "./export-dialog-helpers.mjs";

const origin = new URL(process.env.BASE_URL || "http://127.0.0.1:5253");
assert(["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname));
const dir = mkdtempSync(join(tmpdir(), "resume-pdf-"));
const browser = process.env.WEBKIT_EXECUTABLE
  ? await webkit.launch({ executablePath: process.env.WEBKIT_EXECUTABLE })
  : await chromium.launch({
      executablePath: process.env.CHROME || "/usr/bin/chromium",
      args: ["--no-sandbox"],
    });
try {
  const page = await browser.newPage({ ...devices["iPhone 13"], defaultBrowserType: undefined, acceptDownloads: true });
  await page.addInitScript(() => { window.print = () => { throw new Error("Print was invoked"); }; });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const api = async (key, body) => {
    const response = await fetch(new URL("/api/" + key, origin), {
      method: "POST",
      headers: { Authorization: "Bearer dev", "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await response.json();
    assert(response.ok, JSON.stringify(data));
    return data;
  };
  const sample = "Fictional PDF Export";
  const data = await api("workspace", {});
  const saved = await api("draft_save", {
    name: sample,
    folderId: data.folders[0].id,
    design: data.templates[0].design,
    children: [
      { id: "pdf-header", type: "header", text: "Avery Example" },
      { id: "pdf-contact", type: "contact", text: "[Portfolio](https://example.com/portfolio) · [Email](mailto:resume@example.com)" },
      { id: "pdf-section", type: "section", text: "Experience", children: [
        { id: "pdf-paragraph", type: "paragraph", text: "Built **reliable** pipelines for Café Example. Budget ₹200. [Case study](https://example.com/private-destination)" },
        { id: "pdf-adjacent-links", type: "paragraph", text: "Alpha Beta", richText: [{text:"Alpha",href:"https://example.com/alpha"},{text:" "},{text:"Beta",href:"https://example.com/beta"}] },
        { id: "pdf-role", type: "role", text: "Backend Engineer | 2024–Present" },
      ] },
      { id: "pdf-skills", type: "section", text: "Skills", children: [
        { id: "pdf-skill", type: "paragraph", text: "Synthetic accessibility engineering" },
      ] },
      { id: "pdf-hidden", type: "paragraph", text: "Hidden draft-only marker", hidden: true },
      ...Array.from({ length: 24 }, (_, i) => ({
        id: "pdf-long-" + i, type: "paragraph",
        text: Array.from({ length: 10 }, () => "Built accessible reporting tools for synthetic businesses.").join(" ") + (i === 23 ? " Last export sentence." : ""),
      })),
    ],
  });
  const draft = saved.drafts.find((item) => item.name === sample);
  await page.goto(new URL("?draft=" + draft.id, origin).href);
  const darkSample = await api("draft_save", {
    name: "Fictional Dark Sidebar",
    folderId: draft.folderId,
    design: { ...draft.design, layout: "elegant" },
    children: draft.children.slice(0, 4),
  });
  const darkDraft = darkSample.drafts.find((item) => item.name === "Fictional Dark Sidebar");
  const desktop = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await desktop.goto(new URL("?draft=" + darkDraft.id, origin).href);
  const firstPage = desktop.locator(".preview-frame").first();
  await firstPage.getByText("Avery Example", { exact: true }).waitFor();
  await firstPage.getByText("2024–Present", { exact: true }).waitFor();
  const sidebarTitle = firstPage.locator(".sheet-side .sheet-block").filter({ hasText: "Skills" }).first();
  await sidebarTitle.click();
  assert.equal(await sidebarTitle.getAttribute("data-selected"), "true");
  assert.equal(await sidebarTitle.evaluate((el) => getComputedStyle(el).backgroundColor), "rgba(0, 0, 0, 0)");
  assert.equal(await sidebarTitle.evaluate((el) => getComputedStyle(el).color), "rgb(255, 255, 255)");
  // Verify that an unsaved working copy remains local throughout preview.
  let writes = 0;
  desktop.on("request", request => {
    if (/\/api\/(draft_save|publish)/u.test(request.url())) writes++;
  });
  const edit = desktop.locator(".edit-field textarea:visible, .edit-field input[type=text]:visible").first();
  await edit.fill("Synthetic unsaved heading");
  await exportTrigger(desktop).click();
  const working = exportDialog(desktop);
  await working.getByText("Includes unsaved edits to revision", {exact:false}).waitFor();
  await working.getByRole("button",{name:"Save draft first",exact:true}).waitFor();
  await setDisclosure(working,"Preview selected content");
  await working.locator(".resume-export-preview").getByText("Synthetic unsaved heading",{exact:true}).first().waitFor();
  // The same mounted dialog keeps its selection across desktop/mobile breakpoints.
  await working.getByLabel("Filename").fill("unsaved-local");
  await desktop.setViewportSize({width:390,height:844});
  assert.equal(await working.getByLabel("Filename").inputValue(),"unsaved-local");
  assert.equal(await working.getByRole("radio",{name:"PDF",exact:true}).isChecked(),true);
  assert.equal(await working.getByRole("button",{name:"Preview selected content",exact:true}).getAttribute("aria-expanded"),"true");
  await desktop.setViewportSize({width:1440,height:900});
  await desktop.keyboard.press("Escape");
  await working.waitFor({state:"hidden"});
  assert.equal(await edit.inputValue(), "Synthetic unsaved heading");
  assert.equal(writes, 0);
  await desktop.close();
  assert.equal(await exportTrigger(page).count(),1,"One export trigger in workspace");
  await exportTrigger(page).click();
  const initial = exportDialog(page);
  await initial.waitFor();
  assert.equal(await initial.getByRole("radio",{name:"PDF",exact:true}).isChecked(),true);
  const link = initial.getByRole("link", {name: "Download PDF",exact:true});
  await link.waitFor({timeout:90_000});
  assert.equal(await initial.locator(".resume-export-primary").getByRole("link").count(),1);
  assert.equal(await initial.getByRole("link",{name:"View final PDF",exact:true}).count(),0,"Final PDF viewer is tucked into the preview disclosure");
  await setDisclosure(initial,"Preview selected content");
  assert.equal(await link.getAttribute("download"), sample + ".pdf");
  assert.match(await link.getAttribute("href"), /^blob:/u);
  assert.equal(await initial.getByRole("link", {name: "View final PDF"}).getAttribute("href"),
    await link.getAttribute("href"), "Preview must open the exact PDF being downloaded");
  assert.equal(await initial.getByRole("link", {name: "View final PDF"}).getAttribute("target"), "_blank");
  const received = page.waitForEvent("download");
  await link.click();
  const download = await received;
  const path = join(dir, "result.pdf");
  await download.saveAs(path);
  assert.equal(readFileSync(path).subarray(0, 5).toString(), "%PDF-");
  const text = execFileSync("pdftotext", [path, "-"], {encoding: "utf8"});
  assert.match(text, /Avery Example/u);
  assert.match(text, /Built reliable pipelines for Café Example/u);
  assert.match(text, /2024–Present/u);
  assert.match(text, /₹200/u);
  assert.match(text, /Alpha Beta/u, "Preserve visible standalone space between adjacent distinct links");
  assert.match(text, /Synthetic accessibility engineering/u);
  assert.match(text, /Last\s+export\s+sentence/u);
  assert.doesNotMatch(text, /\*\*reliable\*\*/u);
  assert.match(execFileSync("pdfinfo", [path], {encoding:"utf8"}), /^Pages:\s+(?:[2-9]|[1-9]\d+)$/mu);
  const urls = execFileSync("pdfinfo", ["-url", path], {encoding: "utf8"});
  assert.match(urls, /https:\/\/example\.com\/portfolio/u);
  assert.match(urls, /mailto:resume@example\.com/u);
  // Close the first download, then use keyboard entry for customized export.
  await initial.getByRole("button",{name:"Close",exact:true}).click();
  await initial.waitFor({state:"hidden"});
  assert.equal(await exportTrigger(page).evaluate(el=>document.activeElement===el),true,"Close restores trigger focus");
  await exportTrigger(page).press("Enter");
  const options = exportDialog(page);
  await options.waitFor();
  assert.deepEqual(await options.getByRole("radiogroup",{name:"Format"}).getByRole("radio").evaluateAll(items=>items.map(item=>item.value)),["pdf","docx","latex"]);
  await setDisclosure(options,"Customize");
  await options.getByRole("checkbox",{name:"Contact blocks"}).uncheck();
  await options.getByRole("checkbox",{name:"Clickable link targets"}).uncheck();
  await options.getByRole("checkbox",{name:"Skills"}).uncheck();
  await options.getByLabel("Page size").selectOption("Letter");
  await options.getByText(`Saved revision ${draft.revision}. Export does not save or publish.`, {exact:true}).waitFor();
  await options.getByRole("checkbox",{name:"Experience"}).uncheck();
  for (const format of ["pdf","latex"]) {
    await selectFormat(options,format);
    await options.getByRole("status").getByText(/Select content to export/u).waitFor();
    assert.equal(await options.getByRole("button",{name:/Export PDF|Export LaTeX ZIP/u}).count(),0);
    assert.equal(await options.getByRole("link",{name:/Download PDF|Download LaTeX ZIP/u}).count(),0);
    assert.equal(await options.getByRole("button",{name:"Download",exact:true}).isDisabled(),true);
  }
  await selectFormat(options,"pdf");
  await options.getByRole("checkbox",{name:"Experience"}).check();
  await options.getByLabel("Filename").fill("fictional-filtered");
  await options.getByRole("status").getByText(/\d+ pages?\. Excluded:/u).waitFor();
  await setDisclosure(options,"Preview selected content");
  const preview = options.locator(".resume-export-preview");
  await preview.getByText("Experience",{exact:true}).first().waitFor();
  assert.doesNotMatch(await preview.innerText(), /Portfolio|Email|Synthetic accessibility engineering/u);
  await setDisclosure(options,"Preview selected content",false);
  const selected = options.getByRole("link",{name:"Download PDF"});
  await selected.waitFor({timeout:90_000});
  assert.equal(await selected.getAttribute("download"), "fictional-filtered.pdf");
  assert.equal(await selected.getAttribute("type"), "application/pdf");
  const selectedEvent = page.waitForEvent("download");
  await selected.click();
  const filteredPath = join(dir,"filtered.pdf");
  await (await selectedEvent).saveAs(filteredPath);
  const filteredText=execFileSync("pdftotext",[filteredPath,"-"],{encoding:"utf8"});
  assert.match(filteredText,/Built reliable pipelines for Café Example/u);
  assert.doesNotMatch(filteredText,/Portfolio|Email|Synthetic accessibility engineering/u);
  const filteredInfo=execFileSync("pdfinfo",[filteredPath],{encoding:"utf8"});
  assert.match(filteredInfo,/^Title:\s+Resume$/mu);
  assert.match(filteredInfo,/^Page size:\s+612 x 792 pts/mu);
  assert.doesNotMatch(execFileSync("pdfinfo",["-url",filteredPath],{encoding:"utf8"}),/example.com/u);
  const filteredUrl = await selected.getAttribute("href");
  await options.getByLabel("Filename").fill("new-name");
  await assertRevoked(page,filteredUrl);
  await selectFormat(options,"latex");
  await options.getByRole("status").getByText(/\d+ pages? in web preview\. Excluded:/u).waitFor();
  assert.equal(await options.getByRole("checkbox", {name:"Portrait"}).isDisabled(), true);
  await options.getByRole("link",{name:"Download LaTeX ZIP"}).waitFor({timeout:90_000});
  // Fail the next ZIP object URL before changing the selected filename,
  // exercising retry in the auto-preparation flow.
  await page.evaluate(() => {
    const create = URL.createObjectURL;
    URL.createObjectURL = function(blob) {
      if (blob.type === "application/zip") {
        URL.createObjectURL = create;
        throw new Error("Synthetic download failure");
      }
      return create.call(URL, blob);
    };
  });
  await options.getByLabel("Filename").fill("fictional-tex");
  await options.getByRole("button",{name:"Retry LaTeX export"}).click();
  assert.equal(await options.getByLabel("Filename").inputValue(), "fictional-tex");
  const zipLink = options.getByRole("link",{name:"Download LaTeX ZIP"});
  await zipLink.waitFor({timeout:90_000});
  assert.equal(await zipLink.getAttribute("download"), "fictional-tex.zip");
  assert.equal(await zipLink.getAttribute("type"), "application/zip");
  const zipEvent = page.waitForEvent("download");
  await zipLink.click();
  const zipPath = join(dir, "fictional-tex.zip");
  await (await zipEvent).saveAs(zipPath);
  const archive = readFileSync(zipPath);
  assert.equal(archive.readUInt32LE(0), 0x04034b50);
  const files = Object.create(null);
  let offset = 0;
  while (archive.readUInt32LE(offset) === 0x04034b50) {
    assert.equal(archive.readUInt16LE(offset + 8), 0, "Fixed-format ZIP uses stored entries");
    const length = archive.readUInt32LE(offset + 18);
    const nameLength = archive.readUInt16LE(offset + 26);
    const extraLength = archive.readUInt16LE(offset + 28);
    const name = archive.toString("utf8", offset + 30, offset + 30 + nameLength);
    const start = offset + 30 + nameLength + extraLength;
    files[name] = archive.toString("utf8", start, start + length);
    offset = start + length;
  }
  assert.deepEqual(Object.keys(files).sort(), ["README.txt","fonts.json","main.tex"]);
  assert.match(files["main.tex"], /letterpaper/u);
  assert.match(files["main.tex"], /Built \\textbf\{reliable\} pipelines/u);
  assert.match(files["main.tex"], /Case study/u);
  assert.doesNotMatch(Object.values(files).join("\n"), /private-destination|resume@example\.com|Hidden draft-only marker|Synthetic accessibility engineering/u);
  assert.deepEqual(JSON.parse(files["fonts.json"]).bundledAssets, []);
  const zipOutput = await api("export_latex_zip", {id:draft.id, revision:draft.revision, includeContact:false,
    includeLinks:false, sectionIds:["pdf-section"], filename:"fictional-tex", paper:"Letter"});
  assert.equal(zipOutput.mimeType, "application/zip");
  assert.equal(zipOutput.filename, "fictional-tex.zip");
  assert.equal(zipOutput.revision, draft.revision);
  assert.deepEqual(Buffer.from(zipOutput.base64,"base64"), archive);
  const zipUrl=await zipLink.getAttribute("href");
  await options.getByLabel("Filename").fill("new-tex-name");
  await assertRevoked(page,zipUrl);
  await page.keyboard.press("Escape");
  await options.waitFor({state:"hidden"});
  const final = (await api("workspace", {})).drafts.find((item) => item.id === draft.id);
  assert.equal(final.revision,draft.revision,"Export did not save or publish");
  assert.equal(final.publishedRevision,draft.publishedRevision);

  // A second synthetic saved revision tests portrait opt-in and redaction without changing the main PDF fixture.
  const portraitSample = "Fictional Portable Portrait";
  const portraitSource = await api("draft_save", {
    name: portraitSample, folderId: draft.folderId,
    design: {...draft.design,layout:"singlePhoto"},
    photo: "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAUDBAQEAwUEBAQFBQUGBwwIBwcHBw8LCwkMEQ8SEhEPERETFhwXExQaFRERGCEYGh0dHx8fExciJCIeJBweHx7/2wBDAQUFBQcGBw4ICA4eFBEUHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh7/wAARCAAGAAQDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAX/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAABgf/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCCACqQ/9k=",
    children: [{id:"portrait-header",type:"header",text:"Sample portrait test"}],
  });
  const portraitDraft = portraitSource.drafts.find((item) => item.name === portraitSample);
  await page.goto(new URL("?draft=" + portraitDraft.id, origin).href);
  await exportTrigger(page).click();
  await selectFormat(options,"latex");
  const toggle = options.getByRole("checkbox",{name:"Portrait"});
  assert.equal(await toggle.isEnabled(),true);
  assert.equal(await toggle.isChecked(),false,"LaTeX does not include a portrait unless selected");
  const downloadPortraitZip = async (basename) => {
    const archiveLink = options.getByRole("link",{name:"Download LaTeX ZIP"});
    await archiveLink.waitFor({timeout:90_000});
    const event = page.waitForEvent("download");
    await archiveLink.click();
    const target = join(dir,basename);
    await (await event).saveAs(target);
    return readFileSync(target);
  };
  const omitted = await downloadPortraitZip("portrait-default.zip");
  assert.ok(!omitted.includes("assets/portrait.jpg"));
  const omittedUrl=await options.getByRole("link",{name:"Download LaTeX ZIP"}).getAttribute("href");
  await toggle.check();
  await assertRevoked(page,omittedUrl);
  const included = await downloadPortraitZip("portrait-opt-in.zip");
  assert.ok(included.includes("assets/portrait.jpg"));
  const archiveRequest = {id:portraitDraft.id,revision:portraitDraft.revision};
  const apiIncluded = await api("export_latex_zip",{...archiveRequest,includeImages:true});
  assert.deepEqual(Buffer.from(apiIncluded.base64,"base64"),included);
  const apiDefault = await api("export_latex_zip",archiveRequest);
  assert.deepEqual(Buffer.from(apiDefault.base64,"base64"),omitted);
  await page.keyboard.press("Escape");
  await options.waitFor({state:"hidden"});
  await exportTrigger(page).click();
  await selectFormat(options,"latex");
  assert.equal(await toggle.isChecked(),false,"Closing the dialog resets the LaTeX opt-in");
  await page.keyboard.press("Escape");
  await options.waitFor({state:"hidden"});
  assert.deepEqual(errors, []);
  console.log("Mobile browser downloaded PDF and LaTeX ZIP with matching authorized selections and verified portable portrait opt-in.");
} finally {
  await browser.close();
  rmSync(dir, { recursive:true, force:true });
}
