import assert from "node:assert/strict";

/** Observe only rendered guest evidence, never access internal state or
 * imply that intentionally ephemeral guest drafts survive reload. */
export async function observedPreview(root){
 const first=root.locator(".resume-sheet .sheet-block").first();
 await first.waitFor({timeout:60000});
 // Both previews must finish font loading and their normal layout pass before comparison.
 await first.evaluate(async()=>{await document.fonts.ready;await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));});
 return root.locator(".resume-sheet").evaluateAll(sheets=>sheets.map(sheet=>({
  // offsetWidth is intrinsic CSS layout width (before zoom transforms).
  width:sheet.offsetWidth,height:sheet.offsetHeight,
  blocks:[...sheet.querySelectorAll(".sheet-block")].map(node=>({
   id:node.dataset.blockId,text:node.innerText,
   marks:[...node.querySelectorAll("strong,b,em,i,u,s,del")].map(mark=>({tag:mark.tagName,text:mark.innerText})),
   links:[...node.querySelectorAll("a[href]")].map(a=>({href:a.getAttribute("href"),text:a.innerText})),
   color:getComputedStyle(node).color,
   size:getComputedStyle(node).fontSize,
   family:getComputedStyle(node).fontFamily,
   date:node.querySelector(".sheet-dates")?.innerText??null
  }))
 })));
}
export async function assertGuestPreview(page,candidate,posts){
 await page.getByText("Guest draft",{exact:true}).waitFor({state:"attached"});
 await page.getByText("Imported revision 1 · content and preview verified.",{exact:true}).waitFor({state:"attached"});
 const proof=await observedPreview(page.locator(".preview-frame").first().locator(".."));
 assert.deepEqual(proof,candidate,"verified guest editor preview must match the reviewed candidate");
 assert.deepEqual(posts,[],"guest import must not write any server API");
 assert.deepEqual(await page.evaluate(()=>Object.keys(sessionStorage).filter(k=>k.startsWith("resume-"))),[],"guest source and draft must remain in memory");
 return proof;
}
