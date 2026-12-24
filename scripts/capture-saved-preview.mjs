import {alignPreviewFrameRaster} from "./align-preview-frame-raster.mjs";
import assert from "node:assert/strict";
import {writeFileSync} from "node:fs";
import {resolve} from "node:path";

// Capture the exact saved editor revision without changing paper size or content.
export async function captureSavedPreview(page, draft, dir, {guest=false}={}) {
  await page.getByText(guest?"Guest draft":"Saved · Rev " + draft.revision, { exact: true }).waitFor();
  await page.locator(".preview-frame .resume-sheet .sheet-block").first().waitFor();
  await page.waitForFunction((id) => Boolean(document.querySelector('.preview-frame [data-block-id="' + id + '"]')), draft.children[0].id);
  await page.evaluate(() => document.fonts.ready);
  await page.locator(".resume-preview[data-marked-preview-pending], .resume-preview[data-source-lexical-preview-pending]").waitFor({state:"hidden",timeout:15000});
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
  // Translate the whole clipping frame and unchanged sheet onto an integer raster origin, then
  // capture the real DOM. Never crop/pad or resize a captured image.
  for (let i = 0; i < pages; i++) {
    const sheet = frames.nth(i).locator(".resume-sheet");
    await sheet.evaluate(el=>el.scrollIntoView({block:"center",inline:"nearest",behavior:"instant"}));
    const prior=await alignPreviewFrameRaster(frames.nth(i));
    try {
      const png=await sheet.screenshot({path:resolve(dir,"preview-"+(i+1)+".png"),scale:"css",animations:"disabled",timeout:60000});
      assert.equal(png.readUInt32BE(16),Math.ceil(prior.width),"Unexpected raster width");
      assert.equal(png.readUInt32BE(20),Math.ceil(prior.height),"Unexpected raster height");
      await prior.verify();
    }finally{await prior.restore();}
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
          const glyphRect=(target,offset)=>{const q=document.createRange();q.setStart(target,offset);q.setEnd(target,offset+1);const rs=q.getClientRects();if(rs.length!==1)return;const a=rs[0];if(a.width<=0||a.height<=0)return;return [a.left-paper.left,a.top-paper.top,a.right-paper.left,a.bottom-paper.top].map(v=>v*px);};
          const rectAt=offset=>glyphRect(n,offset);
          // Optional baseline witness for native literal-wrap comparison.
          // A zero-width baseline marker is inserted only after screenshots,
          // within a temporary split of this exact text node. Reject if ANY
          // block glyph rect, block text, or block bounds changes. Restore the
          // original Text object and its bytes before the next observation.
          const close=(a,b)=>!!a&&!!b&&a.length===b.length&&a.every((v,i)=>Number.isFinite(v)&&Number.isFinite(b[i])&&Math.abs(v-b[i])<=.02*px);
          const boxOf=()=>{const q=block.getBoundingClientRect();return [q.left-paper.left,q.top-paper.top,q.right-paper.left,q.bottom-paper.top].map(v=>v*px);};
          // Compare every UTF-16 code unit in the block (including spaces)
          // before/during/after the probe. Cap work, reject rotated/non-LTR
          // or non-horizontal layout rather than guessing an inline axis.
          const glyphSnapshot=()=>{
            const list=[],w=document.createTreeWalker(block,NodeFilter.SHOW_TEXT);
            while(w.nextNode()){
              const t=w.currentNode;if(!t.data.length)continue;
              if(list.length+t.data.length>4096)return;
              for(let i=0;i<t.data.length;i++){
                const q=document.createRange();q.setStart(t,i);q.setEnd(t,i+1);
                list.push([...q.getClientRects()].flatMap(a=>[a.left-paper.left,a.top-paper.top,a.right-paper.left,a.bottom-paper.top].map(v=>v*px)));
              }
            }
            return list;
          };
          const sameSnapshot=(a,b)=>!!a&&!!b&&a.length===b.length&&a.every((r,i)=>close(r,b[i]));
          const horizontal=()=>{
            for(let e=p;e&&sheet.contains(e);e=e.parentElement){
              const style=getComputedStyle(e);
              if(style.writingMode!=="horizontal-tb"||style.direction!=="ltr")return false;
              if(style.transform!=="none"){
                try{const m=new DOMMatrixReadOnly(style.transform);if(!m.is2D||Math.abs(m.a-1)>.001||Math.abs(m.d-1)>.001||Math.abs(m.b)>.001||Math.abs(m.c)>.001)return false;}catch{return false;}
              }
            }return true;
          };
          const probeBaselineAt=(offset,after,tokenStart,tokenLength,targetOffset=offset)=>{
            const parent=n.parentNode,original=n.data;
            if(!parent||tokenLength>80||offset<0||offset>=original.length||!horizontal())return;
            const priorText=block.innerText,priorBox=boxOf(),priorRects=Array.from({length:tokenLength},(_,i)=>rectAt(tokenStart+i));
            const priorGlyphs=glyphSnapshot();
            if(priorRects.some(r=>!r)||!priorGlyphs)return;
            const splitAt=offset+(after?1:0),reference=rectAt(offset),target=rectAt(targetOffset);
            // A fallback marker is valid only on the same typographic
            // baseline line: exact same text node/loaded face AND both
            // independently measured target and probe Range vertical edges.
            if(!reference||!target||!close([reference[1],reference[3]],[target[1],target[3]]))return;
            if(targetOffset!==offset&&!(/^[ ]$/u.test(original[splitAt]??"")||/^[ ]$/u.test(original[splitAt-1]??"")))return;
            let tail,probe,result;
            try{
              tail=n.splitText(splitAt);
              probe=document.createElement("span");
              Object.assign(probe.style,{display:"inline-block",width:"0px",height:"0px",verticalAlign:"baseline",margin:"0px",padding:"0px",border:"0px",fontSize:"0px",lineHeight:"0px"});
              parent.insertBefore(probe,tail);
              const markerBox=probe.getBoundingClientRect(),during=Array.from({length:tokenLength},(_,i)=>{
                const j=tokenStart+i;return j<splitAt?glyphRect(n,j):glyphRect(tail,j-splitAt);
              });
              const baseline=(markerBox.bottom-paper.top)*px,x=(markerBox.left-paper.left)*px,edge=reference[after?2:0];
              if(Number.isFinite(baseline)&&Math.abs(x-edge)<=.05*px&&baseline>=reference[1]&&baseline<=reference[3]&&
                 block.innerText===priorText&&close(priorBox,boxOf())&&during.every((r,i)=>close(priorRects[i],r))&&sameSnapshot(priorGlyphs,glyphSnapshot()))result=baseline;
            }catch{/* optional witness only */}
            finally{probe?.remove();if(tail){n.data=original;tail.remove();}}
            const restored=Array.from({length:tokenLength},(_,i)=>rectAt(tokenStart+i));
            if(n.data!==original||block.innerText!==priorText||!close(priorBox,boxOf())||!restored.every((r,i)=>close(priorRects[i],r))||!sameSnapshot(priorGlyphs,glyphSnapshot()))
              throw Error("Temporary glyph-baseline witness did not restore the exact preview geometry");
            return Number.isFinite(result)?{baseline:result,kind:targetOffset===offset?"direct":"same-line-whitespace",probeRect:reference}:undefined;
          };
          const baselineAt=(offset,after,tokenStart,tokenLength)=>{
            const direct=probeBaselineAt(offset,after,tokenStart,tokenLength);
            if(direct)return direct;
            const target=rectAt(offset);if(!target)return;
            const positions=[];
            // Marginal whitespace boundaries avoid splitting a kerning or
            // ligature pair. Never infer a baseline across text nodes or
            // across lines; cap probes and require full restore invariance.
            for(let j=Math.max(0,offset-120);j<=Math.min(n.length-1,offset+120);j++){
              if(n.data[j]!==" ")continue;
              for(const [at,side] of [[j,true],[j,false],[j-1,true],[j+1,false]]){
                if(at<0||at>=n.length||Math.abs(at-offset)>120)continue;
                const q=rectAt(at);if(!q||!close([q[1],q[3]],[target[1],target[3]]))continue;
                positions.push({at,side,distance:Math.abs(at-offset)});
              }
            }
            const seen=new Set();
            for(const {at,side} of positions.sort((a,b)=>a.distance-b.distance)){
              const key=at+":"+side;if(seen.has(key))continue;seen.add(key);if(seen.size>6)break;
              const proof=probeBaselineAt(at,side,tokenStart,tokenLength,offset);
              if(proof)return proof;
            }
          };
          for(const m of n.textContent.matchAll(/(?<!\S)[A-Za-z0-9]+(?:-[A-Za-z0-9]+)+(?!\S)/gu)){
            if(m[0].length>80||literalHyphenWraps.length>=64)continue;
            for(const split of m[0].matchAll(/-/gu)){
              const at=m.index+split.index,h=rectAt(at),right=rectAt(at+1);
              if(h&&right&&right[1]-h[1]>(h[3]-h[1])*.2&&right[0]<h[0]){
                const hb=baselineAt(at,false,m.index,m[0].length),rb=baselineAt(at+1,true,m.index,m[0].length);
                literalHyphenWraps.push({token:m[0],left:m[0].slice(0,split.index+1),right:m[0].slice(split.index+1),hyphenRect:h,rightRect:right,
                  ...(hb&&rb&&block.dataset.blockId?{
                    blockId:block.dataset.blockId,hyphenBaselinePt:hb.baseline,rightBaselinePt:rb.baseline,hyphenBaselineWitness:hb.kind,rightBaselineWitness:rb.kind,hyphenBaselineProbeRect:hb.probeRect,rightBaselineProbeRect:rb.probeRect,fontMarker:marker,fontChildIndex:[...p.childNodes].indexOf(n),
                  }:{})});
              }
            }
          }
          r.selectNodeContents(n);
        }
        rows.push({text:leaf&&p instanceof HTMLElement?p.innerText:n.textContent,rawText:n.textContent,marker,childIndex:[...p.childNodes].indexOf(n),transformOK,color:c.color,requestedFamily:c.fontFamily,bold:Number(c.fontWeight)>=600,italic:/italic|oblique/.test(c.fontStyle),underline,strike,sizePt:parseFloat(c.fontSize)*px,rects:[...r.getClientRects()].map(x=>[x.left-paper.left,x.top-paper.top,x.right-paper.left,x.bottom-paper.top].map(v=>v*px)),fontVerified:false});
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
  for(const p of preview){
    for(const witness of p.literalHyphenWraps){
      const row=p.styleRuns.find(r=>r.marker===witness.fontMarker&&r.childIndex===witness.fontChildIndex);
      if(row?.fontVerified&&row.family&&row.fontSources?.every(f=>f.isCustomFont&&f.postScriptName===row.family)){
        witness.fontVerified=true;witness.family=row.family;witness.sizePt=row.sizePt;witness.bold=row.bold;witness.italic=row.italic;
      }else{
        delete witness.blockId;delete witness.hyphenBaselinePt;delete witness.rightBaselinePt;delete witness.hyphenBaselineWitness;delete witness.rightBaselineWitness;delete witness.hyphenBaselineProbeRect;delete witness.rightBaselineProbeRect;
      }
      delete witness.fontMarker;delete witness.fontChildIndex;
    }
    for(const row of p.styleRuns){delete row.marker;delete row.childIndex;delete row.rawText;delete row.transformOK;}
  }
  writeFileSync(resolve(dir, "preview.json"), JSON.stringify({revision:draft.revision,design:draft.design,pages:preview}, null, 2));
  return pages;
}
