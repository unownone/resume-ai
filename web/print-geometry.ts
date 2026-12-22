// Read the exact CSS coordinates produced by the same unscaled Sheet used in
// the editor. PDF export draws the text, not a screenshot, at these positions.
export type Box = { x: number; y: number; width: number; height: number };
export type TextInk = Box & {
  text: string; family: string; fontSize: number; weight: number; italic: boolean;
  color: string; spacing: number; href?: string; underline: boolean; strike: boolean;
  align: "left" | "right"; group: number; standalone?: boolean; baselineOffset?: number; vectorTop?: number;
};
// The same bounded inline continuity rule is used when deciding whether a
// whitespace-only fragment has visible glyphs on both sides and when grouping
// the resulting fragments into vector PDF text lines.
export function contiguousInlineInk(prior: TextInk, item: TextInk) {
  return !prior.standalone && !item.standalone && prior.group === item.group &&
    prior.align === item.align && Math.abs(prior.y-item.y) <= Math.min(prior.fontSize,item.fontSize)*.33 &&
    item.x >= prior.x && item.x <= prior.x+prior.width+Math.max(prior.fontSize,item.fontSize)*.60;
}
export type PrintPage = {
  box: Box;
  background: string;
  shapes: (Box & { color: string; radius?: number; opacity?: number })[];
  text: TextInk[];
  photos: (Box & { uri: string; radius: number })[];
};
const pt = 72 / 96;
const number = (value: string) => parseFloat(value) || 0;
function pdfColor(value: string): string {
  const match = /^color\(srgb\s+([.\d-]+)\s+([.\d-]+)\s+([.\d-]+)(?:\s*\/\s*([.\d]+))?\)$/iu.exec(value);
  if (!match) return value;
  const rgb = match.slice(1, 4).map((channel) => Math.round(Math.min(1,Math.max(0,Number(channel))) * 255));
  return match[4] === undefined ? "rgb(" + rgb.join(", ") + ")" : "rgba(" + [...rgb, match[4]].join(", ") + ")";
}
const inkColor = (value: string) => value && !["transparent", "rgba(0, 0, 0, 0)"].includes(value) && value;
const radiusInPoints = (radius: string, width: number, height: number) =>
  Math.min(width/2,height/2,radius.endsWith("%") ? Math.min(width,height)*number(radius)/100 : number(radius)*pt);
const segmenter = typeof Intl.Segmenter === "function" ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : null;

export function measurePrintPage(sheet: HTMLElement): PrintPage {
  const paper = sheet.getBoundingClientRect();
  const box = (rect: DOMRectReadOnly): Box => ({
    x: (rect.left - paper.left) * pt, y: (rect.top - paper.top) * pt,
    width: rect.width * pt, height: rect.height * pt,
  });
  const page: PrintPage = {
    box: box(paper), background: inkColor(getComputedStyle(sheet).backgroundColor) || "#ffffff", shapes: [], text: [], photos: [],
  };
  function rectShape(x: number, y: number, width: number, height: number, value: string, radius = 0, opacity = 1) {
    const color = pdfColor(value);
    if (width > 0 && height > 0 && opacity > 0 && inkColor(color))
      page.shapes.push({x, y, width, height, color, radius, opacity});
  }
  // Draw the supported page motifs from the same CSS accent and dimensions.
  const tone = getComputedStyle(sheet).getPropertyValue("--tone").trim();
  if (sheet.dataset.layout === "modern") rectShape(0,0,page.box.width,7*pt,tone);
  else if (sheet.dataset.motif === "edge") rectShape(0,0,10*pt,page.box.height,tone);
  function positionedPseudo(b: Box, css: CSSStyleDeclaration) {
    if (css.content === "none" || css.content === "normal" || css.position !== "absolute") return;
    const left = number(css.left)*pt, top = number(css.top)*pt;
    const w = css.width === "auto" ? b.width-left-number(css.right)*pt : number(css.width)*pt;
    const h = css.height === "auto" ? b.height-top-number(css.bottom)*pt : number(css.height)*pt;
    const x=b.x+left,y=b.y+top;
    const border=number(css.borderLeftWidth)*pt;
    const r=radiusInPoints(css.borderTopLeftRadius,w+2*border,h+2*border);
    if (border>0) rectShape(x,y,w+2*border,h+2*border,css.borderLeftColor,r,Number(css.opacity));
    rectShape(x+border,y+border,w,h,css.backgroundColor,Math.max(0,r-border),Number(css.opacity));
  }
  for (const el of sheet.querySelectorAll<HTMLElement>(".sheet-top, .sheet-columns, .sheet-main, .sheet-side, .sheet-block, .sheet-portrait")) {
    const b = box(el.getBoundingClientRect());
    const style = getComputedStyle(el);
    rectShape(b.x,b.y,b.width,b.height,style.backgroundColor,radiusInPoints(style.borderTopLeftRadius,b.width,b.height));
    if (el.classList.contains("sheet-top") || el.classList.contains("sheet-side") || el.classList.contains("sheet-section")) {
      const pseudo=getComputedStyle(el,"::before");
      positionedPseudo(b,pseudo);
      if (el.classList.contains("sheet-section") && sheet.dataset.heading === "dot") {
        const w=number(pseudo.width)*pt,h=number(pseudo.height)*pt;
        rectShape(b.x,b.y+(b.height-h)/2,w,h,pseudo.backgroundColor,w/2);
      }
    }
    const left = number(style.borderLeftWidth) * pt;
    const right = number(style.borderRightWidth) * pt;
    const top = number(style.borderTopWidth) * pt;
    const bottom = number(style.borderBottomWidth) * pt;
    rectShape(b.x,b.y,left,b.height,style.borderLeftColor);
    rectShape(b.x+b.width-right,b.y,right,b.height,style.borderRightColor);
    rectShape(b.x,b.y,b.width,top,style.borderTopColor);
    rectShape(b.x,b.y+b.height-bottom,b.width,bottom,style.borderBottomColor);
    if (el.classList.contains("sheet-section")) {
      // Decorative CSS rules are not present in the text tree.
      const after = getComputedStyle(el, "::after");
      const w = number(after.width) * pt, h = number(after.height) * pt;
      if (after.content !== "none" && after.content !== "normal" && h > 0 && w > 0)
        rectShape(b.x + b.width - w, b.y + (b.height - h) / 2, w, h, after.backgroundColor, 0, Number(after.opacity));
    }
  }
  for (const image of sheet.querySelectorAll<HTMLImageElement>(".sheet-portrait img")) {
    if (/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/u.test(image.src)) {
      const b = box(image.getBoundingClientRect());
      const frame = image.closest(".sheet-portrait");
      page.photos.push({ ...b, uri: image.src, radius: frame
        ? radiusInPoints(getComputedStyle(frame).borderTopLeftRadius,b.width,b.height) : 0 });
    }
  }
  const range = document.createRange();
  const canvas = document.createElement("canvas").getContext("2d");
  // Measure the actual inline baseline of the browser's range box (canvas
  // fontBoundingBoxAscent is rounded differently from DOM inline layout).
  const baselines=new Map<string,number>();
  function baselineOffset(css:CSSStyleDeclaration):number|undefined{
    const key=JSON.stringify([css.fontFamily,css.fontSize,css.fontWeight,css.fontStyle,css.fontSynthesis,css.lineHeight,css.textRendering,css.fontKerning]);
    const existing=baselines.get(key);
    if(existing!==undefined)return existing;
    const probe=document.createElement("div");
    Object.assign(probe.style,{position:"fixed",left:"-10000px",top:"0",width:"max-content",height:"auto",
      whiteSpace:"pre",visibility:"hidden",pointerEvents:"none",fontFamily:css.fontFamily,fontSize:css.fontSize,
      fontWeight:css.fontWeight,fontStyle:css.fontStyle,fontSynthesis:css.fontSynthesis,lineHeight:css.lineHeight,
      textRendering:css.textRendering,fontKerning:css.fontKerning});
    const glyph=document.createTextNode("H"), marker=document.createElement("span");
    Object.assign(marker.style,{display:"inline-block",width:"0",height:"0",padding:"0",border:"0",margin:"0",verticalAlign:"baseline"});
    probe.append(glyph,marker);document.body.append(probe);
    let offset:number;
    try {
      const probeRange=document.createRange();probeRange.selectNodeContents(glyph);
      offset=(marker.getBoundingClientRect().top-probeRange.getBoundingClientRect().top)*pt;
    } finally { probe.remove(); }
    if(!Number.isFinite(offset)||offset<=0)return;
    baselines.set(key,offset);return offset;
  }
  let group = 0;
  for (const block of sheet.querySelectorAll<HTMLElement>(".sheet-block, .sheet-portrait:not(:has(img))")) {
    group++;
    const start = page.text.length;
    const blockStyle = getComputedStyle(block);
    const blockDecoration = blockStyle.textDecorationLine;
    const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    let followsLayoutControl = false;
    for (let next = walker.nextNode(); next; next = walker.nextNode()) {
      const value = next.textContent ?? "";
      const el = next.parentElement;
      if (!el || !value) continue;
      const css = getComputedStyle(el);
      const variant = css.textTransform;
      const link = el.closest("a");
      // Decorations propagate through inline descendants but are not inherited as a CSS value.
      const linkUnderline = link && getComputedStyle(link).textDecorationLine.includes("underline");
      const underline = !!linkUnderline || blockDecoration.includes("underline") || css.textDecorationLine.includes("underline") || !!el.closest("u");
      let ordinarySpace: number | undefined;
      if (!link && canvas && blockStyle.direction === "ltr" && blockStyle.textAlign === "justify") {
        canvas.font = `${css.fontStyle} ${css.fontWeight} ${css.fontSize} ${css.fontFamily}`;
        ordinarySpace = canvas.measureText(" ").width + number(css.letterSpacing) + number(css.wordSpacing);
      }
      const strike = blockDecoration.includes("line-through") || css.textDecorationLine.includes("line-through") || !!el.closest("s");
      const glyphs = segmenter ? [...segmenter.segment(value)].map(({ segment }) => segment) : Array.from(value);
      let index = 0, startAt = 0, endAt = 0, previousTop: number | undefined;
      function flush() {
        if (endAt <= startAt) return;
        range.setStart(next!, startAt);
        range.setEnd(next!, endAt);
        const text = value.slice(startAt, endAt);
        const b = box(range.getBoundingClientRect());
        // Retain only actual measured whitespace here. A pure-space DOM text
        // node can separate two styled or linked runs on the same line.
        // It is kept below only if there is visible ink on both sides.
        if (!text.trim() && (b.width <= .01 || b.height <= .01)) return;
        const rightAligned = !!el!.closest(".sheet-dates, .sheet-trailing-detail");
        const ascent=/^[\x20-\x7e]+$/u.test(text)?baselineOffset(css):undefined;
        page.text.push({
          ...b, text: variant === "uppercase" ? text.toUpperCase() : variant === "lowercase" ? text.toLowerCase() : text,
          family: css.fontFamily, fontSize: number(css.fontSize) * pt, weight: number(css.fontWeight),
          italic: css.fontStyle !== "normal", color: pdfColor(css.color), spacing: number(css.letterSpacing) * pt,
          baselineOffset: ascent, href: link?.getAttribute("href") ?? undefined, underline, strike, align: rightAligned ? "right" : "left", group,
        });
      }
      for (const glyph of glyphs) {
        const end = index + glyph.length;
        // Tabs and explicit line breaks are browser positioning, not glyphs.
        // Keep the following measured origin instead of sending a control
        // code to the PDF font or joining runs across that visual gap.
        if (/[\t\r\n]/u.test(glyph)) {
          flush();
          group++;
          followsLayoutControl = true;
          startAt = endAt = index = end;
          previousTop = undefined;
          continue;
        }
        if (followsLayoutControl && /^\s+$/u.test(glyph)) {
          startAt = endAt = index = end;
          continue;
        }
        followsLayoutControl = false;
        range.setStart(next, index);
        range.setEnd(next, end);
        const r = range.getBoundingClientRect();
        // CSS justifies by expanding the spaces, not the word glyphs. The PDF
        // renderer lays out each captured run independently, so retain the
        // next run's browser-measured origin across expanded spaces.
        if (glyph === " " && ordinarySpace !== undefined && r.width > ordinarySpace + .5) {
          flush();
          group++;
          startAt = endAt = index = end;
          previousTop = undefined;
          continue;
        }
        if (!r.height || r.width < 0.01 || glyph === "\n" || previousTop !== undefined && Math.abs(previousTop - r.top) > 0.3) {
          flush();
          startAt = index;
          endAt = index;
        }
        if (r.height && r.width > 0.01 && glyph !== "\n") {
          endAt = end;
          previousTop = r.top;
        }
        index = end;
      }
      flush();
    }
    // Exclude whitespace at visual line starts/ends, at layout controls and
    // in collapsed ranges. Do not infer spaces from geometry alone: only
    // explicit source text with a measured range can become a PDF glyph.
    const fragments=page.text.slice(start);
    const interior:TextInk[]=[];
    for(let start=0;start<fragments.length;){
      let end=start+1;
      while(end<fragments.length && contiguousInlineInk(fragments[end-1],fragments[end])) end++;
      let firstInk=start, lastInk=end;
      while(firstInk<lastInk && !fragments[firstInk].text.trim()) firstInk++;
      while(lastInk>firstInk && !fragments[lastInk-1].text.trim()) lastInk--;
      interior.push(...fragments.slice(firstInk,lastInk));
      start=end;
    }
    page.text.splice(start,fragments.length,...interior);
    const first = page.text[start];
    if (first && block.dataset.marker) {
      const pseudo = getComputedStyle(block, "::before");
      const b = box(block.getBoundingClientRect());
      page.text.splice(start, 0, {
        ...first, x: b.x + number(pseudo.left) * pt, width: first.fontSize * 1.6, text: block.dataset.marker,
        color: pdfColor(pseudo.color), href: undefined, underline: false, strike: false, align: "left", standalone: true,
      });
    }
    if (first && block.classList.contains("sheet-section")) {
      const pseudo = getComputedStyle(block, "::before");
      if (pseudo.content === '"•"') page.text.splice(start, 0, {
        ...first, x: box(block.getBoundingClientRect()).x, width: first.fontSize * 1.6, text: "•",
        color: pdfColor(pseudo.color), href: undefined, underline: false, strike: false, align: "left", standalone: true,
      });
    }
  }
  return page;
}
