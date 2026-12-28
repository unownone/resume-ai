import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { openImportReview } from "./workspace-import-ui.mjs";
const origin=new URL(process.env.BASE_URL||"http://127.0.0.1:5253");
assert(["127.0.0.1","localhost"].includes(origin.hostname));
const browser=await chromium.launch({executablePath:process.env.CHROME||"/usr/bin/chromium",args:["--no-sandbox"]});
const source=String.raw`\documentclass[a4paper]{article}
\usepackage{fontspec}
\usepackage{ulem}
\setmainfont{Inter}
\begin{document}
\section{Profile}
`+Array.from({length:41},(_,i)=>String.raw`{\fontspec{Inter} Fictional evidence row `+(i+1)+String.raw`}\par
`).join("")+String.raw`\section{Experience}
\textbf{Fictional Engineer}
\end{document}`;
const upload={name:"fictional-font-review.tex",mimeType:"application/x-tex",buffer:Buffer.from(source)};
try {
 for(const width of [1440,390,320]){
  const page=await browser.newPage({viewport:{width,height:900},reducedMotion:"reduce"});
  const writes=[];
  await page.route("**/*",route=>{const r=route.request(),url=new URL(r.url());if(url.origin!==origin.origin&&!["data:","blob:"].includes(url.protocol))return route.abort();if(r.method()==="POST"&&url.pathname.startsWith("/api/"))writes.push(url.pathname);return route.continue()});
  await page.goto(new URL("/?guest-test",origin).href);
  const dialog=await openImportReview(page,upload);
  await dialog.getByRole("button",{name:"Read and review"}).click();
  await dialog.getByText("Review changes",{exact:true}).waitFor({timeout:90000});
  const groups=dialog.locator(".import-review-section-trigger");
  assert.equal(await groups.count(),3);
  for(const button of await groups.all())assert.equal(await button.getAttribute("aria-expanded"),"false");
  // Bounding widths alone do not catch a centered transform translated
  // off the mobile viewport. Verify all four edges on actual rendered output.
  const viewportBounds=await dialog.boundingBox();
  assert(viewportBounds&&viewportBounds.x>=-1&&viewportBounds.y>=-1&&viewportBounds.x+viewportBounds.width<=width+1&&viewportBounds.y+viewportBounds.height<=901,JSON.stringify(viewportBounds));
  if(width<=390)assert(Math.abs(viewportBounds.x)<1&&Math.abs(viewportBounds.y)<1&&Math.abs(viewportBounds.width-width)<1&&Math.abs(viewportBounds.height-900)<1,JSON.stringify(viewportBounds));
  const footer=await dialog.getByRole("button",{name:"Create imported resume"}).boundingBox();
  assert(footer&&footer.x>=-1&&footer.y>=-1&&footer.y+footer.height<=901&&footer.x+footer.width<=width+1,JSON.stringify(footer));
  assert(await dialog.getByRole("button",{name:"Create imported resume"}).isDisabled());
  if(process.env.ISSUE21_SCREENSHOT_DIR)await dialog.screenshot({path:process.env.ISSUE21_SCREENSHOT_DIR+"/grouped-"+width+".png"});
  await groups.nth(0).click();
  const occurrence=dialog.getByRole("button",{name:"Inspect 42 source occurrences"});
  await occurrence.waitFor();assert.equal(await dialog.getByText("Info: Font family detected",{exact:true}).count(),1);
  await occurrence.click();
  assert.equal(await dialog.locator(".transfer-finding[data-state=info] li").count(),42);
  await dialog.getByLabel("Font for editable draft").selectOption("Inter");
  await groups.nth(0).click();
  await groups.nth(1).click();
  await dialog.getByText("Warning: TeX layout review",{exact:true}).waitFor();
  await groups.nth(1).click();
  await groups.nth(2).click();
  await dialog.getByRole("button",{name:/Review source grouping/}).waitFor();
  await groups.nth(2).click();
  if(width<700)await dialog.getByRole("button",{name:"Show candidate preview"}).click();
  await dialog.locator(".resume-sheet").first().waitFor();
  const pageIndicator=dialog.getByText("Page 1 of 2",{exact:true});
  await pageIndicator.waitFor();
  await dialog.getByRole("button",{name:"Next candidate page"}).click();
  await dialog.getByText("Page 2 of 2",{exact:true}).waitFor();
  await dialog.getByRole("button",{name:"Previous candidate page"}).click();
  await pageIndicator.waitFor();
  const stable=await dialog.locator(".resume-sheet").first().elementHandle();
  await groups.nth(1).click();
  await groups.nth(1).click();
  assert(await dialog.locator(".resume-sheet").first().evaluate((node,original)=>node===original,stable),"Disclosure must not remount candidate document");
  await stable.dispose();
  const geometry=await dialog.evaluate(el=>[el,...el.querySelectorAll(".transfer-body,.transfer-controls,.import-review-section")].map(node=>[node.clientWidth,node.scrollWidth]));
  assert(geometry.every(([client,scroll])=>scroll<=client+1),JSON.stringify(geometry));
  const consent=dialog.getByLabel("I reviewed the original values, proposed changes and remaining limitations");
  const indicator=await consent.boundingBox();
  assert(indicator&&indicator.width>=15&&indicator.width<=18&&indicator.height>=15&&indicator.height<=18,JSON.stringify(indicator));
  const label=dialog.locator('label[for="accept-import-warnings"]');
  const labelBox=await label.boundingBox();
  assert(labelBox&&labelBox.height>=44,"Visible label must provide a 44px touch target");
  await consent.focus();
  assert(await consent.evaluate(node=>node===document.activeElement),"Checkbox focus must remain keyboard reachable");
  await label.click();
  assert(await consent.isChecked(),"Linked label must toggle the actual checkbox");

  assert(!(await dialog.getByRole("button",{name:"Create imported resume"}).isDisabled()));
  await dialog.getByRole("button",{name:"Cancel",exact:true}).click();await dialog.waitFor({state:"hidden"});
  assert.deepEqual(writes,[]);
  console.log(width+"px grouped import: all 42 source occurrences, distinct layout warning, explicit font selection, acknowledgement, candidate preview, no overflow or writes.");
  await page.close();
 }
}finally{await browser.close()}
