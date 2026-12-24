import assert from "node:assert/strict";
/** Independently check actual live SVG semantics and existing block handlers
 * after the unchanged raster/style capture. Never rewrite text or render a
 * substitute; the exact saved document is the only content oracle. */
export async function verifySourceVectorLive(page,draft){
 const blocks=page.locator(".preview-frame .sheet-block:has([data-source-vector-text=true])");
 assert(await blocks.count()>=4,"Accepted plain source witness must produce actual selectable vector text");
 const actual=await blocks.evaluateAll(bs=>bs.map(b=>({id:b.dataset.blockId,text:b.innerText,content:b.textContent,svgText:b.querySelector("svg text").textContent,visible:b.querySelector("svg").getBoundingClientRect().width>0})));
 const flat=ns=>ns.flatMap(n=>[n,...flat(n.children??[])]);
 assert(actual.every(x=>x.visible&&x.text===x.content&&x.text===x.svgText&&x.text===flat(draft.children).find(n=>n.id===x.id)?.text),"Vector text must be the only real selectable text of the exact saved source block");
 const selection=await blocks.evaluateAll(bs=>{const a=bs[0].querySelector("svg text"),b=bs[1].querySelector("svg text"),range=document.createRange();range.setStart(a,0);range.setEnd(b,b.childNodes.length);const sel=getSelection();sel.removeAllRanges();sel.addRange(range);const text=sel.toString();sel.removeAllRanges();return text;});
 assert.equal(selection.replace(/\n+/g,"\n"),actual[0].text+"\n"+actual[1].text,"Cross-paragraph selection preserves all text and reading order");
 const cdp=await page.context().newCDPSession(page);
 try{
  await cdp.send("DOM.enable");await cdp.send("Accessibility.enable");
  const {root}=await cdp.send("DOM.getDocument");const node=await cdp.send("DOM.querySelector",{nodeId:root.nodeId,selector:`.preview-frame [data-block-id="${actual[0].id}"] [data-source-vector-text=true]`});
  const ax=await cdp.send("Accessibility.getPartialAXTree",{nodeId:node.nodeId,fetchRelatives:true});
  const full=await cdp.send("Accessibility.getFullAXTree"),svg=ax.nodes.find(n=>n.role?.value==="SvgRoot"&&!n.ignored);
  assert(svg,"Actual SVG must expose its text, not only an opaque graphic");
  const walk=(id)=>{const n=full.nodes.find(x=>x.nodeId===id);return n?[n,...(n.childIds??[]).flatMap(walk)]:[]};
  const text=walk(svg.nodeId).filter(n=>n.role?.value==="StaticText"&&!n.ignored).map(n=>n.name?.value??"").join("");
  assert.equal(text,actual[0].text,"Actual browser AX text leaves preserve exact reading order");
 }finally{await cdp.detach();}
 const first=blocks.first(),second=blocks.nth(1);
 await first.locator("svg tspan").first().click();assert.equal(await first.getAttribute("data-selected"),"true");
 await second.focus();await second.press("Enter");assert.equal(await second.getAttribute("data-selected"),"true");
 return actual.length;
}
