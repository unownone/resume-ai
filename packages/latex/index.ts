import { supportsTrailingDetail, trailingDetailRuns } from "../domain/trailing-detail.ts";
import { resolveDateTypography } from "../domain/date-typography.ts";
import { plainInlineText, richTextForNode, safeHref } from "../domain/rich-text.ts";
import { roleParts, supportsDateRow } from "../domain/role-parts.ts";
import { semanticTypographySchema } from "../domain/date-typography-schema.ts";
import { edgeMarginMm, nameSizePt, resolvePageMargins } from "../domain/page-design.ts";
import { isResumeFont } from "../fonts/catalog.ts";
import { layoutIds, layouts } from "../templates/index.ts";
import type { ResumeDesign, ResumeDraft, ResumeNode, ResumeNodeType, RichTextRun } from "../domain/types.ts";
import { z } from "zod";

import { compoundDialect, portableHeaderCommand, portableRoleCommand, portableRoleDialect, portableSectionCommands, portableSectionDialect } from "./portable-section-source.ts";
import { portableJpeg, portablePortraitPath } from "./portable-portrait.ts";

// This portable profile carries only the global design. Imported document
// bodies, private content, and TeX instructions never enter the application.
const marker = "% resume-ai/design-v1 ";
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

function renderLatex(draft: Pick<ResumeDraft, "children" | "design">, portable = false, hasPortrait = false): string {
  const design = profile.parse(draft.design);
  const fonts = new Set([design.font]);
  const selectedFont = (font: string) => portable ? "Latin Modern Roman" : font;
  const visible = (nodes: readonly ResumeNode[] = []) => nodes.filter(node=>!node.hidden);
  const dialectRow = (node: ResumeNode) => !node.pageBreakBefore && !node.trailingDetail &&
    node.text.trim().length>0 && !richTextForNode(node).some(run=>/[\r\n]/u.test(run.text));
  const listEligible = (list: ResumeNode) => list.type==="list" && !list.text && !list.pageBreakBefore &&
    !list.dates && !list.trailingDetail && visible(list.children).length>0 &&
    visible(list.children).every(bullet=>bullet.type==="bullet" && !bullet.dates && dialectRow(bullet) && !bullet.children?.length);
  const sections=visible(draft.children);
  const matches = (subtree: (node:ResumeNode)=>boolean) => portable && !hasPortrait && sections.length>0 &&
    sections.every(section=>section.type==="section" && !section.dates && dialectRow(section) &&
      visible(section.children).length===1 && visible(section.children).every(subtree));
  const roleDialect = matches(role=>role.type==="role" && dialectRow(role) && !!role.dates?.trim() &&
    role.dates.length<=150 && !/[\r\n]/u.test(role.dates) && !role.text.includes(role.dates) &&
    visible(role.children).length===1 && visible(role.children).every(listEligible));
  const visibleRoots=visible(draft.children);
  const datedRole = (node:ResumeNode) => node.type==="role" && dialectRow(node) && !!node.dates?.trim() &&
    node.dates.length<=150 && !/[\r\n]/u.test(node.dates) && !node.text.includes(node.dates) &&
    visible(node.children).length>0 && (visible(node.children).every(bulletEligible) ||
      (visible(node.children).length===1 && visible(node.children).every(listEligible)));
  function bulletEligible(node:ResumeNode) {
    return node.type==="bullet" && !node.dates && dialectRow(node) && !node.children?.length;
  }
  const compound=portable && (hasPortrait || !(roleDialect||matches(listEligible))) && visibleRoots.some(n=>n.type==="section") &&
    visibleRoots.every((n,i)=> n.type==="header" ? i===0 && dialectRow(n) && !n.dates && !n.children?.length :
      n.type==="section" && !n.dates && !n.kind && dialectRow(n) && visible(n.children).length>0 &&
      (visible(n.children).every(datedRole) || visible(n.children).every(bulletEligible) ||
        (visible(n.children).length===1 && visible(n.children).every(listEligible))));
  const dialect = compound || roleDialect || matches(listEligible);
  const rows: string[] = [];
  function visit(node: ResumeNode, inherited: ResumeDesign, root = false) {
    if (node.hidden) return;
    const style = profile.parse({ ...inherited, ...node.style });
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
      const roleFont = parts && isResumeFont(node.typography?.font) ? node.typography.font : style.font;
      fonts.add(roleFont);
      const styledDate = date ? String.raw`${dateFont ? String.raw`\fontspec{${selectedFont(dateFont)}}` : ""}\fontseries{m}\fontshape{${dateType.italic ? "it" : "n"}}\fontsize{${length(dateType.size)}}{${length(dateType.size * 1.4)}}\selectfont ${date}` : "";
      const text = title + (styledDate ? "\\hfill {" + styledDate + "}" : trailing ? String.raw`\hfill {${trailing}}` : "");
      const before = bounded(node.typography?.spaceBefore, 0, 80) ?? style.gap * spacing;
      const tracking = bounded(node.typography?.letterSpacing, -2, 6);
      const trackingCommand = tracking === undefined ? "" :
        String.raw`\addfontfeatures{LetterSpace=${Number((100 * tracking / size).toFixed(4))}}`;
      const outputText = (compound || roleDialect) && node.type==="role" ? "\\ResumeAIRole{"+title+"}{"+styledDate+"}" : compound && node.type==="header" ? "\\ResumeAIHeader{"+text+"}" : dialect && (node.type==="section" || node.type==="bullet")
        ? "\\"+(node.type==="section"?"ResumeAISection":"ResumeAIBullet")+"{"+text+"}"
        : (node.type==="bullet"?"\\textbullet{} ":"")+text;
      rows.push(String.raw`\vspace{${length(before)}}
{\fontspec{${selectedFont(roleFont)}}\fontsize{${length(size)}}{${length(size * leading)}}\selectfont
${alignment}${trackingCommand}${bold ? "\\bfseries" : ""}\color[HTML]{${color.slice(1)}}
${outputText}\par}`);
    }
    for (const child of node.children ?? []) visit(child, style);
  }
  for (const node of draft.children) visit(node, design, true);
  const [top, right, bottom, left] = resolvePageMargins(design);
  const marginOptions = top === right && top === bottom && top === left
    ? "margin=" + top + "mm"
    : "top=" + top + "mm,right=" + right + "mm,bottom=" + bottom + "mm,left=" + left + "mm";
  return String.raw`${marker}${JSON.stringify(design)}
${dialect ? (compound ? compoundDialect : roleDialect ? portableRoleDialect : portableSectionDialect) + "\n" : ""}
% Compile with LuaLaTeX. ${portable ? "This archive uses the standard Latin Modern fallback." : `Install these Google Fonts locally first: ${[...fonts].join(", ")}.`}
% The import profile reads only the first line. TeX pagination can differ from the web preview.
\documentclass{article}
\usepackage[${design.paper === "A4" ? "a4paper" : "letterpaper"},${marginOptions}]{geometry}
\usepackage{fontspec,xcolor}
${hasPortrait ? String.raw`\usepackage{graphicx}` + "\n" : ""}\usepackage[normalem]{ulem}
\usepackage[hidelinks]{hyperref}
${dialect ? portableSectionCommands + "\n" + ((roleDialect||compound) ? portableRoleCommand + "\n" : "") + (compound ? portableHeaderCommand + "\n" : "") : ""}\setmainfont{${selectedFont(design.font)}}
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

export function latexZip(draft: Pick<ResumeDraft, "children" | "design" | "photo">): Uint8Array<ArrayBuffer> {
  const requested = new Set<string>();
  const design = profile.parse(draft.design);
  const portrait = draft.photo && design.layout && layouts[design.layout].photo ? portableJpeg(draft.photo) : undefined;
  requested.add(design.font);
  if (design.typography?.date?.font) requested.add(design.typography.date.font);
  function collect(nodes: readonly ResumeNode[]) {
    for (const node of nodes) {
      if (node.hidden) continue;
      if (node.style?.font) requested.add(node.style.font);
      if (isResumeFont(node.typography?.font)) requested.add(node.typography.font);
      if (node.children) collect(node.children);
    }
  }
  collect(draft.children);
  const manifest = {
    version: 1,
    requested: [...requested].sort(),
    resolved: "Latin Modern Roman",
    bundledAssets: [],
    substitution: "No custom font assets are redistributed. LuaLaTeX uses Latin Modern from the local TeX distribution.",
  };
  return storedZip([
    ["main.tex", renderLatex(draft, true, Boolean(portrait))],
    ...(portrait ? [[portablePortraitPath, portrait] as const] : []),
    ["fonts.json", JSON.stringify(manifest, null, 2) + "\n"],
    ["README.txt", [
      "Resume AI — editable LaTeX project",
      "Extract to an empty directory. Run offline: lualatex --no-shell-escape main.tex",
      "Install LuaLaTeX, Latin Modern, fontspec, geometry, xcolor, ulem, and hyperref with your TeX distribution before going offline.",
      "Build only source you trust. The Resume AI import profile does not execute TeX.",
      "See fonts.json for font substitutions. This ZIP does not bundle font files.",
      ...(portrait ? ["The selected portrait is included as assets/portrait.jpg (graphicx; JPEG metadata was removed). Its placement may differ from the web layout."] : []),
      "Editor pagination, unsupported glyphs and rich typography can differ from this editable project.",
      "",
    ].join("\n")],
  ]);
}
