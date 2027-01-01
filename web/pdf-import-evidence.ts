import {bindPdfPaintFontResources,validatePdfPaintFontBindings} from "./pdf-paint-font-evidence.ts";
import { uniformPdfPaper } from "./import-paper.ts";
import { edgeMarginMm } from "../packages/domain/page-design.ts";
import { IMPORT_LIMITS } from "../packages/domain/import-limits.ts";
import { exactPdfItemColor, exactPdfItemColorSpans, exactPdfLinkSubstring, type PdfTextSegment } from "./pdf-link-segments.ts";
import {validatePdfFontResourceEvidence,type PdfFontResourceEvidence} from "./pdf-font-version.ts";
import {readPdfSourceWordGeometry} from "./pdf-word-geometry.ts";
import {exactPdfPlainUnderlines} from "./pdf-plain-underline.ts";
import type { PdfVisualEvidence, PdfVisualPage, PdfObservedText } from "./pdf-visual-evidence.ts";
export const PDF_LIMITS = Object.freeze({ bytes: 12 * 1024 * 1024, pages: 12, milliseconds: 20_000, rows: IMPORT_LIMITS.rows, pageItems: 2400, totalText: IMPORT_LIMITS.totalText });
type Box = [number, number, number, number];
type Run = { text: string; link?: { href: string; evidence: "exact-annotation-span" } };
type Row = { sourceId: string; page: number; kind: "paragraph"; runs: Run[]; observedFont?: string };
type Geometry = { sourceId: string; bbox: Box; measuredSizePt?: number };
export type PdfEvidence = { evidence: { format: "pdf"; rows: Row[] }; pages: { page: number; widthPt: number; heightPt: number; rotation: number; rows: Geometry[] }[]; warnings: { page: number; code: string }[]; visualEvidence?:PdfVisualEvidence };
type Item = { str: string; transform: number[]; width: number; height: number; fontName: string; hasEOL: boolean };
type Annotation = { subtype?: string; url?: string; unsafeUrl?: string; rect?: number[]; quadPoints?:unknown };
type Page = { number: number; width: number; height: number; rotation: number; items: Item[]; annotations: Annotation[]; convert(x: number, y: number): number[]; fonts: Map<string, string>; fontResources?:ReadonlyMap<string,PdfFontResourceEvidence>; segments?:readonly PdfTextSegment[]; visualPage?:PdfVisualPage };
export function emptyPdfEvidence(): PdfEvidence {
  return {evidence:{format:"pdf",rows:[]}, pages:[],warnings:[]};
}

function safeURI(value: string | undefined): string | undefined {
  if (!value || value.length > 2048 || /[\s\\\u0000-\u001f\u007f]/u.test(value)) return;
  try {
    const uri = new URL(value);
    if (["http:", "https:"].includes(uri.protocol) && uri.hostname && !uri.username && !uri.password) return value;
    if (["mailto:", "tel:"].includes(uri.protocol) && uri.pathname) return value;
  } catch { /* Only explicit, supported absolute URIs. */ }
}

function projectedBox(a: number[], b: number[]): Box {
  return [Math.min(a[0],b[0]),Math.min(a[1],b[1]),Math.max(a[0],b[0]),Math.max(a[1],b[1])];
}
function roundBox(box: Box): Box {
  return box.map(n=>Math.round(n*1000)/1000) as Box;
}

export function isSymbolBulletFont(name: string | undefined): boolean {
  return !!name && /^(?:CMSY\d+|CMMI\d+|Symbol|ZapfDingbats|Wingdings\d*)$/iu.test(name.replace(/^[A-Z]{6}\+/u, "").trim());
}
const isSymbolOnlyText = (text: string) => /^[\s•◦▪‣⁃·|–—*]+$/u.test(text);
const dateRangeCellRe = /^(?:(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+)?(?:19|20)\d{2}(?:\s*(?:[-–—]|\bto\b)\s*(?:(?:(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+)?(?:19|20)\d{2}|Present|Current|Now))?$/iu;
const detailCellRe = /^(?:\([^()]{1,40}\)|(?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s]*)?)$/iu;

function isSameLineRightCell(row: Geometry, rowText: string, rows: readonly Geometry[], width: number): boolean {
  const [lx, , rx, base] = row.bbox;
  const trimmed = rowText.trim();
  if (!trimmed || lx < width * 0.5 || rx - lx > width * 0.42) return false;
  if (!dateRangeCellRe.test(trimmed) && !detailCellRe.test(trimmed)) return false;
  const peers = rows.filter(other => other !== row && Math.abs(other.bbox[3] - base) <= 1.25);
  return peers.length === 1 && peers[0].bbox[0] < width * 0.45 && lx - peers[0].bbox[2] >= 18;
}

function isCenteredSoloRow(row: Geometry, rows: readonly Geometry[], width: number): boolean {
  const [lx, , rx, base] = row.bbox;
  const center = (lx + rx) / 2;
  if (Math.abs(center - width / 2) > 4 || rx - lx >= width * 0.88) return false;
  return !rows.some(other => other !== row && Math.abs(other.bbox[3] - base) <= 1.25);
}

function keyValueCellIds(rows: readonly Geometry[], texts: ReadonlyMap<string, string>, width: number): Set<string> {
  const pairs: { left: Geometry; right: Geometry; tabX: number }[] = [];
  for (let i = 0; i < rows.length - 1; i++) {
    const a = rows[i], b = rows[i + 1];
    const [ax, , ar, ab] = a.bbox, [bx, , br, bb] = b.bbox;
    if (Math.abs(ab - bb) > 1.25 || ax >= width * 0.25 || ar - ax > width * 0.35 || bx - ar < 8 || bx > width * 0.45 || br <= bx) continue;
    const sameBaseline = rows.filter(r => Math.abs(r.bbox[3] - ab) <= 1.25);
    if (sameBaseline.length !== 2) continue;
    const lt = (texts.get(a.sourceId) ?? "").trim();
    if (!lt || lt.length > 40 || /[.!?]$/u.test(lt)) continue;
    pairs.push({ left: a, right: b, tabX: bx });
  }
  const ids = new Set<string>();
  for (let i = 0; i < pairs.length; i++) {
    let end = i + 1;
    while (end < pairs.length && Math.abs(pairs[end].tabX - pairs[i].tabX) <= 1.5 &&
      pairs[end].right.bbox[3] - pairs[end - 1].right.bbox[3] <= 28) end++;
    if (end - i >= 2) {
      for (let k = i; k < end; k++) { ids.add(pairs[k].left.sourceId); ids.add(pairs[k].right.sourceId); }
    }
    i = end - 1;
  }
  return ids;
}

export function appendPdfPage(out: PdfEvidence, input: Page): void {
  const {number, width, height, rotation, items, annotations, convert, fonts} = input;
  if (![width,height].every(n=>Number.isFinite(n)&&n>0&&n<=20_000)) throw Error("PDF contains an unsupported page size.");
  if (items.length > PDF_LIMITS.pageItems || annotations.length > PDF_LIMITS.pageItems) throw Error("PDF exceeds the per-page evidence limit.");
  const codes = new Set<string>(rotation ? ["rotated_text_order_unverified"] : []);
  const links:{ rect:Box; href:string; sourceRect:number[]; simple:boolean }[]=[];
  const unsupportedRects:Box[]=[];
  for(const annotation of annotations) {
    if(annotation.subtype!=="Link") continue;
    const href=safeURI(annotation.unsafeUrl ?? annotation.url);
    const b=annotation.rect;
    if(!href || !b || b.length!==4 || !b.every(Number.isFinite)) {
      if(b&&b.length===4&&b.every(Number.isFinite)) unsupportedRects.push(projectedBox(convert(b[0],b[1]),convert(b[2],b[3])));
      codes.add("unsupported_link_annotation"); continue;
    }
    links.push({rect:projectedBox(convert(b[0],b[1]),convert(b[2],b[3])),href,sourceRect:b,simple:annotation.quadPoints==null});
  }

  const geometry:Geometry[]=[];
  const rowTexts = new Map<string, string>();
  const [originX,originY]=convert(0,0), [unitX,unitY]=convert(0,1);
  const pointScale=Math.hypot(unitX-originX,unitY-originY);
  let line:{runs:Run[]; box:Box; baseline:number; font?:string; lastFontId:string; measuredSizePt?:number; eol:boolean; observations:PdfObservedText[]; firstItem:Item; lastItem:Item; rawCount:number; rowSpanEligible:boolean; baselineBroken:boolean; sawContentFont:boolean}|undefined;
  const visual:PdfVisualEvidence|undefined=input.visualPage?(out.visualEvidence??={pages:[],rows:Object.create(null)}):undefined;
  if(input.visualPage&&visual){
    visual.pages.push(input.visualPage);
    for(const [resourceId,resource] of input.fontResources??[]){
      if(!validatePdfFontResourceEvidence(resource)||resource.page!==number||resource.resourceId!==resourceId||fonts.get(resourceId)?.replace(/^[A-Z]{6}\+/u,"").trim()!==resource.faceName)continue;
      (visual.fontResources??=Object.create(null))[number+":"+resourceId]=resource;
    }
    if(input.visualPage.elements.length)codes.add("source_visual_elements_require_review");
    if(!input.visualPage.complete)codes.add("source_visual_metadata_unavailable");
  }
  function flush() {
    if (!line) return;
    if(line.runs.some(run=>run.text.trim())) {
      if(line.runs.length>40 || line.runs.reduce((n,r)=>n+r.text.length+(r.link?.href.length??0),0)>10_000) throw Error("PDF line exceeds the staging evidence limit.");
      if(out.evidence.rows.length>=PDF_LIMITS.rows) throw Error("PDF exceeds the "+PDF_LIMITS.rows+"-row staging limit. Split the file before importing.");
      const sourceId="pdf-row-"+(out.evidence.rows.length+1);
      const rowText=line.runs.map(run=>run.text).join("");
      rowTexts.set(sourceId, rowText);
      out.evidence.rows.push({sourceId,page:number,kind:"paragraph",runs:line.runs,...(line.font ? {observedFont:line.font}:{})});
      geometry.push({sourceId,bbox:roundBox(line.box),...(line.measuredSizePt===undefined ? {} : {measuredSizePt:line.measuredSizePt})});
      if(visual){
        // PDF.js may split a single exact showText command at justified
        // word gaps. Recover only a complete same-resource horizontal row,
        // with unchanged canonical text and independently measured raw ends.
        // Keep original text/link/row geometry untouched.
        const obs = line.observations;
        const needsRowSpanRecovery = obs.some(o=>o.text.trim()&&!o.color) ||
          obs.some((o,i)=>i>0&&o.paintIndex!==undefined&&o.paintIndex===obs[i-1].paintIndex);
        if(input.segments&&line.rawCount>1&&line.rowSpanEligible&&line.font&&line.measuredSizePt!==undefined&&needsRowSpanRecovery){
          const first=line.firstItem,last=line.lastItem,t=first.transform,x=t[4],y=t[5];
          const rowWidth=last.transform[4]+last.width-x;
          const spans=exactPdfItemColorSpans({str:rowText,transform:t,width:rowWidth,fontName:first.fontName},input.segments);
          if(spans?.length&&spans.every(span=>!!span.color))line.observations=spans.map(span=>({
            text:rowText.slice(span.start,span.end),bbox:roundBox(projectedBox(convert(span.x,y),convert(span.endX,y+first.height))),start:span.start,end:span.end,sizePt:line!.measuredSizePt,faceName:line!.font,color:span.color,
            ...(span.paintIndex!==undefined?{paintIndex:span.paintIndex}:{}),...(span.wordAdvances?.length?{wordAdvances:span.wordAdvances}:{}),
          }));
        }
        if(line.baselineBroken)line.observations=line.observations.map(({color:_c,...rest})=>rest);
        if(line.observations.some(o=>o.text.trim()&&!o.color))codes.add("source_text_color_unverified");
        visual.rows[sourceId]=line.observations;
        const resourceKey=number+":"+line.firstItem.fontName,resource=visual.fontResources?.[resourceKey];
        if(rotation===0&&Math.abs(pointScale-1)<=.001&&line.font&&line.font===resource?.faceName&&line.firstItem.fontName===line.lastFontId&&line.measuredSizePt!==undefined)
          (visual.rowFontResources??=Object.create(null))[sourceId]=resourceKey;
        if(input.segments&&input.visualPage&&rotation===0&&Math.abs(pointScale-1)<=.001){
          const words=readPdfSourceWordGeometry(rowText,line.observations,input.segments,fonts,convert);
          if(words)(visual.lexicalWords??=Object.create(null))[sourceId]=words;
          const marks=exactPdfPlainUnderlines(rowText,line.observations,input.segments,input.visualPage,convert,[...links,...unsupportedRects.map(rect=>({rect}))]);
          if(marks.length)(visual.plainUnderlines??=Object.create(null))[sourceId]=marks;
        }
      }
    }
    line=undefined;
  }

  for(const item of items) {
    const {str,transform:t,width:w,height:h,fontName,hasEOL}=item;
    if(!str || !str.trim()) { if(hasEOL) flush(); else if(line && str && line.runs.length<40) line.runs.push({text:" "}); continue; }
    if(str.length>2000 || !t || t.length!==6 || ![...t,w,h].every(Number.isFinite) || w<0 || h<0) throw Error("PDF contains malformed or oversized text evidence.");
    const font=fonts.get(fontName)?.replace(/^[A-Z]{6}\+/,"").trim().slice(0,150);
    const isSymbolItem = isSymbolBulletFont(font) && isSymbolOnlyText(str);
    const [,,,,x,y]=t;
    // Only horizontal text direction supports the simple item bounds used for link attribution.
    const horizontal=rotation===0&&t[0]>0&&Math.abs(t[1])<0.01&&Math.abs(t[2])<0.01;
    if(!horizontal) codes.add("rotated_text_order_unverified");
    const physicalSize=t[3]*pointScale;
    const measuredSizePt = horizontal && physicalSize>=6 && physicalSize<=60 && Math.abs((t[0]-t[3])*pointScale)<=.01 ? Math.round(physicalSize*10000)/10000 : undefined;
    const box=projectedBox(convert(x,y),convert(x+w,y+h));
    const baseline=convert(x,y)[1];
    const touchesVertical=(rect:Box)=>{
      if(box[3]<rect[1]||box[1]>=rect[3])return false;
      if(rect[1]-0.5<=baseline&&baseline<=rect[3]+0.5)return true;
      const overlap=Math.min(box[3],rect[3])-Math.max(box[1],rect[1]);
      return overlap>=Math.max(1,(box[3]-box[1])*0.25);
    };
    const touching= links.filter(({rect})=>box[2]>rect[0]&&box[0]<rect[2]&&touchesVertical(rect));
    const certain = new Set(touching.filter(({rect})=>horizontal&&rect[0]<=box[0]+0.2&&rect[2]>=box[2]-0.2&&rect[1]<=baseline&&rect[3]>=baseline).map(x=>x.href));
    const href=certain.size===1&&touching.every(x=>certain.has(x.href)) ? [...certain][0] : undefined;
    const canProposeSpans = !href && horizontal && Math.abs(pointScale-1)<=.001 && touching.length>=1 && touching.every(l=>l.simple) &&
      !unsupportedRects.some(rect=>box[2]>rect[0]&&box[0]<rect[2]&&touchesVertical(rect)) && Boolean(input.segments);
    let proposedSpans: { start: number; end: number; href: string }[] | undefined;
    if (canProposeSpans && input.segments) {
      const matched: { start: number; end: number; href: string }[] = [];
      let ok = true;
      for (const link of touching) {
        const range = exactPdfLinkSubstring(item, link.sourceRect, input.segments);
        if (!range) { ok = false; break; }
        matched.push({ ...range, href: link.href });
      }
      if (ok && matched.length > 0) {
        matched.sort((a, b) => a.start - b.start);
        const nonOverlapping = matched.every((m, idx) => idx === 0 || m.start >= matched[idx - 1].end);
        if (nonOverlapping) proposedSpans = matched;
      }
    }
    if(touching.length&&!href&&!proposedSpans) codes.add("link_range_requires_review");
    const runs:Run[]=proposedSpans?(()=>{
      const out:Run[]=[];let cursor=0;
      for(const span of proposedSpans){
        if(span.start>cursor)out.push({text:str.slice(cursor,span.start)});
        out.push({text:str.slice(span.start,span.end),link:{href:span.href,evidence:"exact-annotation-span"}});
        cursor=span.end;
      }
      if(cursor<str.length)out.push({text:str.slice(cursor)});
      return out;
    })():[{text:str,...(href?{link:{href,evidence:"exact-annotation-span" as const}}:{})}];
    const gap = line ? box[0]-line.box[2] : 0;
    if(line && (line.eol || Math.abs(baseline-line.baseline)>0.75 || gap<-0.75 || gap>Math.max(18,h*1.5))) flush();
    const color=visual&&horizontal&&Math.abs(pointScale-1)<=.001&&input.segments?exactPdfItemColor(item,input.segments):undefined;
    const colorSpans=visual&&horizontal&&Math.abs(pointScale-1)<=.001&&input.segments?exactPdfItemColorSpans(item,input.segments):undefined;
    const observations=(start:number):PdfObservedText[]=>colorSpans&&colorSpans.length>1?colorSpans.map(span=>({text:str.slice(span.start,span.end),bbox:roundBox(projectedBox(convert(span.x,y),convert(span.endX,y+h))),start:start+span.start,end:start+span.end,...(measuredSizePt===undefined?{}:{sizePt:measuredSizePt}),...(font?{faceName:font}:{}),...(span.color?{color:span.color}:{}),...(span.paintIndex!==undefined?{paintIndex:span.paintIndex}:{}),...(span.wordAdvances?.length?{wordAdvances:span.wordAdvances.map(a=>({...a,offset:start+a.offset}))}:{})})):[{text:str,bbox:roundBox(box),start,end:start+str.length,
      ...(measuredSizePt===undefined?{}:{sizePt:measuredSizePt}),...(font?{faceName:font}:{}),...(color?{color}:{}),...(colorSpans?.[0]?.paintIndex!==undefined?{paintIndex:colorSpans[0].paintIndex}:{}),
      ...(colorSpans?.[0]?.wordAdvances?.length?{wordAdvances:colorSpans[0].wordAdvances.map(a=>({...a,offset:start+a.offset}))}:{})}];
    if(!line) { line={runs,box,baseline,font:isSymbolItem?undefined:font,lastFontId:fontName,measuredSizePt:isSymbolItem?undefined:measuredSizePt,eol:hasEOL,observations:visual?observations(0):[],firstItem:item,lastItem:item,rawCount:1,rowSpanEligible:horizontal&&Math.abs(pointScale-1)<=.001&&!!font&&measuredSizePt!==undefined,baselineBroken:false,sawContentFont:!isSymbolItem}; continue; }
    const ft=line.firstItem.transform,previous=line.lastItem;
    if(Math.abs(t[5]-ft[5])>.025)line.baselineBroken=true;
    line.rowSpanEligible&&=horizontal&&fontName===line.firstItem.fontName&&line.rawCount<64&&Math.abs(t[0]-ft[0])<=.01&&Math.abs(t[3]-ft[3])<=.01&&Math.abs(t[5]-ft[5])<=.025&&Math.abs(h-line.firstItem.height)<=.025&&x>=previous.transform[4]+previous.width-.025;
    line.rawCount++;line.lastItem=item;
    const last=line.runs.at(-1)!;
    if(gap>Math.max(1,h*.12)&&!/\s$/u.test(last.text)&&!/^\s/u.test(str)) line.runs.push({text:" "});
    if(visual)line.observations.push(...observations(line.runs.reduce((n,r)=>n+r.text.length,0)));
    const contiguous=line.runs.at(-1);
    const first=runs[0];
    if(line.lastFontId===fontName && contiguous?.link?.href===first.link?.href && contiguous && contiguous.text.length+first.text.length<=2000) {
      contiguous.text+=first.text;line.runs.push(...runs.slice(1));
    } else line.runs.push(...runs);
    line.box=[Math.min(line.box[0],box[0]),Math.min(line.box[1],box[1]),Math.max(line.box[2],box[2]),Math.max(line.box[3],box[3])];
    if(!isSymbolItem){
      if(!line.sawContentFont){ line.font=font; line.measuredSizePt=measuredSizePt; line.sawContentFont=true; }
      else {
        if(line.font!==font||(!isSymbolBulletFont(fonts.get(line.lastFontId))&&line.lastFontId!==fontName)) line.font=undefined;
        if(line.measuredSizePt!==measuredSizePt) line.measuredSizePt=undefined;
      }
    }
    line.lastFontId=fontName;
    line.eol=hasEOL;
  }
  flush();
  if(visual&&input.segments&&rotation===0&&Math.abs(pointScale-1)<=.001){
    const bindings=bindPdfPaintFontResources(number,geometry,visual,input.segments,convert);
    if(Object.keys(bindings).length)Object.assign(visual.paintFontResources??=Object.create(null),bindings);
  }
  if(!geometry.length) codes.add("page_has_no_extractable_text");
  else if (items.some(item => item.str.trim() && !fonts.has(item.fontName))) codes.add("original_font_unverified");
  // Exclude verified single-column structures (right-aligned dates/details,
  // centered solo header/contact rows, and 2-column key-value rows) so they
  // don't trigger false multi-column reading-order warnings.
  const kvIds = keyValueCellIds(geometry, rowTexts, width);
  const proseRows = geometry.filter(row =>
    !kvIds.has(row.sourceId) &&
    !isCenteredSoloRow(row, geometry, width) &&
    !isSameLineRightCell(row, rowTexts.get(row.sourceId) ?? "", geometry, width),
  );
  // A gutter need not bisect the page (e.g. a compact left sidebar).
  // Ignore spanning rows when looking for a *possible* gutter; never reorder on this heuristic.
  if(proseRows.some(r=>r.bbox[2]<width/2)&&proseRows.some(r=>r.bbox[0]>width/2)) codes.add("multi_column_reading_order_requires_review");
  for (const {bbox:[left, , right]} of proseRows) {
    const gutter = right + Math.max(18, width * .035);
    if (left > width * .42 || gutter > width * .82) continue;
    const lhs = proseRows.filter(row => row.bbox[2] <= right);
    const rhs = proseRows.filter(row => row.bbox[0] >= gutter);
    if (lhs.length && rhs.length && lhs.some(a => rhs.some(b => Math.abs(a.bbox[3]-b.bbox[3]) <= 24))) {
      codes.add("multi_column_reading_order_requires_review"); break;
    }
  }
  out.pages.push({page:number,widthPt:width,heightPt:height,rotation,rows:geometry});
  out.warnings.push(...[...codes].map(code=>({page:number,code})));
}

export function finishPdfEvidence(out: PdfEvidence): PdfEvidence {
  if(!out.evidence.rows.length) throw Error("No extractable text. An image-only PDF needs OCR before import.");
  if(out.evidence.rows.reduce((n,row)=>n+row.runs.reduce((s,run)=>s+run.text.length+(run.link?.href.length??0),0),0)>PDF_LIMITS.totalText) throw Error("PDF exceeds the total staging evidence limit.");
  return out;
}

// Local advisory data only. Never send source geometry or save these proposals automatically.
export function proposePdfGeometry(
  source: PdfEvidence,
  provenance: readonly {sourceId:string;blockId:string;page?:number}[],
) {
  const {pages}=source;
  if (!pages.length || pages.length>PDF_LIMITS.pages || !pages.every((page,index)=>page.page===index+1))
    return {typography:[]};
  const near = (actual:number,expected:number) => Number.isFinite(actual) && Math.abs(actual-expected)<=.35;
  const paper = pages.every(p=>!p.rotation && near(p.widthPt,595.276) && near(p.heightPt,841.89)) ? "A4" as const :
    pages.every(p=>!p.rotation && near(p.widthPt,612) && near(p.heightPt,792)) ? "Letter" as const : undefined;
  const typography = pages.flatMap(page=>page.rotation ? [] : page.rows.flatMap(row=>{
    const {sourceId,measuredSizePt:sizePt}=row;
    if (typeof sizePt!=="number" || !Number.isFinite(sizePt) || sizePt<6 || sizePt>60) return [];
    const matches = provenance.filter(item=>item.sourceId===sourceId && item.page===page.page);
    if (matches.length!==1) return [];
    const [match]=matches;
    if (!match.blockId || provenance.filter(item=>item.blockId===match.blockId).length!==1) return [];
    return [{sourceId,blockId:match.blockId,sizePt}];
  }));
  return { ...(paper ? {paper} : {}), typography };
}


// The observed text start is not document margin metadata. Restrict an advisory
// left-inset proposal to repeated, dominant alignment on each uniform page.
// No assumption is made about the other three edges, columns or order.
export function proposePdfLeftInset(source: PdfEvidence): number | undefined {
  const {pages,warnings}=source;
  if(pages.length<2 || pages.length>PDF_LIMITS.pages || !uniformPdfPaper(pages) ||
    !pages.every((p,i)=>p.page===i+1) || warnings.some(w=>
      ["multi_column_reading_order_requires_review","rotated_text_order_unverified","page_has_no_extractable_text"].includes(w.code))) return;
  const epsilon=.75; // physical points, not pixels
  const results=pages.map(page=>{
    if(page.rows.length<4 || page.rows.some(({bbox:[x,y,r,b]})=>![x,y,r,b].every(Number.isFinite)||x<0||r<=x||r>page.widthPt+.75||y<0||b<=y||b>page.heightPt+.75)) return;
    const aligned=page.rows.filter(r=>typeof r.measuredSizePt==="number"&&Number.isFinite(r.measuredSizePt)&&r.measuredSizePt>=6&&r.measuredSizePt<=60).map(r=>r.bbox[0]).sort((a,b)=>a-b);
    // A dominant cluster must contain >=75% of ALL extracted rows and start at
    // the leftmost observed text. Reject left outliers, rather than guessing
    // whether they belong to a hanging bullet, gutter or sidebar.
    const left=Math.min(...page.rows.map(r=>r.bbox[0]));
    const cluster=aligned.filter(x=>x-left<=epsilon);
    if(cluster.length<4 || cluster.length/page.rows.length<.75) return;
    return cluster[Math.floor(cluster.length/2)];
  });
  if(results.some(x=>x===undefined)) return;
  const positions=results as number[];
  if(Math.max(...positions)-Math.min(...positions)>epsilon) return;
  const mm=Math.round(positions.sort((a,b)=>a-b)[Math.floor(positions.length/2)]*25.4/72*100)/100;
  return mm>=edgeMarginMm.min && mm<=edgeMarginMm.max ? mm : undefined;
}

// Adopt only added, proved link spans from an optional operator pass. Never
// replace the text-only evidence's rows, provenance, fonts or page geometry.
// A timeout, reparse disagreement or increased budget simply keeps the
// original warning and unchanged evidence.
export function mergeVerifiedLinkSpans(original:PdfEvidence,verified:PdfEvidence):PdfEvidence {
  if(JSON.stringify(original.pages)!==JSON.stringify(verified.pages) ||
    original.evidence.rows.length!==verified.evidence.rows.length)return original;
  const recoveredPages=new Set<number>();
  const rows:Row[]=[];
  for(const [index,row] of original.evidence.rows.entries()){
    const other=verified.evidence.rows[index];
    if(row.sourceId!==other.sourceId||row.page!==other.page||row.kind!==other.kind||
        row.runs.map(r=>r.text).join("")!==other.runs.map(r=>r.text).join(""))return original;
    const old=linkedCharacters(row.runs),next=linkedCharacters(other.runs);
    if(old.length!==next.length||next.some(h=>h!==undefined&&safeURI(h)!==h)||
        old.some((h,i)=>h!==undefined&&next[i]!==h))return original;
    if(next.some((h,i)=>h!==undefined&&old[i]===undefined)){
      recoveredPages.add(row.page);
      rows.push({...row,runs:other.runs});
    }else rows.push(row);
  }
  if(!recoveredPages.size)return original;
  const result={...original,evidence:{...original.evidence,rows},warnings:original.warnings.filter(w=>
    w.code!=="link_range_requires_review"||!recoveredPages.has(w.page)||
    verified.warnings.some(v=>v.page===w.page&&v.code===w.code))};
  try {
    if(rows.some(row=>row.runs.length>40||row.runs.reduce((n,r)=>n+r.text.length+(r.link?.href.length??0),0)>10_000))return original;
    return finishPdfEvidence(result);
  }catch{return original;}
}
function linkedCharacters(runs:readonly Run[]):(string|undefined)[]{
  return runs.flatMap(run=>Array<string|undefined>(run.text.length).fill(run.link?.href));
}

/** Adopt local-only operator evidence only on exact independent row/geometry/link agreement. */
export function mergeVerifiedVisualEvidence<T extends PdfEvidence>(base:T,verified:PdfEvidence):T{
 const visual=verified.visualEvidence;
 if(!visual||base.evidence.rows.length!==verified.evidence.rows.length||JSON.stringify(base.pages)!==JSON.stringify(verified.pages))return markVisualUnavailable(base);
 for(const [i,row] of base.evidence.rows.entries()){
  const other=verified.evidence.rows[i];
  if(row.sourceId!==other.sourceId||row.page!==other.page||row.kind!==other.kind||row.runs.map(r=>r.text).join("")!==other.runs.map(r=>r.text).join("")||
    JSON.stringify(linkedCharacters(row.runs))!==JSON.stringify(linkedCharacters(other.runs)))return markVisualUnavailable(base);
  const text=row.runs.map(r=>r.text).join("");
  const observations=visual.rows[row.sourceId];
  if(!observations||observations.some(o=>!Number.isInteger(o.start)||!Number.isInteger(o.end)||o.start<0||o.end>text.length||o.start>=o.end||text.slice(o.start,o.end)!==o.text))return markVisualUnavailable(base);
 }
 const resources=Object.entries(visual.fontResources??{}),bindings=Object.entries(visual.rowFontResources??{});
 if(resources.length>256||bindings.length>base.evidence.rows.length||resources.some(([key,r])=>!validatePdfFontResourceEvidence(r)||key!==r.page+":"+r.resourceId||!verified.pages.some(p=>p.page===r.page))||
    bindings.some(([sourceId,key])=>{const r=visual.fontResources?.[key],row=verified.evidence.rows.find(x=>x.sourceId===sourceId);return !r||!row||r.page!==row.page||r.faceName!==row.observedFont;}))return markVisualUnavailable(base);
 if(!validatePdfPaintFontBindings(verified,visual))return markVisualUnavailable(base);
 const codes=new Set(["type3_text_substituted","source_visual_elements_require_review","source_visual_metadata_unavailable","source_text_color_unverified"]);
 return {...base,visualEvidence:visual,warnings:[...base.warnings.filter(w=>!codes.has(w.code)),...verified.warnings.filter(w=>codes.has(w.code))]};
}
export function markVisualUnavailable<T extends PdfEvidence>(base:T):T{
 return {...base,warnings:[...base.warnings,...base.pages.filter(p=>!base.warnings.some(w=>w.page===p.page&&w.code==="source_visual_metadata_unavailable")).map(p=>({page:p.page,code:"source_visual_metadata_unavailable"}))]};
}
