import assert from "node:assert/strict";
import {writeFileSync} from "node:fs";
import {resolve} from "node:path";

// Capture the exact saved editor revision without changing paper size or content.
export async function captureSavedPreview(page, draft, dir, {guest=false}={}) {
  await page.getByText(guest?"Guest draft":"Saved · Rev " + draft.revision, { exact: true }).waitFor();
  await page.locator(".preview-frame .resume-sheet .sheet-block").first().waitFor();
  await page.waitForFunction((id) => Boolean(document.querySelector('.preview-frame [data-block-id="' + id + '"]')), draft.children[0].id);
  await page.evaluate(() => document.fonts.ready);
  await page.locator(".shell .toast").waitFor({state:"hidden",timeout:15000});
  await page.mouse.move(0, 0);
  await page.locator(".preview-frame [data-selected]").evaluateAll((nodes) => {
    for (const node of nodes) node.removeAttribute("data-selected");
  });
  const paper = draft.design.paper === "Letter" ? {width:816,height:1056} : {width:210*96/25.4,height:297*96/25.4};
  await page.addStyleTag({content:`
    .preview-frame { width: ${paper.width}px !important; height: ${paper.height}px !important; margin-block-end: 25px !important }
    .preview-frame .resume-sheet { transform: none !important }
    .preview-frame .sheet-block { box-shadow: none !important; outline: none !important }
    .sheet-copy { display: none !important }
  `});
  const frames = page.locator(".preview-frame");
  const pages = await frames.count();
  // A fractional viewport origin can make Chromium round opposite raster
  // edges differently (e.g. the same A4 page captures as 1123 or 1124px).
  // Translate the *whole* unchanged sheet onto an integer raster origin, then
  // capture the real DOM. Never crop/pad or resize a captured image.
  for (let i = 0; i < pages; i++) {
    const sheet = frames.nth(i).locator(".resume-sheet");
    await sheet.evaluate(el=>el.scrollIntoView({block:"center",inline:"nearest",behavior:"instant"}));
    const prior = await sheet.evaluate(el => {
      const box = el.getBoundingClientRect();
      const old = { value:el.style.getPropertyValue("transform"), priority:el.style.getPropertyPriority("transform") };
      el.style.setProperty("transform", `translate(${Math.round(box.x)-box.x}px,${Math.round(box.y)-box.y}px)`, "important");
      const translated = el.getBoundingClientRect();
      return { old, width:box.width, height:box.height, translated:{x:translated.x,y:translated.y,width:translated.width,height:translated.height} };
    });
    try {
      assert(Math.abs(prior.translated.width-prior.width)<.01 && Math.abs(prior.translated.height-prior.height)<.01, "Raster translation changed physical page size");
      assert(Math.abs(prior.translated.x-Math.round(prior.translated.x))<.01 && Math.abs(prior.translated.y-Math.round(prior.translated.y))<.01, "Raster origin was not aligned");
      const png = await sheet.screenshot({path: resolve(dir, "preview-" + (i + 1) + ".png"), scale:"css", animations:"disabled", timeout:60000});
      assert.equal(png.readUInt32BE(16), Math.ceil(prior.width), "Unexpected raster width");
      assert.equal(png.readUInt32BE(20), Math.ceil(prior.height), "Unexpected raster height");
    } finally {
      await sheet.evaluate((el, old) => { if(old.value) el.style.setProperty("transform",old.value,old.priority); else el.style.removeProperty("transform"); },prior.old);
    }
  }
  const preview = await frames.evaluateAll((els) => els.map((frame, idx) => {
    const sheet = frame.querySelector(".resume-sheet");
    const paper = sheet.getBoundingClientRect();
    const px = 72 / 96;
    function read(node) {
      const c = getComputedStyle(node);
      const b = node.getBoundingClientRect();
      const range = document.createRange(); range.selectNodeContents(node);
      const t = range.getBoundingClientRect();
      return { text: node.innerText, color: c.color, family: c.fontFamily, size: parseFloat(c.fontSize) * px,
        italic: c.fontStyle === "italic", align: c.textAlign, transform: c.textTransform,
        rect: [b.left - paper.left, b.top - paper.top, b.right - paper.left, b.bottom - paper.top].map(v=>v*px),
        ink: [t.left - paper.left, t.top - paper.top, t.right - paper.left, t.bottom - paper.top].map(v=>v*px), href: node.getAttribute("href") };
    }
    // Visible monogram initials are actual printed text outside normal blocks.
    // Read their DOM content in document order instead of ignoring extra PDF text.
    const renderedText = [...sheet.querySelectorAll(".sheet-block, .sheet-portrait:not(:has(img))")]
      .map(node => node.innerText).join("\n");
    let serial=0;
    const literalHyphenWraps=[];
    const styleRuns=[...sheet.querySelectorAll('.sheet-block, .sheet-portrait:not(:has(img))')].flatMap(block=>{
      const walker=document.createTreeWalker(block,NodeFilter.SHOW_TEXT),rows=[];
      while(walker.nextNode()){
        const n=walker.currentNode,p=n.parentElement;
        if(!p||!n.textContent.trim()||p.closest('.sheet-block, .sheet-portrait')!==block)continue;
        const c=getComputedStyle(p),r=document.createRange();r.selectNodeContents(n);
        if(!r.getClientRects().length||c.visibility==='hidden'||c.display==='none')continue;
        let marker=p.getAttribute('data-fidelity-font-node');if(!marker){marker=idx+'-'+(++serial);p.setAttribute('data-fidelity-font-node',marker);}
        const leaf=p.childNodes.length===1&&p.firstChild===n,transformOK=leaf||c.textTransform==='none';
        let underline=false,strike=false;for(let e=p;e&&sheet.contains(e);e=e.parentElement){const d=getComputedStyle(e).textDecorationLine;underline||=d.includes('underline');strike||=d.includes('line-through');}
        // A DOM logical token may wrap at its own literal hyphen. Witness
        // the actual adjacent glyph rectangles, without rewriting any text.
        if(c.textTransform==='none'&&r.getClientRects().length>1&&literalHyphenWraps.length<64){
          const rectAt=(offset)=>{const q=document.createRange();q.setStart(n,offset);q.setEnd(n,offset+1);const rs=q.getClientRects();if(rs.length!==1)return;const a=rs[0];if(a.width<=0||a.height<=0)return;return [a.left-paper.left,a.top-paper.top,a.right-paper.left,a.bottom-paper.top].map(v=>v*px);};
          for(const m of n.textContent.matchAll(/(?<!\S)[A-Za-z0-9]+(?:-[A-Za-z0-9]+)+(?!\S)/gu)){
            if(m[0].length>80||literalHyphenWraps.length>=64)continue;
            for(const split of m[0].matchAll(/-/gu)){
              const at=m.index+split.index,h=rectAt(at),right=rectAt(at+1);
              if(h&&right&&right[1]-h[1]>(h[3]-h[1])*.2&&right[0]<h[0]){
                literalHyphenWraps.push({token:m[0],left:m[0].slice(0,split.index+1),right:m[0].slice(split.index+1),hyphenRect:h,rightRect:right});
              }
            }
          }
        }
        rows.push({text:leaf?p.innerText:n.textContent,rawText:n.textContent,marker,childIndex:[...p.childNodes].indexOf(n),transformOK,color:c.color,requestedFamily:c.fontFamily,bold:Number(c.fontWeight)>=600,italic:/italic|oblique/.test(c.fontStyle),underline,strike,sizePt:parseFloat(c.fontSize)*px,rects:[...r.getClientRects()].map(x=>[x.left-paper.left,x.top-paper.top,x.right-paper.left,x.bottom-paper.top].map(v=>v*px)),fontVerified:false});
      }return rows;
    });
    return { page: idx + 1, renderedText, styleRuns, literalHyphenWraps, images: sheet.querySelectorAll("img").length, size: [paper.width * px, paper.height * px], inset: parseFloat(getComputedStyle(sheet).paddingLeft) * px,
      blocks: [...sheet.querySelectorAll(".sheet-block")].map(block => ({ id:block.dataset.blockId, ...read(block),
        dates: block.querySelector(".sheet-dates") ? read(block.querySelector(".sheet-dates")) : null,
        links: [...block.querySelectorAll("a[href]")].map((anchor) => ({
          ...read(anchor),
          fragments: [...anchor.getClientRects()].map(r =>
            [r.left - paper.left, r.top - paper.top, r.right - paper.left, r.bottom - paper.top].map(v => v * px)),
        })),
      })) };
  }));
  let cdp;
  try{
    cdp=await page.context().newCDPSession(page);try{await cdp.send('DOM.enable',{includeWhitespace:'all'})}catch{await cdp.send('DOM.enable')};await cdp.send('CSS.enable');
    const {root}=await cdp.send('DOM.getDocument',{depth:-1,pierce:true});const parents=new Map();
    function visit(n){const a=n.attributes??[];const i=a.indexOf('data-fidelity-font-node');if(i>=0)parents.set(a[i+1],n);for(const child of n.children??[])visit(child);for(const shadow of n.shadowRoots??[])visit(shadow)}visit(root);
    async function observed(nodeId){if(!nodeId)return null;try{const {fonts}=await cdp.send('CSS.getPlatformFontsForNode',{nodeId});const nonempty=fonts.filter(f=>Number(f.glyphCount)>0);if(!nonempty.length||nonempty.some(f=>!f.postScriptName))return null;const names=new Set(nonempty.map(f=>f.postScriptName+'|'+f.isCustomFont));return names.size===1?{family:nonempty[0].postScriptName,fonts:nonempty}:null}catch{return null}}
    const parentCache=new Map();for(const p of preview)for(const row of p.styleRuns){const parent=parents.get(row.marker);if(!parent||!row.transformOK)continue;let child=parent.children?.[row.childIndex];if(child?.nodeName!=='#text'||child.nodeValue!==row.rawText){const same=(parent.children??[]).filter(n=>n.nodeName==='#text'&&n.nodeValue===row.rawText);child=same.length===1?same[0]:undefined;}let proof=await observed(child?.nodeId);if(!proof){if(!parentCache.has(parent.nodeId))parentCache.set(parent.nodeId,await observed(parent.nodeId));proof=parentCache.get(parent.nodeId);}if(proof){row.family=proof.family;row.fontSources=proof.fonts;row.fontVerified=true;}}
  }catch(error){console.error('Actual browser face evidence unavailable',String(error));}finally{await cdp?.detach().catch(()=>{});await page.locator('[data-fidelity-font-node]').evaluateAll(nodes=>nodes.forEach(n=>n.removeAttribute('data-fidelity-font-node')));}
  for(const p of preview)for(const row of p.styleRuns){delete row.marker;delete row.childIndex;delete row.rawText;delete row.transformOK;}
  writeFileSync(resolve(dir, "preview.json"), JSON.stringify({revision:draft.revision,design:draft.design,pages:preview}, null, 2));
  return pages;
}
