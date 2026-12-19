import React from "react";
import type { ResumeDraft } from "../packages/domain/types.ts";
import { Document, Font, Image, Link, Page, Text, View, pdf } from "@react-pdf/renderer";
import { safeHref } from "../packages/domain/rich-text.ts";
import { capturePrintPages } from "./Preview.tsx";
import type { PrintPage, TextInk } from "./print-geometry.ts";
import { pdfTextValue } from "./pdf-text.ts";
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
type Decoration = "underline" | "line-through" | "underline line-through" | undefined;

function inkStyle(item: TextInk) {
  const family = resumeFonts.find(({ name }) => item.family.startsWith('"' + name + ' Resume"')) ?? resumeFonts[0];
  const decoration: Decoration = item.underline
    ? item.strike ? "underline line-through" : "underline"
    : item.strike ? "line-through" : undefined;
  return {
    fontFamily: family.name, fontWeight: resolvedWeight(item.weight, family.weights), fontSize: item.fontSize,
    fontStyle: item.italic ? "italic" as const : "normal" as const,
    color: item.color, textDecoration: decoration, letterSpacing: item.spacing,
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

function PdfInkLine({ line }: { line: TextInk[] }) {
  const first = line[0];
  let right = 0;
  for (const item of line) right = Math.max(right,item.x+item.width);
  const exact = right-first.x;
  const width = Math.max(first.fontSize,exact+Math.max(3,exact*.04));
  const x = first.align === "right" ? right-width : first.x;
  return (
    <Text wrap={false} hyphenationCallback={(word) => [word]} style={{
      ...inkStyle(first), textDecoration: undefined, position:"absolute",
      top:Math.min(...line.map((r)=>r.y)), left:x, width, lineHeight:1, textAlign:first.align,
    }}>
      {line.map((item,n) => {
        const ink=inkStyle(item);
        const href=safeHref(item.href);
        const tokens=pdfTextValue(item.text).split(/(₹+)/u).filter(Boolean).map((value,i) =>
          /^₹+$/u.test(value) ? <Text key={i} style={{fontFamily:"Inter Latin Extended"}}>{value}</Text> : value,
        );
        return href ? <Link src={href} key={n} style={ink}>{tokens}</Link> : <Text key={n} style={ink}>{tokens}</Text>;
      })}
    </Text>
  );
}

export function ResumePdfDocument({ draft, pages }: { draft: ResumePdfDraft; pages: PrintPage[] }) {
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
        {linesFor(text).map((line, n) => <PdfInkLine key={n} line={line} />)}
        </View>
      </Page>)}
  </Document>;
}

export async function resumePdfBlob(draft: ResumePdfDraft): Promise<Blob> {
  const pages = await capturePrintPages(draft);
  return pdf(<ResumePdfDocument draft={draft} pages={pages} />).toBlob();
}
