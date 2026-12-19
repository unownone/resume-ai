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
  function visit(node: ResumeNode, inherited: ResumeDesign) {
    if (node.hidden) return;
    const style = profile.parse({ ...inherited, ...node.style });
    const [scale, spacing, leading, bold] =
      metrics.get(node.type) ?? [1, 0.48, 1.36, false];
    const size = style.size * scale;
    const accent = node.type === "section" || node.type === "subtitle";
    const color =
      node.style?.color ??
      (accent ? style.color : node.type === "contact" ? "#455b57" : "#172c29");
    if (node.text.trim()) {
      fonts.add(style.font);
      const alignment =
        style.align === "center" ? "\\centering" : "\\raggedright";
      const split = node.type === "role" ? node.text.lastIndexOf("|") : -1;
      const text =
        split < 0
          ? escapeText(node.text)
          : escapeText(node.text.slice(0, split)) +
            "\\hfill " +
            escapeText(node.text.slice(split + 1));
      rows.push(String.raw`\vspace{${length(style.gap * spacing)}}
{\fontspec{${style.font}}\fontsize{${length(size)}}{${length(size * leading)}}\selectfont
${alignment}${bold ? "\\bfseries" : ""}\color[HTML]{${color.slice(1)}}
${node.type === "bullet" ? "\\textbullet{} " : ""}${text}\par}`);
    }
    for (const child of node.children ?? []) visit(child, style);
  }
  for (const node of draft.children) visit(node, design);
  return String.raw`${marker}${JSON.stringify(design)}
% Compile with LuaLaTeX. Install these Google Fonts locally first: ${[...fonts].join(", ")}.
% The import profile reads only the first line. TeX pagination can differ from the web preview.
\documentclass{article}
\usepackage[${design.paper === "A4" ? "a4paper" : "letterpaper"},margin=${design.margin}mm]{geometry}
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
