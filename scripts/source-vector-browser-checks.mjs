import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {chromium} from "playwright-core";
import {rasterBrowserIdentity,rasterChromiumArgs} from "./raster-browser-pin.mjs";
const base=new URL(process.env.BASE_URL),source=JSON.parse(readFileSync(process.env.SOURCE_VECTOR_FIXTURE,"utf8"));
const api=async(key,body)=>{const res=await fetch(new URL("/api/"+key,base),{method:"POST",headers:{Authorization:"Bearer dev",Origin:base.origin,"Content-Type":"application/json"},body:JSON.stringify(body)});const d=await res.json();assert(res.ok,JSON.stringify(d));return d;};
const ws=await api("workspace",{}),name="Synthetic reviewed vector interaction";
const saved=await api("draft_save",{name,folderId:ws.folders[0].id,children:source.children,design:source.design});const draft=saved.drafts.find(d=>d.name===name);assert(draft);
const identity=await rasterBrowserIdentity(),browser=await chromium.launch({executablePath:identity.path,args:rasterChromiumArgs});
try{
 const page=await browser.newPage({viewport:{width:1860,height:1350},deviceScaleFactor:1,reducedMotion:"reduce",colorScheme:"light"});
 await page.route("**/*",route=>{const url=new URL(route.request().url());return url.origin===base.origin||["data:","blob:"].includes(url.protocol)?route.continue():route.abort();});
 await page.goto(new URL("/resumes/"+draft.id,base).href);
 const svgs=page.locator(".preview-frame [data-source-vector-text=true]");
 await svgs.first().waitFor({timeout:25000});await page.locator(".resume-preview[data-source-lexical-preview-pending]").waitFor({state:"hidden"});
 assert(await svgs.count()>=4);
 const blocks=page.locator(".preview-frame .sheet-block:has([data-source-vector-text=true])");
 const actual=await blocks.evaluateAll(bs=>bs.map(b=>({id:b.dataset.blockId,text:b.innerText,content:b.textContent,svgText:b.querySelector("svg text").textContent,visible:b.querySelector("svg").getBoundingClientRect().width>0})));
 const flat=ns=>ns.flatMap(n=>[n,...flat(n.children??[])]);
 assert(actual.every(x=>x.visible&&x.text===x.content&&x.text===x.svgText&&x.text===flat(draft.children).find(n=>n.id===x.id)?.text));
 const selection=await blocks.evaluateAll(bs=>{const a=bs[0].querySelector("svg text"),b=bs[1].querySelector("svg text"),range=document.createRange();range.setStart(a,0);range.setEnd(b,b.childNodes.length);const sel=getSelection();sel.removeAllRanges();sel.addRange(range);const text=sel.toString();sel.removeAllRanges();return text;});
 assert.equal(selection.replace(/\n+/g,"\n"),actual[0].text+"\n"+actual[1].text); console.log("Selection delimiters",JSON.stringify(selection));
 const cdp=await page.context().newCDPSession(page);await cdp.send("DOM.enable");await cdp.send("Accessibility.enable");
 const {root}=await cdp.send("DOM.getDocument");const node=await cdp.send("DOM.querySelector",{nodeId:root.nodeId,selector:`.preview-frame [data-block-id="${actual[0].id}"] [data-source-vector-text=true]`});
 const ax=await cdp.send("Accessibility.getPartialAXTree",{nodeId:node.nodeId,fetchRelatives:true});

 // Check accessible static text reading order as actual browser AX leaves, not a duplicate label.
 const full=await cdp.send("Accessibility.getFullAXTree");const axSvg=ax.nodes.find(n=>n.backendDOMNodeId&&n.role?.value==="SvgRoot")??ax.nodes.find(n=>n.childIds?.length&&n.role?.value==="graphics-document");

 assert(axSvg,"Actual SVG must expose accessible text rather than an opaque graphic");{const walk=(id)=>{const x=full.nodes.find(n=>n.nodeId===id);return x?[x,...(x.childIds??[]).flatMap(walk)]:[]};const names=walk(axSvg.nodeId).filter(n=>n.role?.value==="StaticText"&&!n.ignored).map(n=>n.name?.value??"");assert.equal(names.join("").replace(/\s+/g,""),actual[0].text.replace(/\s+/g,""));}
 await cdp.detach();
 const first=blocks.first(),second=blocks.nth(1);
 await first.locator("svg tspan").first().click();assert.equal(await first.getAttribute("data-selected"),"true");
 await second.focus();await second.press("Enter");assert.equal(await second.getAttribute("data-selected"),"true");
 const linkCount=await page.locator(".preview-frame a[href]").count();assert(linkCount>=4);
 await page.setViewportSize({width:390,height:844});
 await page.getByRole("button",{name:"Preview",exact:true}).click();
 await svgs.first().waitFor();assert((await svgs.first().boundingBox()).width>0);
 assert.equal(await page.locator(".preview-frame a[href]").count(),linkCount);
 console.log("Vector source text exact copy, block click and keyboard, phone preview, unchanged links.",actual.length);
 // Compare whitespace separator to ordinary real HTML baseline with stale
 // witness removed. Save only a separate fictional draft, never a user record.
 const ordinaryDesign={...source.design};delete ordinaryDesign.nativeAdvanceWitnesses;
 const ordinary=await api("draft_save",{name:name+" ordinary",folderId:ws.folders[0].id,children:source.children,design:ordinaryDesign});
 const other=ordinary.drafts.find(d=>d.name===name+" ordinary");assert(other);
 await page.setViewportSize({width:1860,height:1350});
 await page.goto(new URL("/resumes/"+other.id,base).href);
 const ordinaryBlocks=page.locator(`.preview-frame [data-block-id="${actual[0].id}"],.preview-frame [data-block-id="${actual[1].id}"]`);
 await ordinaryBlocks.first().waitFor({timeout:20000});assert.equal(await page.locator(".preview-frame [data-source-vector-text=true]").count(),0);
 const ordinarySelection=await ordinaryBlocks.evaluateAll(bs=>{const a=bs[0].firstElementChild,b=bs[1].firstElementChild,range=document.createRange();range.setStart(a,0);range.setEnd(b,b.childNodes.length);const sel=getSelection();sel.removeAllRanges();sel.addRange(range);const text=sel.toString();sel.removeAllRanges();return text;});
 console.log("Ordinary selection delimiters",JSON.stringify(ordinarySelection));
 assert.equal(selection,ordinarySelection);
 // Receiver lacks usable SVG text metrics: ordinary real HTML must remain,
 // without a stale fixed line box or a repeated fallback cycle on zoom.
 await page.addInitScript(()=>{SVGTextContentElement.prototype.getStartPositionOfChar=function(){throw Error("unsupported test receiver")};});
 await page.goto(new URL("/resumes/"+draft.id,base).href);
 const fallback=page.locator(`.preview-frame [data-block-id="${actual[0].id}"]`);
 await fallback.waitFor({timeout:20000});await page.locator(".resume-preview[data-source-lexical-preview-pending]").waitFor({state:"hidden"});
 await page.waitForFunction(id=>{const b=document.querySelector('.preview-frame [data-block-id="'+id+'"]');return b&&!b.querySelector("svg[data-source-vector-text]")&&!b.style.height;},actual[0].id);
 assert.equal(await fallback.innerText(),actual[0].text);
 await page.setViewportSize({width:1200,height:900});assert.equal(await page.locator(".preview-frame [data-source-vector-text=true]").count(),0);
 assert.equal(await fallback.innerText(),actual[0].text);
 console.log("Unsupported SVG metrics safely restore ordinary selectable HTML.");
}finally{await browser.close();}
