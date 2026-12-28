// Browser-test driver for the real dashboard picker/editor menu. Dashboard
// selection requires a file and opens the explicit review with that local File;
// editor selection opens the existing new/replace review, then chooses a file.
export async function editorImportMenuItem(page) {
  await page.getByRole("button", { name: /^Resume actions for /u }).click();
  const item = page.getByRole("menuitem", { name: "Import resume", exact: true });
  await item.waitFor();
  return item;
}

export async function openImportReview(page, upload) {
  await page.waitForFunction(() =>
    document.querySelector(".workspace-dashboard-drop-region input[type=file], button[aria-label^='Resume actions for ']"));
  const picker = page.locator('.workspace-dashboard-drop-region [data-slot="file-drop-zone"] input[type="file"]');
  const dialog = page.getByRole("dialog", { name: "Import resume", exact: true });
  if (await picker.count()) {
    if (!upload) throw Error("The dashboard requires selecting a file to start review.");
    await picker.setInputFiles(upload);
    await dialog.waitFor();
  } else {
    const item = await editorImportMenuItem(page);
    await item.click();
    await dialog.waitFor();
    if (upload) await dialog.getByLabel("Resume file").setInputFiles(upload);
  }
  return dialog;
}

// Exercise real disclosure navigation before testing the existing detailed controls.
export async function openImportDetails(dialog) {
  await dialog.getByLabel("Resume name").or(dialog.getByLabel("Import destination")).first().waitFor({timeout:90000});
  const extra=dialog.getByRole("button",{name:"Draft settings & actions"});
  await extra.waitFor();
  if(await extra.getAttribute("aria-expanded")!=="true")await extra.click();
  const triggers=dialog.locator(".import-review-section-trigger");
  await triggers.first().waitFor();
  for(const trigger of await triggers.all())if(await trigger.getAttribute("aria-expanded")!=="true")await trigger.click();
}
