import React from "react";
import type { ResumeDesign, ResumeDraft, RichTextRun } from "../packages/domain/types.ts";
import { Document, Font, Image, Link, Page, Text, View, pdf } from "@react-pdf/renderer";
import { sliceInlineRuns } from "../packages/domain/rich-text.ts";
import { compose } from "./Preview.tsx";
import fontInstrument400normal from "@fontsource/instrument-sans/files/instrument-sans-latin-400-normal.woff?url";
import fontInstrument600normal from "@fontsource/instrument-sans/files/instrument-sans-latin-600-normal.woff?url";
import fontInstrument700normal from "@fontsource/instrument-sans/files/instrument-sans-latin-700-normal.woff?url";
import fontInstrument400italic from "@fontsource/instrument-sans/files/instrument-sans-latin-400-italic.woff?url";
import fontInstrument700italic from "@fontsource/instrument-sans/files/instrument-sans-latin-700-italic.woff?url";
import fontInter400normal from "@fontsource/inter/files/inter-latin-400-normal.woff?url";
import fontInter600normal from "@fontsource/inter/files/inter-latin-600-normal.woff?url";
import fontInter700normal from "@fontsource/inter/files/inter-latin-700-normal.woff?url";
import fontInter400italic from "@fontsource/inter/files/inter-latin-400-italic.woff?url";
import fontInter700italic from "@fontsource/inter/files/inter-latin-700-italic.woff?url";
import fontSerif400normal from "@fontsource/source-serif-4/files/source-serif-4-latin-400-normal.woff?url";
import fontSerif600normal from "@fontsource/source-serif-4/files/source-serif-4-latin-600-normal.woff?url";
import fontSerif700normal from "@fontsource/source-serif-4/files/source-serif-4-latin-700-normal.woff?url";
import fontSerif400italic from "@fontsource/source-serif-4/files/source-serif-4-latin-400-italic.woff?url";
import fontSerif700italic from "@fontsource/source-serif-4/files/source-serif-4-latin-700-italic.woff?url";

import fontInterExt400normal from "@fontsource/inter/files/inter-latin-ext-400-normal.woff?url";
import fontInterExt600normal from "@fontsource/inter/files/inter-latin-ext-600-normal.woff?url";
import fontInterExt700normal from "@fontsource/inter/files/inter-latin-ext-700-normal.woff?url";
import fontInterExt400italic from "@fontsource/inter/files/inter-latin-ext-400-italic.woff?url";
import fontInterExt700italic from "@fontsource/inter/files/inter-latin-ext-700-italic.woff?url";

const pt = 72 / 96;

type PdfModel = ReturnType<typeof compose>;
type LayoutRow = PdfModel["groups"][number][number];
export type ResumePdfDraft = Pick<ResumeDraft, "children" | "design" | "photo"> & { name?: string };
type Decoration = "underline" | "line-through" | "underline line-through" | undefined;
type Alignment = "left" | "center" | "right" | "justify";

function pdfDecoration(value: string | undefined): Decoration {
  return value === "underline" || value === "line-through" || value === "underline line-through" ? value : undefined;
}

// Embed static font files from the same families used in the preview.
Font.register({ family: "Instrument Sans", fonts: [{src: fontInstrument400normal, fontWeight: 400, fontStyle: "normal"}, {src: fontInstrument600normal, fontWeight: 600, fontStyle: "normal"}, {src: fontInstrument700normal, fontWeight: 700, fontStyle: "normal"}, {src: fontInstrument400italic, fontWeight: 400, fontStyle: "italic"}, {src: fontInstrument700italic, fontWeight: 700, fontStyle: "italic"}] });
Font.register({ family: "Inter", fonts: [{src: fontInter400normal, fontWeight: 400, fontStyle: "normal"}, {src: fontInter600normal, fontWeight: 600, fontStyle: "normal"}, {src: fontInter700normal, fontWeight: 700, fontStyle: "normal"}, {src: fontInter400italic, fontWeight: 400, fontStyle: "italic"}, {src: fontInter700italic, fontWeight: 700, fontStyle: "italic"}] });
Font.register({ family: "Source Serif 4", fonts: [{src: fontSerif400normal, fontWeight: 400, fontStyle: "normal"}, {src: fontSerif600normal, fontWeight: 600, fontStyle: "normal"}, {src: fontSerif700normal, fontWeight: 700, fontStyle: "normal"}, {src: fontSerif400italic, fontWeight: 400, fontStyle: "italic"}, {src: fontSerif700italic, fontWeight: 700, fontStyle: "italic"}] });
Font.register({ family: "Inter Latin Extended", fonts: [{src: fontInterExt400normal, fontWeight: 400, fontStyle: "normal"}, {src: fontInterExt600normal, fontWeight: 600, fontStyle: "normal"}, {src: fontInterExt700normal, fontWeight: 700, fontStyle: "normal"}, {src: fontInterExt400italic, fontWeight: 400, fontStyle: "italic"}, {src: fontInterExt700italic, fontWeight: 700, fontStyle: "italic"}] });
const families = ["Instrument Sans", "Inter", "Source Serif 4"];
const palette = { text: "#172c29", dates: "#455b57", white: "#ffffff" };
const resolvedInk = (row: LayoutRow, inverse: boolean) =>
  inverse && !row.localColor ? palette.white : row.style.color ?? palette.text;

function colorMix(color: string, base: string, weight: number) {
  const channel = (hex: string, i: number) => Number.parseInt(hex.slice(i, i + 2), 16);
  return "#" + [1, 3, 5].map((i) =>
    Math.round(weight * channel(color, i) + (1 - weight) * channel(base, i))
      .toString(16).padStart(2, "0")
  ).join("");
}

function textStyle(row: LayoutRow, inverse: boolean) {
  const css = row.style;
  const family = families.find((name) => css.fontFamily?.includes(name));
  const fontSize = Number(css.fontSize) * pt;
  const fontWeight = Number(css.fontWeight);
  const textAlign: Alignment = css.textAlign === "center" || css.textAlign === "right" || css.textAlign === "justify" ? css.textAlign : "left";
  return {
    color: resolvedInk(row, inverse),
    fontFamily: family || "Instrument Sans",
    fontSize,
    fontWeight: fontWeight >= 650 ? 700 : fontWeight >= 520 && css.fontStyle !== "italic" ? 600 : 400,
    fontStyle: css.fontStyle === "italic" ? "italic" as const : "normal" as const,
    lineHeight: typeof css.lineHeight === "number" ? css.lineHeight : (row.type === "header" ? 1.12 : row.type === "section" ? 1.18 : 1.36),
    textAlign,
    textDecoration: pdfDecoration(css.textDecorationLine),
  };
}

function inlineText(runs: RichTextRun[], caps = false) {
  return runs.map(({ text, href, bold, italic, underline, strike }, i) => {
    const style = {
      ...(bold && { fontWeight: 700 }),
      ...(italic && { fontStyle: "italic" as const }),
      ...((underline || strike || href) && {
        textDecoration: pdfDecoration([underline || href ? "underline" : "", strike ? "line-through" : ""].filter(Boolean).join(" ")),
      }),
    };
    const value = caps ? text.toUpperCase() : text;
    // The fontsource Latin slices omit INR. Use a verified static subset
    // for that glyph without changing the rest of the selected font.
    return value.split(/(₹+)/u).filter(Boolean).map((piece, j) => {
      const inlineStyle = /^₹+$/u.test(piece)
        ? {...style, fontFamily: "Inter Latin Extended"} : style;
      const key = i + ":" + j;
      return href
        ? <Link src={href} style={inlineStyle} key={key}>{piece}</Link>
        : <Text style={inlineStyle} key={key}>{piece}</Text>;
    });
  });
}

function ResumeRow({ row, model, inverse, inColumn }: { row: LayoutRow; model: PdfModel; inverse: boolean; inColumn: boolean }) {
  const attributes = model.attributes;
  const heading = attributes["data-heading"];
  const family = attributes["data-layout"];
  const tone = model.style["--tone"];
  const style = textStyle(row, inverse);
  const accent = {
    ...(row.type === "section" && ["rule", "classic", "line"].includes(heading ?? "") && {
      borderBottomColor: style.color,
      borderBottomWidth: heading === "rule" ? 1.5 : 0.75,
      paddingBottom: style.fontSize * .16,
    }),
    ...(row.type === "section" && heading === "bar" && {
      borderLeftColor: style.color,
      borderLeftWidth: style.fontSize * .27,
      paddingLeft: style.fontSize * .55,
    }),
    ...(row.type === "section" && heading === "band" && {
      backgroundColor: inverse ? undefined : colorMix(tone, "#ffffff", .09),
      paddingVertical: style.fontSize * .22,
      paddingHorizontal: style.fontSize * .44,
    }),
    ...(row.type === "contact" && !family && {
      borderBottomColor: "#445450", borderBottomWidth: .75, paddingBottom: style.fontSize * .95,
    }),
  };
  const upper = (row.type === "section" && !!family && !["classic", "line"].includes(heading ?? "")) ||
    (row.type === "header" && ["bold", "double", "traditional"].includes(family ?? ""));
  if (row.type === "section" && !row.localAlign && ["ivy", "classic"].includes(family ?? "")) style.textAlign = "center";
  // A pipe separator is used by the existing preview for both legacy dates and typed dates.
  const separator = row.type === "role" ? row.text.lastIndexOf("|") : -1;
  const leading = row.text.slice(0, separator);
  const trailing = row.text.slice(separator + 1);
  const content = separator < 0 ? row.runs : sliceInlineRuns(
    row.runs, leading.length - leading.trimStart().length, leading.trimEnd().length,
  );
  const dates = separator < 0 ? [] : sliceInlineRuns(
    row.runs, separator + 1 + trailing.length - trailing.trimStart().length, row.text.trimEnd().length,
  );
  const mark = row.type === "bullet" && row.marker;
  const indent = Number.parseFloat(row.style["--marker-indent"] ?? "1.15") * style.fontSize;
  const markStyle = {
    ...style, textAlign: "left" as const,
    color: row.style["--marker-color"] ?? (inverse ? palette.white : tone),
    position: "absolute" as const, left: 0, top: 0, width: Math.max(indent, style.fontSize),
  };
  return (
    <View minPresenceAhead={row.keep ? 18 : 0} style={{marginTop: row.before * pt, ...accent}}>
      {mark && <Text style={markStyle}>{mark}</Text>}
      {dates.length ? (
        <View style={inColumn ? {} : { flexDirection: "row", columnGap: style.fontSize }}>
          <Text style={{...style, ...(!inColumn && {flexGrow: 1, flexShrink: 1})}}>{inlineText(content, upper)}</Text>
          <Text style={{...style, fontSize: style.fontSize * .89, fontWeight: 400,
            color: inverse ? palette.white : palette.dates, ...(!inColumn && { maxWidth: "40%", flexShrink: 0 }),
          }}>{inlineText(dates)}</Text>
        </View>
      ) : (
        <Text style={{...style, ...(mark && {paddingLeft: indent})}}>
          {row.type === "section" && heading === "dot" ? "•  " : ""}{inlineText(content, upper)}
        </Text>
      )}
    </View>
  );
}

export function ResumePdfDocument({ draft }: { draft: ResumePdfDraft }) {
  const design: ResumeDesign = {
    font: "Instrument Sans", gap: 14, size: 11, color: "#006b58",
    align: "left", margin: 16, paper: "A4", ...draft.design,
  };
  const model = compose(draft.children, design, draft.photo);
  const { attributes, groups } = model;
  const side = attributes["data-side"];
  const darkPanel = attributes["data-panel"];
  const banner = attributes["data-banner"];
  const accent = model.style["--tone"];
  const deep = colorMix(accent, "#111827", .72);
  const sizing = (model.style["--tracks"].match(/[\d.]+(?=fr)/g) ?? []).map(Number);
  const sideRatio = (side === "left" ? sizing[0] : sizing[1]) ?? .34;
  const rows = (index: 0 | 1 | 2, inverse = false) => groups[index].map((row) =>
    <ResumeRow key={row.id} row={row} model={model} inverse={inverse} inColumn={Boolean(side)} />,
  );
  const header = groups[0].find((row) => row.type === "header");
  const monogram = header?.text.trim().split(/\s+/u).slice(0, 2).map((part) => Array.from(part)[0]).join("").toUpperCase();
  const portrait = model.portrait && header;
  const photo = typeof model.photo === "string" && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/u.test(model.photo) ? model.photo : null;
  const body = (
    <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0 }}>
      {rows(1)}
    </View>
  );
  const sidebar = side && (
    <View style={{
      width: (sideRatio * 100) + "%",
      marginLeft: side === "right" ? 28 : 0, marginRight: side === "left" ? 28 : 0,
      ...(darkPanel && {backgroundColor: deep, padding: 12}),
    }}>
      {rows(2, Boolean(darkPanel))}
    </View>
  );
  return (
    <Document title={draft.name || "Resume"} creator="resume.ai">
      <Page size={design.paper === "Letter" ? "LETTER" : "A4"} wrap style={{
        padding: model.style.padding * pt,
        backgroundColor: attributes["data-motif"] === "paper" ? "#fdfaf5" : palette.white,
        color: palette.text,
      }}>
        {!!groups[0].length && (
          <View minPresenceAhead={32} style={{
            marginBottom: 22.5, position: "relative",
            ...(banner && {backgroundColor: deep, padding: 12}),
            ...(portrait && {minHeight: 66, paddingRight: 84}),
          }}>
            {rows(0, Boolean(banner))}
            {portrait && (photo ? (
              <Image src={photo} style={{position: "absolute", top: 0, right: 0, width: 66, height: 66, borderRadius: 33, objectFit: "cover"}} />
            ) : (
              <Text style={{position: "absolute", top: 0, right: 0, width: 66, textAlign: "center", paddingVertical: 18,
                color: deep, fontFamily: "Inter", fontSize: 22, fontWeight: 700,
                borderRadius: 33, backgroundColor: colorMix(accent, "#ffffff", .09)}}>{monogram}</Text>
            ))}
          </View>
        )}
        {side ? (
          <View style={{flexDirection: "row", alignItems: "stretch"}}>
            {side === "left" ? <>{sidebar}{body}</> : <>{body}{sidebar}</>}
          </View>
        ) : rows(1)}
      </Page>
    </Document>
  );
}

export function resumePdfBlob(draft: ResumePdfDraft): Promise<Blob> {
  return pdf(<ResumePdfDocument draft={draft} />).toBlob();
}

