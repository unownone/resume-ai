import type { ResumeNode, ResumeNodeType } from "./types.ts";

// Resume structure is independent of editor labels and presentation.
// Legacy grouping is an explicit, reversible draft edit, never a read migration.
const legacyTitles = new Set([
  "experience",
  "work experience",
  "professional experience",
  "employment",
  "employment history",
]);

export const experienceChildTypes: Readonly<Partial<Record<ResumeNodeType, readonly ResumeNodeType[]>>> = Object.freeze({
  section: Object.freeze(["experience"] as const),
  experience: Object.freeze(["role", "list"] as const),
  role: Object.freeze(["list"] as const),
  list: Object.freeze(["bullet"] as const),
  bullet: Object.freeze([] as const),
});

export function isExperienceSection(node: Pick<ResumeNode, "type" | "kind" | "text"> | null | undefined) {
  return (
    node?.type === "section" &&
    (node.kind === "experience" ||
      node.kind === "legacy-experience" ||
      (node.kind === undefined &&
        typeof node.text === "string" &&
        legacyTitles.has(node.text.trim().toLowerCase())))
  );
}

// Only opt-in/canonical sections are constrained. Historical drafts that use
// plain sections and legacy nodes continue to load and save unchanged.
export function validateExperienceTree(children: ResumeNode[]) {
  function visit(node: ResumeNode) {
    if (
      node.type === "section" &&
      (node.kind === "experience" ||
        node.children?.some((child) => child.type === "experience"))
    ) {
      validateBranch(node);
      return;
    }
    for (const child of node.children ?? []) visit(child);
  }

  function validateBranch(node: ResumeNode) {
    const allowed = experienceChildTypes[node.type];
    if (node.dates !== undefined && typeof node.dates !== "string")
      throw new Error("Invalid experience dates");
    for (const child of node.children ?? []) {
      if (!allowed?.includes(child.type))
        throw new Error(
          `Invalid experience tree: ${child.type} cannot be inside ${node.type}`,
        );
      validateBranch(child);
    }
  }

  for (const root of children) visit(root);
  return children;
}

function groupSection(section: ResumeNode, listId: (firstBulletId: string) => string): ResumeNode {
  if (!isExperienceSection(section) || !section.children?.length)
    return section;
  const legacy = section.children;
  if (
    !legacy.some((node) => node.type === "subtitle" || node.type === "role") ||
    legacy.some((node) => !["subtitle", "role", "bullet"].includes(node.type))
  )
    return section;

  const next: ResumeNode[] = [];
  type Group = ResumeNode & { children: ResumeNode[] };
  let employer: Group | null = null;
  let owner: Group | null = null;
  let list: Group | null = null;
  for (const node of legacy) {
    // Abort rather than guess if grouping would change existing nesting or
    // hide previously visible content. Leave the original tree wholly intact.
    if (node.children?.length) return section;

    if (node.type === "subtitle") {
      employer = { ...node, type: "experience", children: [] };
      next.push(employer);
      owner = employer;
      list = null;
    } else if (node.type === "role") {
      owner = { ...node, type: employer ? "role" : "experience", children: [] };
      if (employer) {
        if (employer.hidden && !owner.hidden)
          return section;
        employer.children.push(owner);
      } else next.push(owner);
      list = null;
    } else {
      if (!owner || ((owner.hidden || employer?.hidden) && !node.hidden))
        return section;
      if (!list) {
        list = { type: "list", id: "", text: "", children: [] };
        owner.children.push(list);
      }
      list.children.push(node);
    }
  }

  // Assign IDs only after the full section is known to be safe. Skipped sections
  // must not reserve IDs or affect the result in another section.
  for (const entry of next) {
    const setIds = (node: ResumeNode) => {
      if (node.type === "list" && node.children?.[0]) node.id = listId(node.children[0].id);
      else for (const child of node.children ?? []) setIds(child);
    };
    setIds(entry);
  }
  return structuredClone({ ...section, kind: "experience", children: next });
}

function newListIdFactory(children: ResumeNode[]) {
  const ids = new Set<string>();
  const visit = (nodes: ResumeNode[]) => {
    for (const node of nodes) {
      ids.add(node.id);
      visit(node.children ?? []);
    }
  };
  visit(children);
  return (firstBulletId: string) => {
    const raw = `list_${firstBulletId}`.replace(/[^\w-]/g, "_");
    const stem = raw.slice(0, 90);
    let id = stem;
    for (let suffix = 2; ids.has(id); suffix++) id = `${stem}_${suffix}`;
    ids.add(id);
    return id;
  };
}

export function normalizeExperienceTree(children: ResumeNode[], { sectionId }: { sectionId?: string } = {}) {
  const listId = newListIdFactory(children);
  const next = children.map((section) =>
    sectionId === undefined || section.id === sectionId
      ? groupSection(section, listId)
      : section,
  );
  return next.some((section, i) => section !== children[i]) ? next : children;
}

export function experienceGroupingSuggestions(children: ResumeNode[] = []) {
  const grouped = normalizeExperienceTree(children);
  return grouped.flatMap((section, i) =>
    section !== children[i] ? [{ sectionId: section.id }] : [],
  );
}
