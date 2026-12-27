import type { ResumeNode } from "../packages/domain/types.ts";
import type { PdfEvidence } from "./pdf-import-evidence.ts";

export type AlignmentProposal = { sourceId: string; blockId: string; page: number; align: "center" };

/**
 * Detect rows centered horizontally on their page (such as a centered name
 * header or centered contact line) so preview and exports match source alignment.
 */
export function proposePdfAlignment(
  source: PdfEvidence,
  provenance: readonly { sourceId: string; blockId: string; page?: number }[],
  nodes: readonly ResumeNode[],
  leftMarginPt?: number,
  rightMarginPt?: number,
): AlignmentProposal[] {
  const byId = new Map<string, ResumeNode>();
  const visit = (items: readonly ResumeNode[]) => {
    for (const node of items) {
      byId.set(node.id, node);
      visit(node.children ?? []);
    }
  };
  visit(nodes);

  const proposals: AlignmentProposal[] = [];
  for (const page of source.pages) {
    if (page.rotation || !Number.isFinite(page.widthPt) || page.widthPt <= 0) continue;
    if (source.warnings.some(w => w.page === page.page && w.code === "rotated_text_order_unverified")) continue;
    const rows = page.rows;
    const left = leftMarginPt ?? Math.min(...rows.map(r => r.bbox[0]));
    const right = rightMarginPt !== undefined ? page.widthPt - rightMarginPt : Math.max(...rows.map(r => r.bbox[2]));
    const contentWidth = right - left;
    if (contentWidth < page.widthPt * 0.5) continue;
    const pageCenter = page.widthPt / 2;
    const contentCenter = (left + right) / 2;

    for (const row of rows) {
      const [lx, , rx, base] = row.bbox;
      if (![lx, rx, base].every(Number.isFinite) || rx <= lx) continue;
      // Must be alone on its baseline.
      if (rows.some(other => other !== row && Math.abs(other.bbox[3] - base) <= 1.25)) continue;
      const center = (lx + rx) / 2;
      const rowWidth = rx - lx;
      const centered = Math.abs(center - pageCenter) <= 3.5 || Math.abs(center - contentCenter) <= 3.5;
      if (!centered || lx <= left + 8 || right - rx <= 8 || rowWidth >= contentWidth * 0.88) continue;
      const matches = provenance.filter(p => p.sourceId === row.sourceId && p.page === page.page);
      if (matches.length !== 1 || provenance.filter(p => p.blockId === matches[0].blockId).length !== 1) continue;
      const node = byId.get(matches[0].blockId);
      if (!node || node.hidden || !["header", "contact", "paragraph", "subtitle"].includes(node.type)) continue;
      if (node.dates || node.trailingDetail) continue;
      proposals.push({ sourceId: row.sourceId, blockId: node.id, page: page.page, align: "center" });
    }
  }
  return proposals;
}

export function applyPdfAlignment(nodes: readonly ResumeNode[], proposals: readonly AlignmentProposal[]): ResumeNode[] {
  const byId = new Map(proposals.map(p => [p.blockId, p.align]));
  return nodes.map(node => ({
    ...node,
    ...(byId.has(node.id) ? { typography: { ...node.typography, align: byId.get(node.id)! } } : {}),
    ...(node.children ? { children: applyPdfAlignment(node.children, proposals) } : {}),
  }));
}
