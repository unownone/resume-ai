import type { ResumeDesign, ResumeNode } from "../packages/domain/types.ts";
import {
  defaultFontName,
  getGoogleFont,
  isBundledFont,
} from "../packages/fonts/catalog.ts";

type Usage = {
  id: string;
  label: string;
  location:
    | "Block typography"
    | "Block design"
    | "Trailing detail typography"
    | "Date typography"
    | "Bold text typography";
  hidden: boolean;
};

type DocumentFont = {
  family: string;
  documentDefault: boolean;
  source: "Bundled" | "Google Fonts" | "Historical licensed" | "Unavailable";
  uses: Usage[];
};

// Count saved assignments, not individual rendered lines or fallback faces.
export function documentFonts(
  global: string | undefined,
  nodes: readonly ResumeNode[],
  typography?: ResumeDesign["typography"],
): DocumentFont[] {
  const families = new Map<string, DocumentFont>();
  function item(family: string) {
    let entry = families.get(family);
    if (!entry) {
      entry = {
        family,
        documentDefault: false,
        uses: [],
        source: isBundledFont(family)
          ? "Bundled"
          : getGoogleFont(family)?.historicalVersion
            ? "Historical licensed"
            : getGoogleFont(family)
              ? "Google Fonts"
              : "Unavailable",
      };
      families.set(family, entry);
    }
    return entry;
  }
  item(global || defaultFontName).documentDefault = true;
  if (typography?.date?.font)
    item(typography.date.font).uses.push({
      id: "$document-date",
      label: "Role dates",
      hidden: false,
      location: "Date typography",
    });
  if (typography?.emphasisFont)
    item(typography.emphasisFont).uses.push({
      id: "$document-bold",
      label: "Bold text",
      hidden: false,
      location: "Bold text typography",
    });
  function visit(node: ResumeNode, ancestorHidden: boolean) {
    const hidden = ancestorHidden || !!node.hidden;
    const label = hidden
      ? "Hidden " + node.type
      : node.text.trim().slice(0, 100) || node.type;
    if (node.typography?.font)
      item(node.typography.font).uses.push({
        id: node.id,
        label,
        hidden,
        location: "Block typography",
      });
    if (node.style?.font)
      item(node.style.font).uses.push({
        id: node.id,
        label,
        hidden,
        location: "Block design",
      });
    if (node.trailingDetail?.typography?.font)
      item(node.trailingDetail.typography.font).uses.push({
        id: node.id,
        label,
        hidden: hidden || !node.trailingDetail.text.trim(),
        location: "Trailing detail typography",
      });
    node.children?.forEach((child) => visit(child, hidden));
  }
  nodes.forEach((node) => visit(node, false));
  return [...families.values()];
}
