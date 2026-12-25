// Browser-only helpers for the compact Destiny title and sharing menus.
export const titleTrigger = page => page.getByRole("button", {name:/^Resume actions for /});
export async function openDocumentMenu(page) { await titleTrigger(page).click(); }
export async function documentAction(page, name) {
  await openDocumentMenu(page);
  await page.getByRole("menuitem", {name, exact:true}).click();
}
export async function shareAction(page, name) {
  await page.getByRole("button", {name:"Share",exact:true}).click();
  await page.getByRole("menuitem", {name,exact:true}).click();
}
