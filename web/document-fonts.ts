import type { ResumeNode } from "../packages/domain/types.ts";
import { defaultFontName, getGoogleFont, isBundledFont } from "../packages/fonts/catalog.ts";

type Usage = {
  id: string;
  label: string;
  location: "Block typography" | "Block design";
  hidden: boolean;
};

type DocumentFont = {
  family: string;
  documentDefault: boolean;
  source: "Bundled" | "Google Fonts" | "Historical licensed" | "Unavailable";
  uses: Usage[];
};

// Count saved assignments, not individual rendered lines or fallback faces.
export function documentFonts(global: string | undefined, nodes: readonly ResumeNode[]): DocumentFont[] {
  const families = new Map<string, DocumentFont>();
  function item(family: string) {
    let entry = families.get(family);
    if (!entry) {
      entry = { family, documentDefault: false, uses: [],
        source: isBundledFont(family) ? "Bundled" : getGoogleFont(family)?.historicalVersion ? "Historical licensed" : getGoogleFont(family) ? "Google Fonts" : "Unavailable" };
      families.set(family, entry);
    }
    return entry;
  }
  item(global || defaultFontName).documentDefault = true;
  function visit(node: ResumeNode, ancestorHidden: boolean) {
    const hidden = ancestorHidden || !!node.hidden;
    const label = hidden ? "Hidden " + node.type : node.text.trim().slice(0, 100) || node.type;
    if (node.typography?.font) item(node.typography.font).uses.push({ id: node.id, label, hidden, location: "Block typography" });
    if (node.style?.font) item(node.style.font).uses.push({ id: node.id, label, hidden, location: "Block design" });
    node.children?.forEach((child) => visit(child, hidden));
  }
  nodes.forEach((node) => visit(node, false));
  return [...families.values()];
}
