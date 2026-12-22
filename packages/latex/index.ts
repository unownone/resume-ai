import { supportsTrailingDetail, trailingDetailRuns } from "../domain/trailing-detail.ts";
import { resolveDateTypography } from "../domain/date-typography.ts";
import { plainInlineText, richTextForNode, safeHref } from "../domain/rich-text.ts";
import { roleParts, supportsDateRow } from "../domain/role-parts.ts";
import { semanticTypographySchema } from "../domain/date-typography-schema.ts";
import { edgeMarginMm, nameSizePt, resolvePageMargins } from "../domain/page-design.ts";
import { isResumeFont } from "../fonts/catalog.ts";
import { layoutIds, layouts } from "../templates/index.ts";
import type { ResumeDesign, ResumeDraft, ResumeNode, ResumeNodeType, RichTextRun, ListStyle } from "../domain/types.ts";
import { z } from "zod";

import { portableFontCommand,portableRowFont,portableReferencedFamilies,type PortableFonts } from "./portable-fonts.ts";
import { portableJpeg, portablePortraitPath } from "./portable-portrait.ts";

// This portable profile carries only the global design. Imported document
// bodies, private content, and TeX instructions never enter the application.
const marker = "% resume-ai/design-v1 ";
// Fixed, executable semantic commands in the portable source (not a hidden data
// payload). The importer may recognize this exact vocabulary without evaluating TeX.
const portableCommands=String.raw`\newcommand{\ResumeAIHeader}[1]{#1}
\newcommand{\ResumeAISection}[1]{#1}
\newcommand{\ResumeAIExperienceSection}[1]{#1}
\newcommand{\ResumeAIEmployer}[2]{#1\hfill {#2}}
\newcommand{\ResumeAIRole}[2]{#1\hfill {#2}}
\newcommand{\ResumeAIBullet}[1]{\textbullet{} #1}`;
const profile = z.strictObject({
  layout: z.enum(layoutIds).optional(),
  font: z.string().max(101).refine(isResumeFont),
  size: z.number().min(8).max(20),
  gap: z.number().min(0).max(40),
  margin: z.number().min(6).max(35),
  marginTop: z.number().min(edgeMarginMm.min).max(edgeMarginMm.max).optional(),
  marginRight: z.number().min(edgeMarginMm.min).max(edgeMarginMm.max).optional(),
  marginBottom: z.number().min(edgeMarginMm.min).max(edgeMarginMm.max).optional(),
  marginLeft: z.number().min(edgeMarginMm.min).max(edgeMarginMm.max).optional(),
  nameSize: z.number().min(nameSizePt.min).max(nameSizePt.max).optional(),
  typography: semanticTypographySchema.optional(),
  color: z.string().regex(/^#[0-9a-f]{6}$/i),
  align: z.enum(["left", "center"]),
  paper: z.enum(["A4", "Letter"]),
});

export function importTemplate(source: unknown): ResumeDesign {
  if (typeof source !== "string")
    throw new Error("Expected a LaTeX source string");
  const header = source
    .slice(0, 1025)
    .split(/\r?\n/, 1)[0]
    .replace(/^\uFEFF/, "");
  if (header.length > 1024 || !header.startsWith(marker)) {
    throw new Error("Expected a resume-ai/design-v1 header on the first line");
  }
  try {
    return profile.parse(JSON.parse(header.slice(marker.length)));
  } catch {
    throw new Error("Invalid resume-ai template settings");
  }
}

const escaped: Readonly<Record<string, string>> = {
  "\\": "\\textbackslash{}",
  "^": "\\textasciicircum{}",
  "~": "\\textasciitilde{}",
};
function escapeText(text: string) {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/[\x00-\x09\x0b-\x1f\x7f]/g, " ")
    .replace(/[\\{}%$#&_~^]/g, (c) => escaped[c] ?? "\\" + c)
    .replaceAll("\n", "\\par\n");
}

function renderRuns(runs: readonly RichTextRun[]): string {
  return runs.map((run) => run.text.replace(/\r\n?/g, "\n").split("\n").map((chunk) => {
    if (!chunk) return "";
    let text = escapeText(chunk);
    if (run.bold) text = "\\textbf{" + text + "}";
    if (run.italic) text = "\\textit{" + text + "}";
    if (run.underline) text = "\\uline{" + text + "}";
    if (run.strike) text = "\\sout{" + text + "}";
    const target = safeHref(run.href)?.replace(/[{}^~$]/g, (ch) =>
      "%" + ch.charCodeAt(0).toString(16).toUpperCase())
      .replace(/[%#&_]/g, (ch) => "\\" + ch);
    return target ? "\\href{" + target + "}{" + text + "}" : text;
  }).join("\\par\n")).join("");
}

type Metric = readonly [scale: number, spacing: number, leading: number, bold?: boolean];
const metrics = new Map<ResumeNodeType, Metric>([
  ["header", [2.45, 0, 1.12, true]],
  ["section", [1.29, 1.45, 1.18, true]],
  ["subtitle", [1.22, 0.48, 1.36, true]],
  ["contact", [0.95, 0.45, 1.36]],
  ["role", [1.08, 0.92, 1.36, true]],
  ["bullet", [1, 0.5, 1.36]],
  ["paragraph", [1, 0.48, 1.36]],
]);
const length = (n: number) => Number(n.toFixed(3)) + "bp";

export function latex(draft: Pick<ResumeDraft, "children" | "design">): string {
  return renderLatex(draft);
}

function renderLatex(draft: Pick<ResumeDraft, "children" | "design">, portable = false, hasPortrait = false, bundledFonts?:PortableFonts): string {
  const design = profile.parse(draft.design);
  const fonts = new Set([design.font]);
  const fontCommand = (command:"fontspec"|"setmainfont", font:string) => portable ? portableFontCommand(command,font,bundledFonts) : "\\"+command+"{"+font+"}";
  const rows: string[] = [];
  function visit(node: ResumeNode, inherited: ResumeDesign, root = false, inheritedFont?:string, inheritedList?:ListStyle) {
    if (node.hidden) return;
    const style = profile.parse({ ...inherited, ...node.style });
    const typographyFont = node.typography?.font ?? inheritedFont;
    const list = node.type==="list"?{...inheritedList,...node.listStyle}:inheritedList;
    const bulletStyle={...list,...node.listStyle};
    // The default editor marker occupies 1.15em. Keep the first word and
    // continuation text on the same physical anchor in portable TeX. Do not
    // replace unsupported authored marker settings with a guessed width.
    const hanging=portable&&node.type==="bullet"&&
      (bulletStyle.marker===undefined||bulletStyle.marker==="bullet")&&
      bulletStyle.indent===undefined&&bulletStyle.markerInset===undefined;
    const [scale, spacing, leading, bold] =
      metrics.get(node.type) ?? [1, 0.48, 1.36, false];
    const size = node.typography?.size ?? (node.type === "header" ? style.nameSize : undefined) ?? style.size * scale;
    const accent = node.type === "section" || node.type === "subtitle";
    const color =
      node.style?.color ??
      (accent ? style.color : node.type === "contact" ? "#455b57" : "#172c29");
    const bounded = (value: unknown, min: number, max: number) =>
      typeof value === "number" && Number.isFinite(value) && value >= min && value <= max ? value : undefined;
    if (node.text.trim()) {
      if (root && node.type === "section" && node.pageBreakBefore && rows.length) rows.push(String.raw`\newpage`);
      fonts.add(style.font);
      const alignment =
        style.align === "center" ? "\\centering" : "\\raggedright";
      const trailing = supportsTrailingDetail(node.type) ? renderRuns(trailingDetailRuns(node.trailingDetail)) : "";
      const parts = !trailing && supportsDateRow(node.type) ? (() => {
        const runs = richTextForNode(node);
        const split = roleParts(plainInlineText(runs), runs, node.dates);
        return node.type === "role" || split.dates.length ? split : null;
      })() : null;
      const title = renderRuns(parts ? parts.title : richTextForNode(node));
      const date = parts && renderRuns(parts.dates);
      const dateType = resolveDateTypography(design.typography?.date, size);
      const dateFont = date && dateType.font;
      if (dateFont) fonts.add(dateFont);
      const roleFont = portable ? (portableRowFont(style.font,typographyFont) ?? style.font) :
        parts && isResumeFont(node.typography?.font) ? node.typography.font : style.font;
      fonts.add(roleFont);
      const styledDate = date
        ? String.raw`${dateFont ? fontCommand("fontspec",dateFont) : ""}\fontseries{m}\fontshape{${dateType.italic ? "it" : "n"}}\fontsize{${length(dateType.size)}}{${length(dateType.size * 1.4)}}\selectfont ${date}`
        : "";
      const text = title + (styledDate ? "\\hfill {" + styledDate + "}" : trailing ? String.raw`\hfill {${trailing}}` : "");
      const semanticText=portable ? (
        node.type==="header" ? "\\ResumeAIHeader{"+text+"}" :
        node.type==="section" ? "\\ResumeAI"+(node.kind==="experience"?"ExperienceSection":"Section")+"{"+text+"}" :
        node.type==="role" ? "\\ResumeAIRole{"+title+"}{"+styledDate+"}" :
        node.type==="experience" ? "\\ResumeAIEmployer{"+title+"}{"+styledDate+"}" :
        node.type==="bullet" ? "\\ResumeAIBullet{"+(hanging?String.raw`\hspace{\dimexpr1.15em-\fontcharwd\font"2022-\fontdimen2\font\relax}`:"")+text+"}" : text
      ) : (node.type==="bullet"?"\\textbullet{} ":"")+text;
      const before = bounded(node.typography?.spaceBefore, 0, 80) ?? style.gap * spacing;
      const tracking = bounded(node.typography?.letterSpacing, -2, 6);
      const trackingCommand = tracking === undefined ? "" :
        String.raw`\addfontfeatures{LetterSpace=${Number((100 * tracking / size).toFixed(4))}}`;
      rows.push(String.raw`\vspace{${length(before)}}
{${fontCommand("fontspec",roleFont)}\fontsize{${length(size)}}{${length(size * leading)}}\selectfont
${alignment}${trackingCommand}${bold ? "\\bfseries" : ""}\color[HTML]{${color.slice(1)}}${hanging?String.raw`\setlength{\hangindent}{1.15em}`:""}
${semanticText}\par}`);
    }
    for (const child of node.children ?? []) visit(child, style, false, typographyFont,list);
  }
  for (const node of draft.children) visit(node, design, true);
  const [top, right, bottom, left] = resolvePageMargins(design);
  const marginOptions = top === right && top === bottom && top === left
    ? "margin=" + top + "mm"
    : "top=" + top + "mm,right=" + right + "mm,bottom=" + bottom + "mm,left=" + left + "mm";
  return String.raw`${marker}${JSON.stringify(design)}
% Compile with LuaLaTeX. ${portable ? (bundledFonts?.families.length ? "Bundled pinned fonts and Latin Modern fallback." : "This archive uses the standard Latin Modern fallback.") : `Install these Google Fonts locally first: ${[...fonts].join(", ")}.`}
% The import profile reads only the first line. TeX pagination can differ from the web preview.
\documentclass{article}
\usepackage[${design.paper === "A4" ? "a4paper" : "letterpaper"},${marginOptions}]{geometry}
\usepackage{fontspec,xcolor}
${hasPortrait ? String.raw`\usepackage{graphicx}` + "\n" : ""}\usepackage[normalem]{ulem}
\usepackage[hidelinks]{hyperref}
${portable ? portableCommands+"\n" : ""}${fontCommand("setmainfont",design.font)}
\pagestyle{empty}
\setlength{\parindent}{0pt}
\setlength{\parskip}{0pt}
\begin{document}
${hasPortrait ? String.raw`\noindent\hfill\includegraphics[width=22mm,height=26mm,keepaspectratio]{${portablePortraitPath}}\par` + "\n" : ""}${rows.join("\n")}
\end{document}
`;
}

/** Deterministic ZIP32 using stored entries; all paths are fixed ASCII literals. */
function storedZip(entries: ReadonlyArray<readonly [string, string | Uint8Array]>): Uint8Array<ArrayBuffer> {
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const directory: Uint8Array[] = [];
  const table = Array.from({ length: 256 }, (_, n) => {
    for (let bit = 0; bit < 8; bit++) n = (n >>> 1) ^ ((n & 1) ? 0xedb88320 : 0);
    return n;
  });
  let offset = 0;
  let directorySize = 0;
  for (const [path, content] of entries) {
    const name = encoder.encode(path);
    const body = typeof content === "string" ? encoder.encode(content) : content;
    let crc = 0xffffffff;
    for (const byte of body) crc = (crc >>> 8) ^ table[(crc ^ byte) & 255];
    crc ^= 0xffffffff;
    const local = new Uint8Array(30 + name.length);
    const header = new DataView(local.buffer);
    header.setUint32(0, 0x04034b50, true);
    header.setUint16(4, 20, true);
    header.setUint16(12, 33, true); // 1980-01-01
    header.setUint32(14, crc, true);
    header.setUint32(18, body.length, true);
    header.setUint32(22, body.length, true);
    header.setUint16(26, name.length, true);
    local.set(name, 30);
    chunks.push(local, body);
    const central = new Uint8Array(46 + name.length);
    const record = new DataView(central.buffer);
    record.setUint32(0, 0x02014b50, true);
    record.setUint16(4, 20, true);
    record.setUint16(6, 20, true);
    record.setUint16(14, 33, true);
    record.setUint32(16, crc, true);
    record.setUint32(20, body.length, true);
    record.setUint32(24, body.length, true);
    record.setUint16(28, name.length, true);
    record.setUint32(42, offset, true);
    central.set(name, 46);
    directory.push(central);
    offset += local.length + body.length;
    directorySize += central.length;
  }
  const end = new Uint8Array(22);
  const trailer = new DataView(end.buffer);
  trailer.setUint32(0, 0x06054b50, true);
  trailer.setUint16(8, entries.length, true);
  trailer.setUint16(10, entries.length, true);
  trailer.setUint32(12, directorySize, true);
  trailer.setUint32(16, offset, true);
  const archive = new Uint8Array(offset + directorySize + end.length);
  let cursor = 0;
  for (const bytes of [...chunks, ...directory, end]) {
    archive.set(bytes, cursor);
    cursor += bytes.length;
  }
  return archive;
}

export function latexZip(draft: Pick<ResumeDraft, "children" | "design" | "photo">, bundledFonts?:PortableFonts): Uint8Array<ArrayBuffer> {
  const design = profile.parse(draft.design);
  const portrait = draft.photo && design.layout && layouts[design.layout].photo ? portableJpeg(draft.photo) : undefined;
  const requested = portableReferencedFamilies(draft);
  const families = bundledFonts?.families.filter(f=>requested.includes(f.family)) ?? [];
  const referencePaths=new Set(families.flatMap(f=>[
    ...[f.regular,f.bold,f.italic,f.boldItalic].filter(Boolean).map(path=>"fonts/"+path),
    "fonts/"+(f.family==="Noto Sans"?"notosans":"spacegrotesk")+"-OFL.txt",
  ]));
  const files=(bundledFonts?.files??[]).filter(([path])=>referencePaths.has(path));
  if(new Set(files.map(([path])=>path)).size!==referencePaths.size || files.length!==referencePaths.size)throw Error("Incomplete or duplicate portable font assets");
  const included={families,files};
  const manifest = {
    version: 1,
    requested,
    resolved: families.length ? [...families.map(f=>f.family), "Latin Modern Roman (fallback)"] : "Latin Modern Roman",
    mappings: requested.map(family=>{
      const selected=families.find(f=>f.family===family);
      return {family,resolved:selected?family:"Latin Modern Roman",
        ...(selected&&!selected.italic?{italic:"Synthetic slant (the pinned family has no italic face)"}:{})};
    }),
    bundledAssets: files.map(([path])=>path),
    substitution: families.length ? "Only pinned SIL OFL families are bundled. Other faces use Latin Modern." : "No custom font assets are redistributed. LuaLaTeX uses Latin Modern from the local TeX distribution.",
  };
  return storedZip([
    ["main.tex", renderLatex(draft, true, Boolean(portrait),included)],
    ...files,
    ...(portrait ? [[portablePortraitPath, portrait] as const] : []),
    ["fonts.json", JSON.stringify(manifest, null, 2) + "\n"],
    ["README.txt", [
      "Resume AI — editable LaTeX project",
      "Extract to an empty directory. Run offline: lualatex --no-shell-escape main.tex",
      "Install LuaLaTeX, Latin Modern, fontspec, geometry, xcolor, ulem, and hyperref with your TeX distribution before going offline.",
      "Build only source you trust. The Resume AI import profile does not execute TeX.",
      families.length ? "See fonts.json and fonts/ for bundled pinned fonts, licenses and fallback families." : "See fonts.json for font substitutions. This ZIP does not bundle font files.",
      ...(portrait ? ["The selected portrait is included as assets/portrait.jpg (graphicx; JPEG metadata was removed). Its placement may differ from the web layout."] : []),
      "Editor pagination, unsupported glyphs and rich typography can differ from this editable project.",
      "Custom list markers, per-block weight, text decoration, emphasis fonts, tabs, multiple columns and non-portrait assets are not fully reproduced.",
      "Families without a licensed italic face use a synthetic slant; see the font mappings in fonts.json.",
      "",
    ].join("\n")],
  ]);
}
