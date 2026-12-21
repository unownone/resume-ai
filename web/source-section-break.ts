import type { ResumeNode } from "../packages/domain/types.ts";

export function acceptKnownSectionBoundaries(
  original: ResumeNode[],
  accepted: ResumeNode[],
  origin: Array<{blockId:string;page?:number}>,
  columns: number,
) {
  if (columns !== 1 || JSON.stringify(original) !== JSON.stringify(accepted)) return accepted;
  if (origin[0]?.page !== 1 || new Set(origin.map(r=>r.blockId)).size !== origin.length) return accepted;
  let page = 1;
  const candidates = new Set<string>();
  const visibleSections = new Map(accepted.filter(n=>n.type==="section"&&!n.hidden).map(n=>[n.id,n]));
  for (const r of origin) {
    if (r.page === undefined || r.page < page || r.page > page+1) return accepted;
    if (r.page > page) candidates.add(r.blockId);
    page = r.page;
  }
  return accepted.map(node => {
    const children = node.children ?? [];
    if (!visibleSections.has(node.id) || !candidates.has(node.id) ||
        !children.some(child => !child.hidden && !!child.text.trim())) return node;
    const firstChild = children.find(child => !child.hidden && child.text.trim());
    if (origin.find(r=>r.blockId===node.id)?.page !== origin.find(r=>r.blockId===firstChild?.id)?.page) return node;
    return {...node,pageBreakBefore:true};
  });
}
