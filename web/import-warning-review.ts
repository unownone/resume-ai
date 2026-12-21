import type { ResumeNode } from "../packages/domain/types.ts";
import type { ImportStage } from "./workspace-actions.ts";

type RecordValue = Record<string, unknown>;
type Warning = ImportStage["warnings"][number];
type Block = { node: ResumeNode; parent?: ResumeNode };
type Omission = { kind: "row" | "date" | "font" | "link"; label: string };
export type WarningReview = { original: string; proposed: string; impact: string; omission?: Omission };

function object(value: unknown): RecordValue | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as RecordValue : undefined;
}
const words = (value: unknown) => typeof value === "string" ? value : "";

export function indexReviewBlocks(children: ResumeNode[]): Map<string, Block> {
  const index = new Map<string, Block>();
  function visit(nodes: ResumeNode[], parent?: ResumeNode) {
    for (const node of nodes) {
      index.set(node.id, { node, parent });
      if (node.children) visit(node.children, node);
    }
  }
  visit(children);
  return index;
}

export function reviewSectionCounts(children: ResumeNode[]) {
  function count(nodes: ResumeNode[]): number {
    return nodes.reduce((total, node) => total + (node.type === "list" ? 0 : 1) + count(node.children ?? []), 0);
  }
  return children.filter(node => node.type === "section")
    .map(node => ({ id: node.id, label: node.text || "Untitled section", count: count(node.children ?? []) }));
}

export function describeImportWarning(warning: Warning, row: RecordValue | undefined,
  block: Block | undefined, configuredFont: string): WarningReview {
  const { code, runIndex } = warning;
  const runs = Array.isArray(row?.runs) ? row.runs : [];
  const run = runIndex !== undefined ? object(runs[runIndex]) : undefined;
  const node = block?.node;
  const staged = node ? (node.text || "(empty text)") : "No matching candidate block.";
  if (code === "link_unconfirmed" || code === "link_unsupported") {
    const link = object(run?.link);
    const target = runIndex !== undefined ? node?.richText?.[runIndex]?.href : undefined;
    return {
      original: words(link?.href) || "No source link target.",
      proposed: target || "No clickable target",
      impact: "The label remains visible; the ambiguous or unsupported target is not linked: " + (words(run?.text) || staged),
      ...(link ? { omission: { kind: "link", label: "Omit this link target" } as const } : {}),
    };
  }
  if (code === "date_unconfirmed" || code === "date_without_role") {
    const date = words(object(row?.date)?.text);
    const inline = runs.map((item) => words(object(item)?.text)).join("");
    return {
      original: date || inline || "No separate date recorded.",
      proposed: node?.dates || ("Shown as text: " + staged),
      impact: "No separate role date is assigned without confirmed source evidence. Wording already in the source text is preserved.",
      ...(date ? { omission: { kind: "date", label: "Omit the separate date evidence" } as const } : {}),
    };
  }
  if (code === "observed_font_not_verified" || code === "observed_font_not_in_catalog")
    return {
      original: words(row?.observedFont) || "No observed font recorded.",
      proposed: (node?.typography?.font || configuredFont) + " (configured)",
      impact: "The source font is not applied. The preview may use a fallback if its configured font is unavailable.",
      ...(row?.observedFont ? { omission: { kind: "font", label: "Omit the font observation" } as const } : {}),
    };
  if (code === "employer_group_unconfirmed" || code === "role_group_unconfirmed" ||
      code === "experience_hierarchy_unconfirmed") {
    const parent = block?.parent;
    return {
      original: (words(row?.kind) || "Unclassified source row") + ": " +
        (runs.map((item) => words(object(item)?.text)).join("") || staged),
      proposed: node ? node.type + (node.kind ? " (" + node.kind + ")" : "") + " in " +
        (parent ? (parent.text || parent.type) : "the document root") : staged,
      impact: "The preview uses the supported grouping shown here. Missing employer or role relationships are not invented.",
      ...(row ? { omission: { kind: "row", label: "Omit this entire source row" } as const } : {}),
    };
  }
  return { original: row ? JSON.stringify(row) : "No source row available.", proposed: staged,
    impact: "Inspect the preview and correct the evidence before accepting this warning." };
}

export function omitImportWarning(evidence: RecordValue, warning: Warning, kind: Omission["kind"]): RecordValue {
  if (!Array.isArray(evidence.rows)) throw Error("No evidence rows to update.");
  const rowIndex = evidence.rows.findIndex((row) => object(row)?.sourceId === warning.sourceId);
  const row = object(evidence.rows[rowIndex]);
  if (rowIndex < 0 || !row) throw Error("The original row is not available.");
  const rows = evidence.rows.slice();
  if (kind === "row") {
    if (rows.length <= 1) throw Error("An import needs at least one source row.");
    rows.splice(rowIndex, 1);
  } else {
    const updated = { ...row };
    if (kind === "date") delete updated.date;
    if (kind === "font") delete updated.observedFont;
    if (kind === "link") {
      const index = warning.runIndex;
      if (!Array.isArray(updated.runs) || index === undefined || !Number.isInteger(index))
        throw Error("No matching source link to omit.");
      const run = object(updated.runs[index]);
      if (!object(run?.link) || !run) throw Error("No matching source link to omit.");
      const next = { ...run };
      delete next.link;
      updated.runs = updated.runs.map((item, i) => i === index ? next : item);
    }
    rows[rowIndex] = updated;
  }
  return { ...evidence, rows };
}
