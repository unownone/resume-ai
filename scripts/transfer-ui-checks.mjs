import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
const base = new URL(process.env.BASE_URL || "http://127.0.0.1:5253");
assert(["127.0.0.1", "localhost", "[::1]"].includes(base.hostname));
await mkdir("transfer-ui-screenshots", { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME || "/usr/bin/chromium", args:["--no-sandbox"] });
try {
  for (const [width,height] of [[320,568],[390,844],[1440,900]]) {
    const page = await browser.newPage({ viewport:{width,height},colorScheme:width===390?"dark":"light",reducedMotion:"reduce" });
    const errors=[];
    page.on("pageerror",e=>errors.push(e.message));
    await page.goto(new URL("/transfer-example.html",base).href);
    const opener=page.getByRole("button",{name:"Show warning",exact:true});
    await opener.click();
    const dialog=page.getByRole("dialog",{name:"Import a resume"});
    await dialog.waitFor();
    assert.equal(await dialog.locator(".transfer-finding").count(),3);
    assert.equal(await dialog.locator(".transfer-paper").evaluate(node=>getComputedStyle(node).backgroundColor),"rgb(255, 255, 255)");
    assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    const bounds=await dialog.boundingBox();
    assert.ok(bounds.x>=-1 && bounds.x+bounds.width<=width+1);
    const target=await dialog.getByRole("button",{name:"Continue to editable draft",exact:true}).boundingBox();
    await page.screenshot({path:`transfer-ui-screenshots/${width}.png`,animations:"disabled"});
    assert.ok(target && target.height>=44 && target.y+target.height<=height+1,
      `${width}×${height}: action must be at least 44px tall and fit the viewport (${JSON.stringify({bounds,target})})`);
    if (width===1440) {
      assert.ok(Math.abs(bounds.x+bounds.width/2-width/2)<=1 && Math.abs(bounds.y+bounds.height/2-height/2)<=1,
        `desktop dialog must be centered (${JSON.stringify(bounds)})`);
    }
    if (width===320) {
      const stateBounds=await dialog.locator(".transfer-state").boundingBox();
      assert.ok(stateBounds && stateBounds.y+stateBounds.height<target.y,
        `review status must be visible above the action at 320px (${JSON.stringify({stateBounds,target})})`);
    }
    if (width===390) {
      const note=dialog.getByRole("textbox",{name:"Substitution note"});
      await note.focus();
      await page.setViewportSize({width,height:490});
      await note.fill("Asset placeholder checked");
      const action=await dialog.getByRole("button",{name:"Continue to editable draft",exact:true}).boundingBox();
      assert.ok(action.y+action.height<=491,"sticky action stays within the resized visual viewport");
    }
    await page.keyboard.press("Escape");
    await dialog.waitFor({state:"hidden"});
    assert.equal(await opener.evaluate(el=>el===document.activeElement),true);
    for (const state of ["loading","empty","blocked","retry","success"]) {
      await page.getByRole("button",{name:"Show "+state,exact:true}).click();
      await dialog.waitFor();
      assert.equal(await dialog.locator(".transfer-state").getAttribute("data-state"),state);
      if(state==="loading") assert.equal(await dialog.locator(".transfer-skeleton").evaluate(el=>getComputedStyle(el).animationName),"none");
      assert.equal(await dialog.locator(".transfer-skeleton").count(),state==="loading"?1:0);
      await dialog.getByRole("button",{name:"Close",exact:true}).click();
      await dialog.waitFor({state:"hidden"});
    }
    assert.deepEqual(errors,[]);
    await page.close();
  }
} finally { await browser.close(); }
