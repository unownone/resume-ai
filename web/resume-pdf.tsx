import React from "react";
import type { ResumeDraft } from "../packages/domain/types.ts";
import { Document, Font, Image, Link, Page, Text, View, pdf } from "@react-pdf/renderer";
import { safeHref } from "../packages/domain/rich-text.ts";
import { capturePrintPages } from "./Preview.tsx";
import type { PrintPage, TextInk } from "./print-geometry.ts";
import { pdfTextValue } from "./pdf-text.ts";
import { defaultFontName, pdfSupportedFamily } from "../packages/fonts/catalog.ts";
import { prepareRemoteFont, usedRemoteFamilies } from "./remote-resume-fonts.ts";
import type { RemoteResumeFont } from "./remote-resume-fonts.ts";
import { resumeFonts } from "./resume-fonts.ts";
import fontInterExt400normal from "@fontsource/inter/files/inter-latin-ext-400-normal.woff?url";
import fontInterExt600normal from "@fontsource/inter/files/inter-latin-ext-600-normal.woff?url";
import fontInterExt700normal from "@fontsource/inter/files/inter-latin-ext-700-normal.woff?url";
import fontInterExt400italic from "@fontsource/inter/files/inter-latin-ext-400-italic.woff?url";
import fontInterExt700italic from "@fontsource/inter/files/inter-latin-ext-700-italic.woff?url";

export type ResumePdfDraft = Pick<ResumeDraft, "children" | "design" | "photo"> & { name?: string };

// Embed static font files from the same families used in the preview.
for (const family of resumeFonts) Font.register({ family: family.name, fonts: [...family.fonts] });
Font.register({ family: "Inter Latin Extended", fonts: [{src: fontInterExt400normal, fontWeight: 400, fontStyle: "normal"}, {src: fontInterExt600normal, fontWeight: 600, fontStyle: "normal"}, {src: fontInterExt700normal, fontWeight: 700, fontStyle: "normal"}, {src: fontInterExt400italic, fontWeight: 400, fontStyle: "italic"}, {src: fontInterExt700italic, fontWeight: 700, fontStyle: "italic"}] });
function resolvedWeight(requested: number, available: readonly number[]) {
  const above = available.filter((weight) => weight >= requested);
  const below = available.filter((weight) => weight < requested).reverse();
  // Match the CSS static-face selection rule, in particular 400–500.
  if (requested >= 400 && requested <= 500)
    return above.find((weight) => weight <= 500) ?? below[0] ?? above[0];
  return requested < 400 ? below[0] ?? above[0] : above[0] ?? below[0];
}
type Decoration = "underline" | "line-through" | "underline line-through" | "none";

function inkStyle(item: TextInk, remote: ReadonlyMap<string, RemoteResumeFont>) {
  const family = item.family.match(/^["']?([^,"']+?) Resume["']?(?:,|$)/u)?.[1] ?? defaultFontName;
  const optional = remote.get(family);
  const style = item.italic ? "italic" as const : "normal" as const;
  const bundled = resumeFonts.find(({ name }) => name === family) ?? resumeFonts[0];
  const weights = optional ? optional.faces.filter((face) => face.style === style).map((face) => face.weight) : bundled.weights;
  const decoration: Decoration = item.underline
    ? item.strike ? "underline line-through" : "underline"
    : item.strike ? "line-through" : "none";
  // React PDF selects the first actual font with a glyph. Use the same
  // ordered bundled fallbacks as the measured preview rather than dropping
  // characters via the renderer's implicit Helvetica fallback.
  const primary = optional ? optional.name : bundled.name;
  const fallback = [...new Set([primary, "Inter", "Source Serif 4"])];
  return {
    fontFamily: fallback,
    fontWeight: resolvedWeight(item.weight, weights), fontSize: item.fontSize,
    fontStyle: style, color: item.color, textDecoration: decoration, letterSpacing: item.spacing,
  };
}

// Keep contiguous, differently styled runs inside one text line. Independent
// PDF text objects can drop a leading space at a style change, which made
// WebKit output extract "reliablepipelines" even when the screen showed a space.
function linesFor(items: TextInk[]): TextInk[][] {
  const lines: TextInk[][] = [];
  for (const item of items) {
    const line = lines.at(-1);
    const prior = line?.at(-1);
    if (prior && line && !prior.standalone && !item.standalone && prior.group === item.group &&
      prior.align === item.align && Math.abs(prior.y-item.y) <= Math.min(prior.fontSize,item.fontSize)*.33 &&
      item.x >= prior.x && item.x <= prior.x+prior.width+Math.max(prior.fontSize,item.fontSize)*.60) {
      line.push(item);
    } else lines.push([item]);
  }
  return lines;
}

function PdfInkLine({ line, remote }: { line: TextInk[]; remote: ReadonlyMap<string, RemoteResumeFont> }) {
  const first = line[0];
  let right = 0;
  for (const item of line) right = Math.max(right,item.x+item.width);
  const exact = right-first.x;
  const width = Math.max(first.fontSize,exact+Math.max(3,exact*.04));
  const x = first.align === "right" ? right-width : first.x;
  return (
    <Text wrap={false} hyphenationCallback={(word) => [word]} style={{
      ...inkStyle(first, remote), textDecoration: undefined, position:"absolute",
      top:Math.min(...line.map((r)=>r.vectorTop??r.y)), left:x, width, lineHeight:1, textAlign:first.align,
    }}>
      {line.map((item,n) => {
        const ink=inkStyle(item, remote);
        const href=safeHref(item.href);
        const tokens=pdfTextValue(item.text).split(/(₹+)/u).filter(Boolean).map((value,i) =>
          /^₹+$/u.test(value) ? <Text key={i} style={{fontFamily:"Inter Latin Extended"}}>{value}</Text> : value,
        );
        return href ? <Link src={href} key={n} style={ink}>{tokens}</Link> : <Text key={n} style={ink}>{tokens}</Text>;
      })}
    </Text>
  );
}

export function ResumePdfDocument({ draft, pages, remote = new Map() }: { draft: ResumePdfDraft; pages: PrintPage[]; remote?: ReadonlyMap<string, RemoteResumeFont> }) {
  return <Document title={draft.name || "Resume"} creator="resume.ai">
    {pages.map(({ box, background, shapes, text, photos }, i) =>
      <Page key={i} size={draft.design.paper === "Letter" ? "LETTER" : "A4"} wrap={false} style={{ width: box.width, height: box.height, backgroundColor: background || "#fff" }}>
        <View style={{ position: "relative", width: box.width, height: box.height }}>
        {shapes.map((shape, n) => <View key={n} style={{
          position: "absolute", left: shape.x, top: shape.y, width: shape.width, height: shape.height, backgroundColor: shape.color, borderRadius: shape.radius, opacity: shape.opacity,
        }} />)}
        {photos.map((photo, n) => <Image key={n} src={photo.uri} style={{
          position: "absolute", left: photo.x, top: photo.y, width: photo.width, height: photo.height,
          borderRadius: photo.radius, objectFit: "cover",
        }} />)}
        {linesFor(text).map((line, n) => <PdfInkLine key={n} line={line} remote={remote} />)}
        </View>
      </Page>)}
  </Document>;
}

// Position a homogeneous line at the measured browser baseline. Browser
// Range boxes round font ascent to screen metrics; vector fonts retain their
// exact ascent. A per-font offset avoids a systematic one-pixel baseline shift.
async function matchBrowserBaselines(pages: PrintPage[], remote: ReadonlyMap<string, RemoteResumeFont>) {
  const cache=new Map<string,Promise<ReturnType<typeof Font.getFont>["data"]>>();
  await Promise.all(pages.flatMap(page=>linesFor(page.text).map(async line=>{
    const first=line[0];
    if(line.some(item=>!item.baselineOffset || item.family!==first.family || item.fontSize!==first.fontSize ||
      item.weight!==first.weight || item.italic!==first.italic || !/^[\x20-\x7e]+$/u.test(item.text)))return;
    const ink=inkStyle(first,remote);
    const descriptor={fontFamily:ink.fontFamily[0],fontWeight:ink.fontWeight,fontStyle:ink.fontStyle};
    const key=JSON.stringify(descriptor);
    let pending=cache.get(key);
    if(!pending){pending=Font.load(descriptor).then(()=>Font.getFont(descriptor).data);cache.set(key,pending);}
    const font=await pending;
    if(!font || !font.hasGlyphForCodePoint(72) || line.some(item=>[...item.text].some(char=>!font.hasGlyphForCodePoint(char.codePointAt(0)!))))return;
    const vectorAscent=font.ascent*first.fontSize/font.unitsPerEm;
    const correction=first.baselineOffset!-vectorAscent;
    if(!Number.isFinite(correction)||Math.abs(correction)>1.5)return;
    for(const item of line)item.vectorTop=item.y+correction;
  })));
}
const registeredRemote = new Set<string>();

export async function resumePdfBlob(draft: ResumePdfDraft): Promise<Blob> {
  const names = usedRemoteFamilies(draft.design.font, draft.children, draft.design.typography?.date?.font, draft.design.typography?.emphasisFont);
  const unsupported = names.find((name) => !pdfSupportedFamily(name));
  if (unsupported) throw new Error(unsupported + " is a color font. Choose a different Google font to export a PDF.");
  const families = await Promise.all(names.map(prepareRemoteFont));
  for (const family of families) {
    if (registeredRemote.has(family.name)) continue;
    Font.register({ family: family.name, fonts: family.faces.map(({ src, style, weight }) =>
      ({ src, fontStyle: style, fontWeight: weight })) });
    registeredRemote.add(family.name);
  }
  const pages = await capturePrintPages(draft);
  try {
    const remote = new Map(families.map((font) => [font.name, font]));
    await matchBrowserBaselines(pages,remote);
    return await pdf(<ResumePdfDocument draft={draft} pages={pages} remote={remote} />).toBlob();
  } catch (error) {
    if (!names.length) throw error;
    throw new Error("Could not embed the selected Google font. Try again or choose a different family.", { cause: error });
  }
}
