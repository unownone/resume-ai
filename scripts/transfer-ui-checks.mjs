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
    assert.equal(await dialog.evaluate(el=>el.classList.contains("dark")),width===390);
    const contrast = await dialog.evaluate(el => {
      const canvas=document.createElement("canvas"); canvas.width=canvas.height=1;
      const ctx=canvas.getContext("2d",{willReadFrequently:true});
      const rgb=color=>{ctx.clearRect(0,0,1,1);ctx.fillStyle=color;ctx.fillRect(0,0,1,1);return Array.from(ctx.getImageData(0,0,1,1).data);};
      const lum=rgb=>rgb.slice(0,3).map(x=>x/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4).reduce((sum,x,i)=>sum+x*[.2126,.7152,.0722][i],0);
      return [el,el.querySelector(".transfer-paper"),el.querySelector(".transfer-actions button:last-child")].map(node=>{
        const style=getComputedStyle(node); const fg=rgb(style.color),bg=rgb(style.backgroundColor);
        const ll=[lum(fg),lum(bg)].sort((a,b)=>b-a);
        return {foreground:fg,background:bg,ratio:(ll[0]+.05)/(ll[1]+.05)};
      });
    });
    for (const pair of contrast) {
      assert.equal(pair.foreground[3],255); assert.equal(pair.background[3],255);
      assert.ok(pair.ratio>=4.5,JSON.stringify(pair));
    }
    for (const role of ["button","textbox","combobox"]) {
      for (const control of await dialog.getByRole(role).all()) {
        if (!(await control.isEnabled())) continue;
        const box=await control.boundingBox();
        assert.ok(box && box.width>=44 && box.height>=44,role+JSON.stringify(box));
      }
    }
    for (let i=0;i<8;i++) {
      await page.keyboard.press("Tab");
      assert.ok(await dialog.evaluate(el=>el.contains(document.activeElement)));
    }
    await page.keyboard.press("Shift+Tab");
    assert.ok(await dialog.evaluate(el=>el.contains(document.activeElement)));
    const format=dialog.getByRole("combobox",{name:"Format"});
    await format.focus(); await page.keyboard.press("ArrowDown");
    assert.equal(await format.inputValue(),"tex");
    await format.selectOption("pdf");

    assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    const labels = await dialog.locator(".transfer-controls > label").evaluateAll(elements =>
      elements.map(label => {
        const text = [...label.childNodes].find(node => node.nodeType === Node.TEXT_NODE && node.textContent.trim());
        const range = document.createRange();
        range.selectNodeContents(text);
        const lines = [...range.getClientRects()].filter(box => box.width > 0);
        const field = label.querySelector("input,select").getBoundingClientRect();
        const box = label.getBoundingClientRect();
        return { name:text.textContent.trim(), lines:lines.length,
          above:range.getBoundingClientRect().bottom <= field.top + 1,
          within:field.left >= box.left - 1 && field.right <= box.right + 1 };
      }));
    assert.deepEqual(labels.map(item => item.name), ["Substitution note","Format"]);
    for (const label of labels) {
      assert.ok(label.lines === 1 && label.above && label.within, width+"px "+JSON.stringify(label));
    }
    const paper = await dialog.locator(".transfer-paper").boundingBox();
    const controls = await dialog.locator(".transfer-controls").boundingBox();
    assert.ok(width === 1440 ? paper.x + paper.width <= controls.x : paper.y + paper.height <= controls.y);
    if (width < 400) {
      await page.screenshot({path:`transfer-ui-screenshots/${width}-controls.png`,animations:"disabled"});
    }
    await dialog.locator(".transfer-body").evaluate(body => { body.scrollTop=0; });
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
      assert.ok(stateBounds && stateBounds.y>=0 && stateBounds.y+stateBounds.height<target.y,
        `review status must be visible above the action at 320px (${JSON.stringify({stateBounds,target})})`);
    }
    if (width===390) {
      const note=dialog.getByRole("textbox",{name:"Substitution note"});
      // Synthetic safe-area insets; actual device insets are not inferred.
      const padding=await dialog.evaluate(el=>{
        el.style.setProperty("--transfer-safe-top","12px"); el.style.setProperty("--transfer-safe-right","16px");
        el.style.setProperty("--transfer-safe-bottom","20px"); el.style.setProperty("--transfer-safe-left","24px");
        const style=getComputedStyle(el);
        const value=[style.paddingTop,style.paddingRight,style.paddingLeft,getComputedStyle(el.querySelector(".transfer-actions")).paddingBottom];
        for(const key of ["top","right","bottom","left"]) el.style.removeProperty("--transfer-safe-"+key);
        return value;
      });
      assert.deepEqual(padding,["12px","16px","24px","20px"]);
      await note.focus();
      // Simulate a reduced visual viewport rather than claim native OS keyboard coverage.
      await page.setViewportSize({width,height:490});
      await note.fill("Asset placeholder checked");
      await note.scrollIntoViewIfNeeded();
      assert.ok(await note.evaluate(el=>el===document.activeElement));
      const action=await dialog.getByRole("button",{name:"Continue to editable draft",exact:true}).boundingBox();
      assert.ok(action.y+action.height<=491,"sticky action stays within the resized visual viewport");
      const field=await note.boundingBox();
      assert.ok(field && field.y>=0 && field.y+field.height<=action.y,"focused field remains visible above sticky actions");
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
    if (width===390) {
      await page.getByRole("button",{name:"Show retry",exact:true}).click();
      await dialog.waitFor();
      const status=dialog.getByRole("status");
      await page.waitForFunction(()=>document.querySelector(".transfer-dialog [role=status]")?.textContent==="Review findings: Try again");
      await status.evaluate(node=>{
        window.__transferAnnouncements=[];
        new MutationObserver(()=>window.__transferAnnouncements.push(node.textContent)).observe(node,{childList:true,characterData:true,subtree:true});
      });
      await dialog.getByRole("button",{name:"Retry import"}).click();
      await page.waitForFunction(()=>document.querySelector(".transfer-dialog [role=status]")?.textContent==="Review findings: Working");
      assert.deepEqual(await page.evaluate(()=>window.__transferAnnouncements),["Review findings: Working"]);
      assert.equal(await dialog.locator(".transfer-sparkle").count(),1);
      assert.equal(await dialog.locator(".transfer-skeleton").count(),1);
      await dialog.getByRole("button",{name:"Close",exact:true}).click();
      await dialog.waitFor({state:"hidden"});
    }
    assert.deepEqual(errors,[]);
    await page.close();
  }
  const motionPage=await browser.newPage({reducedMotion:"no-preference"});
  await motionPage.goto(new URL("/transfer-example.html",base).href);
  await motionPage.getByRole("button",{name:"Show loading",exact:true}).click();
  const motionDialog=motionPage.getByRole("dialog",{name:"Import a resume"});
  for (const selector of [".transfer-skeleton",".transfer-sparkle"]) {
    assert.notEqual(await motionDialog.locator(selector).evaluate(el=>getComputedStyle(el).animationName),"none");
  }
  await motionDialog.getByRole("button",{name:"Close",exact:true}).click();
  await motionPage.getByRole("button",{name:"Show warning",exact:true}).click();
  assert.equal(await motionDialog.locator(".transfer-skeleton,.transfer-sparkle").count(),0);
  await motionPage.close();
} finally { await browser.close(); }
