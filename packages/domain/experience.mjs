// Resume structure is independent of editor labels and presentation.
// Legacy grouping is an explicit, reversible draft edit, never a read migration.
const legacyTitles = new Set([
  "experience",
  "work experience",
  "professional experience",
  "employment",
  "employment history",
]);

export const experienceChildTypes = Object.freeze({
  section: Object.freeze(["experience"]),
  experience: Object.freeze(["role", "list"]),
  role: Object.freeze(["list"]),
  list: Object.freeze(["bullet"]),
  bullet: Object.freeze([]),
});

export function isExperienceSection(node) {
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
export function validateExperienceTree(children) {
  function visit(node) {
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

  function validateBranch(node) {
    const allowed = experienceChildTypes[node.type];
    if (node.dates !== undefined && typeof node.dates !== "string")
      throw new Error("Invalid experience dates");
    for (const child of node.children ?? []) {
      if (!allowed.includes(child.type))
        throw new Error(
          `Invalid experience tree: ${child.type} cannot be inside ${node.type}`,
        );
      validateBranch(child);
    }
  }

  for (const root of children) visit(root);
  return children;
}

function groupSection(section, listId) {
  if (!isExperienceSection(section) || !section.children?.length)
    return section;
  const legacy = section.children;
  if (
    !legacy.some((node) => node.type === "subtitle" || node.type === "role") ||
    legacy.some((node) => !["subtitle", "role", "bullet"].includes(node.type))
  )
    return section;

  const next = [];
  let employer = null;
  let owner = null;
  let list = null;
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
    const setIds = (node) => {
      if (node.type === "list") node.id = listId(node.children[0].id);
      else for (const child of node.children ?? []) setIds(child);
    };
    setIds(entry);
  }
  return structuredClone({ ...section, kind: "experience", children: next });
}

function newListIdFactory(children) {
  const ids = new Set();
  const visit = (nodes) => {
    for (const node of nodes) {
      ids.add(node.id);
      visit(node.children ?? []);
    }
  };
  visit(children);
  return (firstBulletId) => {
    const raw = `list_${firstBulletId}`.replace(/[^\w-]/g, "_");
    const stem = raw.slice(0, 90);
    let id = stem;
    for (let suffix = 2; ids.has(id); suffix++) id = `${stem}_${suffix}`;
    ids.add(id);
    return id;
  };
}

export function normalizeExperienceTree(children, { sectionId } = {}) {
  const listId = newListIdFactory(children);
  const next = children.map((section) =>
    sectionId === undefined || section.id === sectionId
      ? groupSection(section, listId)
      : section,
  );
  return next.some((section, i) => section !== children[i]) ? next : children;
}

export function experienceGroupingSuggestions(children = []) {
  const grouped = normalizeExperienceTree(children);
  return grouped.flatMap((section, i) =>
    section !== children[i] ? [{ sectionId: section.id }] : [],
  );
}
