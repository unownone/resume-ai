import type { ResumeNode } from "../packages/domain/types.ts";

// A private-use code point identifies a glyph only within the source font.
// Inspect visible text in the selected snapshot, never URLs or metadata.
export function hasPrivateUseText(nodes: readonly ResumeNode[]): boolean {
  const marker = /\p{Private_Use}/u;
  return nodes.some(node => !node.hidden && (
    marker.test(node.text) ||
    marker.test(node.dates ?? "") ||
    marker.test(node.trailingDetail?.text ?? "") ||
    node.richText?.some(run => marker.test(run.text)) ||
    (node.children && hasPrivateUseText(node.children))
  ));
}
