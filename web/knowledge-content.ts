import type { KnowledgeFact, ResumeNode } from "../packages/domain/types.ts";
import { startContent } from "./workspace-content.ts";

// Facts contain only semantic content. Template and typography remain on the draft.
export function factContent(node: ResumeNode): ResumeNode {
  return {
    id: node.id, type: node.type, text: node.text,
    ...(node.kind ? { kind: node.kind } : {}),
    ...(node.dates ? { dates: node.dates } : {}),
    ...(node.trailingDetail?.text ? { trailingDetail: { text: node.trailingDetail.text, ...(node.trailingDetail.href ? { href: node.trailingDetail.href } : {}) } } : {}),
    ...(node.hidden ? { hidden: true } : {}),
    ...(node.children ? { children: node.children.map(factContent) } : {}),
  };
}

export function copyFactContent(node: ResumeNode, factId: string, factRevision?: number): ResumeNode {
  return {
    ...structuredClone(node),
    id: crypto.randomUUID(),
    factId,
    grounding: [{
      factId,
      ...(factRevision !== undefined ? { factRevision } : {}),
      strength: "strong",
      origin: "manual",
    }],
    ...(node.children ? { children: node.children.map(child => copyFactContent(child, factId, factRevision)) } : {}),
  };
}

// Only explicit category matches are applied. Unknown facts remain available for manual use.
export function contentFromFacts(facts: KnowledgeFact[]): { children: ResumeNode[]; applied: KnowledgeFact[] } {
  const children = startContent();
  const applied: KnowledgeFact[] = [];
  for (const fact of facts) {
    // A hidden ancestor makes its entire semantic subtree private. In
    // particular, applying a section fact flattens its children into a new
    // visible default section, so copying them would lose inherited hiding.
    // Keep hidden-root facts available for an explicit manual copy, which
    // preserves the original hidden flag, but never automatically apply one.
    if (fact.content?.hidden) continue;
    const category = fact.category.trim().toLowerCase();
    if (category === "header" && fact.content) {
      const header = children.find(n => n.type === "header")!;
      const node = fact.content;
      if (node.type === "header") {
        const replacement = copyFactContent(node, fact.id, fact.revision);
        children[children.indexOf(header)] = replacement;
      } else if (node.type === "subtitle" || node.type === "contact") {
        header.children = (header.children || []).filter(child => child.type !== node.type);
        header.children.push(copyFactContent(node, fact.id, fact.revision));
      } else continue;
      applied.push(fact);
      continue;
    }
    const section = children.find(n => n.type === "section" && n.text.toLowerCase() === category);
    const node = fact.content ?? (section && section.kind !== "experience" ? { id: fact.id, type: "paragraph" as const, text: fact.text } : undefined);
    if (!section || !node) continue;
    if (node.type === "section") {
      if (node.text.trim().toLowerCase() !== category) continue;
      if (!applied.some(f => f.category.trim().toLowerCase() === category)) section.children = [];
      section.children!.push(...(node.children || []).map(child => copyFactContent(child, fact.id, fact.revision)));
    } else if (section.kind === "experience" && node.type === "experience") {
      if (!applied.some(f => f.category.trim().toLowerCase() === category)) section.children = [];
      section.children!.push(copyFactContent(node, fact.id, fact.revision));
    } else if (section.kind !== "experience" && ["paragraph", "role", "bullet"].includes(node.type)) {
      if (!applied.some(f => f.category.trim().toLowerCase() === category)) section.children = [];
      section.children!.push(copyFactContent(node, fact.id, fact.revision));
    } else continue;
    applied.push(fact);
  }
  return { children, applied };
}

export function factSearchText(fact: KnowledgeFact): string {
  const visit = (node: ResumeNode): string => [node.text, node.dates, node.trailingDetail?.text, ...(node.children || []).map(visit)].filter(Boolean).join(" ");
  return [fact.category, fact.text, fact.content && visit(fact.content)].filter(Boolean).join(" ");
}
