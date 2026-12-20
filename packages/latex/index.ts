import { supportsTrailingDetail, trailingDetailRuns } from "../domain/trailing-detail.ts";
import { resolveDateTypography } from "../domain/date-typography.ts";
import { plainInlineText, richTextForNode } from "../domain/rich-text.ts";
import { roleParts, supportsDateRow } from "../domain/role-parts.ts";
import { semanticTypographySchema } from "../domain/date-typography-schema.ts";
import { edgeMarginMm, nameSizePt, resolvePageMargins } from "../domain/page-design.ts";
import { isResumeFont } from "../fonts/catalog.ts";
import { layoutIds } from "../templates/index.ts";
import type { ResumeDesign, ResumeDraft, ResumeNode, ResumeNodeType } from "../domain/types.ts";
import { z } from "zod";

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
  const design = profile.parse(draft.design);
  const fonts = new Set([design.font]);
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
      const trailing = supportsTrailingDetail(node.type) ? plainInlineText(trailingDetailRuns(node.trailingDetail)) : "";
      const parts = !trailing && supportsDateRow(node.type) ? (() => {
        const runs = richTextForNode(node);
        const split = roleParts(plainInlineText(runs), runs, node.dates);
        return node.type === "role" || split.dates.length ? split : null;
      })() : null;
      const title = parts ? plainInlineText(parts.title) : node.text;
      const date = parts && plainInlineText(parts.dates);
      const dateType = resolveDateTypography(design.typography?.date, size);
      const dateFont = date && dateType.font;
      if (dateFont) fonts.add(dateFont);
      const roleFont = parts && isResumeFont(node.typography?.font) ? node.typography.font : style.font;
      fonts.add(roleFont);
      const text = escapeText(title) + (date
        ? String.raw`\hfill {${dateFont ? String.raw`\fontspec{${dateFont}}` : ""}\fontseries{m}\fontshape{${dateType.italic ? "it" : "n"}}\fontsize{${length(dateType.size)}}{${length(dateType.size * 1.4)}}\selectfont ${escapeText(date)}}`
        : trailing ? String.raw`\hfill {${escapeText(trailing)}}` : "");
      const before = bounded(node.typography?.spaceBefore, 0, 80) ?? style.gap * spacing;
      const tracking = bounded(node.typography?.letterSpacing, -2, 6);
      const trackingCommand = tracking === undefined ? "" :
        String.raw`\addfontfeatures{LetterSpace=${Number((100 * tracking / size).toFixed(4))}}`;
      rows.push(String.raw`\vspace{${length(before)}}
{\fontspec{${roleFont}}\fontsize{${length(size)}}{${length(size * leading)}}\selectfont
${alignment}${trackingCommand}${bold ? "\\bfseries" : ""}\color[HTML]{${color.slice(1)}}
${node.type === "bullet" ? "\\textbullet{} " : ""}${text}\par}`);
    }
    for (const child of node.children ?? []) visit(child, style);
  }
  for (const node of draft.children) visit(node, design, true);
  const [top, right, bottom, left] = resolvePageMargins(design);
  const marginOptions = top === right && top === bottom && top === left
    ? "margin=" + top + "mm"
    : "top=" + top + "mm,right=" + right + "mm,bottom=" + bottom + "mm,left=" + left + "mm";
  return String.raw`${marker}${JSON.stringify(design)}
% Compile with LuaLaTeX. Install these Google Fonts locally first: ${[...fonts].join(", ")}.
% The import profile reads only the first line. TeX pagination can differ from the web preview.
\documentclass{article}
\usepackage[${design.paper === "A4" ? "a4paper" : "letterpaper"},${marginOptions}]{geometry}
\usepackage{fontspec,xcolor}
\setmainfont{${design.font}}
\pagestyle{empty}
\setlength{\parindent}{0pt}
\setlength{\parskip}{0pt}
\begin{document}
${rows.join("\n")}
\end{document}
`;
}
