// Shared browser entrypoint for the redesigned editor; readers retain their own download controls.
export async function openEditorExport(page) {
  const dialog=page.getByRole("dialog",{name:"Export resume"});
  await page.getByRole("button",{name:"Export",exact:true}).click();
  await dialog.waitFor();
  const save=dialog.getByRole("button",{name:"Save & continue",exact:true});
  if(await save.isVisible()){
    await save.click();
    await save.waitFor({state:"detached",timeout:90_000});
  }
  return dialog;
}
export async function prepareEditorPdf(page) {
  const dialog=await openEditorExport(page);
  await dialog.getByRole("button",{name:"Download PDF",exact:true}).click();
  return dialog.getByRole("link",{name:"Download again",exact:true});
}
