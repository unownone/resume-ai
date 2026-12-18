import { isExperienceSection } from "../packages/domain/experience.ts";
import type { ResumeNode, ResumeNodeType } from "../packages/domain/types.ts";

const itemLabels: Partial<Record<ResumeNodeType, string>> = {
  section: "Section title",
  header: "Full name",
  experience: "Employer",
  role: "Role title",
  list: "Bullet list",
};

export const itemLabel = (type: ResumeNodeType): string =>
  itemLabels[type] ?? type.charAt(0).toUpperCase() + type.slice(1);

export function nodePath(children: readonly ResumeNode[] = [], id: string): ResumeNode[] {
  for (const node of children) {
    if (node.id === id) return [node];
    const branch = nodePath(node.children, id);
    if (branch.length) return [node, ...branch];
  }
  return [];
}

export function walkNodes(children: readonly ResumeNode[] = []): ResumeNode[] {
  return children.flatMap((node) => [node, ...walkNodes(node.children)]);
}

export function allowedEditorChildren(node: ResumeNode): ResumeNodeType[] {
  if (isExperienceSection(node)) {
    const flat = node.children?.some((child) => child.type !== "experience");
    // Saving mixed flat and canonical children would invalidate a legacy section.
    // Keep existing flat blocks editable until the user applies a safe grouping.
    if (flat && node.kind !== "experience") return ["paragraph", "role", "bullet", "subtitle", "contact"];
    return ["experience"];
  }
  switch (node.type) {
    case "header":
      return ["subtitle", "contact"];
    case "section":
      return ["paragraph", "role", "bullet", "subtitle", "contact", "list"];
    case "experience":
      return ["role", "list"];
    case "role":
      return ["list"];
    case "list":
      return ["bullet"];
    default:
      return [];
  }
}

export function moveSibling(children: ResumeNode[], id: string, delta: number): boolean {
  if (delta !== 1 && delta !== -1) return false;
  const path = nodePath(children, id);
  if (!path.length) return false;
  const siblings = path.length === 1 ? children : path.at(-2)?.children;
  if (!siblings) return false;
  const index = siblings.findIndex((node) => node.id === id);
  const target = index + delta;
  if (target < 0 || target >= siblings.length) return false;
  siblings.splice(target, 0, siblings.splice(index, 1)[0]);
  return true;
}
