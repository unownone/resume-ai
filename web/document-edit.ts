import type {
  ResumeNode,
  RichTextRun,
  InlineMark,
} from "../packages/domain/types.ts";
import { validateExperienceTree } from "../packages/domain/experience.ts";
import {
  plainInlineText,
  richTextForNode,
  sliceInlineRuns,
} from "../packages/domain/rich-text.ts";
import { allowedEditorChildren, nodePath, walkNodes } from "./editor-tree.ts";

export function putRuns(node: ResumeNode, runs: RichTextRun[]) {
  node.text = plainInlineText(runs);
  node.richText = runs.length ? sliceInlineRuns(runs, 0) : undefined;
}

// Anchor at the caret to disambiguate repeated characters at style boundaries.
export function replaceText(
  node: ResumeNode,
  value: string,
  caret = value.length,
  insertionStyle?: Partial<Omit<RichTextRun, "text" | "spacePt">>,
) {
  const runs = richTextForNode(node),
    old = plainInlineText(runs);
  let start = 0,
    end = 0;
  while (
    start < Math.min(old.length, caret, value.length) &&
    old[start] === value[start]
  )
    start++;
  while (
    end < Math.min(old.length - start, value.length - start) &&
    old.at(-1 - end) === value.at(-1 - end)
  )
    end++;
  const insertion = value.slice(start, value.length - end);
  const pos = Math.max(0, start - 1);
  const {
    text: _text,
    spacePt: _spacePt,
    ...inherited
  } = sliceInlineRuns(runs, pos, pos + 1)[0] ?? { text: "" };
  const style = { ...inherited, ...insertionStyle };
  for (const key of Object.keys(style) as (keyof typeof style)[]) {
    // An explicit undefined clears an inherited decoration.
    if (style[key] === undefined) delete style[key];
  }
  putRuns(node, [
    ...sliceInlineRuns(runs, 0, start),
    ...(insertion ? [{ ...style, text: insertion }] : []),
    ...sliceInlineRuns(runs, old.length - end),
  ]);
}
export function decorate(
  node: ResumeNode,
  start: number,
  end: number,
  mark: InlineMark,
) {
  const runs = richTextForNode(node),
    middle = sliceInlineRuns(runs, start, end);
  if (!middle.length) return;
  const remove = middle.every((run) => run[mark]);
  for (const run of middle) {
    if (remove) delete run[mark];
    else run[mark] = true;
  }
  putRuns(node, [
    ...sliceInlineRuns(runs, 0, start),
    ...middle,
    ...sliceInlineRuns(runs, end),
  ]);
}

function fitsAtDepth(node: ResumeNode, depth: number): boolean {
  return (
    depth < 32 &&
    (node.children === undefined ||
      (depth < 31 &&
        node.children.every((child) => fitsAtDepth(child, depth + 1))))
  );
}

function canInsert(path: ResumeNode[], source: ResumeNode) {
  const parent = path.at(-1);
  if (!fitsAtDepth(source, path.length)) return false;
  if (!parent) return source.type === "section";
  if (!allowedEditorChildren(parent).includes(source.type)) return false;

  // Rebuild only the destination lineage. Some legacy subtrees are legal at
  // their old location but would be invalid under a canonical Experience.
  let branch = {
    ...parent,
    children: [
      ...(parent.children ?? []).filter((child) => child !== source),
      source,
    ],
  };
  for (let i = path.length - 2; i >= 0; i--) {
    branch = {
      ...path[i],
      children: (path[i].children ?? []).map((child) =>
        child === path[i + 1] ? branch : child,
      ),
    };
  }
  try {
    validateExperienceTree([branch]);
    return true;
  } catch {
    return false;
  }
}

function destination(nodes: ResumeNode[], id: string, target: string) {
  const from = nodePath(nodes, id),
    to = nodePath(nodes, target);
  const source = from.at(-1),
    dest = to.at(-1),
    parent = to.at(-2);
  if (
    !source ||
    !dest ||
    source.type !== dest.type ||
    to.includes(source) ||
    from.some((node) => node.hidden) ||
    to.some((node) => node.hidden) ||
    !!parent !== !!from.at(-2)
  )
    return false;
  if (!canInsert(to.slice(0, -1), source)) return false;
  const a = from.at(-2)?.children ?? nodes,
    b = parent?.children ?? nodes;
  return { a, b, source, dest };
}
export function canRelocate(nodes: ResumeNode[], id: string, target: string) {
  return !!destination(nodes, id, target);
}
export function relocate(
  nodes: ResumeNode[],
  id: string,
  target: string,
  after: boolean,
) {
  const move = destination(nodes, id, target);
  if (!move) return false;
  const { a, b, source, dest } = move;
  a.splice(a.indexOf(source), 1);
  b.splice(b.indexOf(dest) + Number(after), 0, source);
  return true;
}

function newListId(nodes: ResumeNode[], bulletId: string) {
  const ids = new Set(walkNodes(nodes).map((node) => node.id));
  const stem = `list_${bulletId}`.replace(/[^\w-]/g, "_").slice(0, 90);
  let id = stem;
  for (let suffix = 2; ids.has(id); suffix++) id = `${stem}_${suffix}`;
  return id;
}

function nestingDestination(nodes: ResumeNode[], id: string, target: string) {
  const from = nodePath(nodes, id);
  const to = nodePath(nodes, target);
  const source = from.at(-1);
  let parent = to.at(-1);
  if (
    !source ||
    !parent ||
    to.includes(source) ||
    from.some((node) => node.hidden) ||
    to.some((node) => node.hidden)
  )
    return false;

  let entry = source;
  if (
    source.type === "bullet" &&
    (parent.type === "role" || parent.type === "experience")
  ) {
    const lists =
      parent.children?.filter((child) => child.type === "list") ?? [];
    if (lists.length > 1 || lists[0]?.hidden) return false;
    if (lists.length) {
      parent = lists[0];
      to.push(parent);
    } else {
      // Deterministic ID keeps the preview and eventual drop identical.
      entry = {
        type: "list",
        id: newListId(nodes, source.id),
        text: "",
        children: [source],
      };
    }
  }
  if (parent.children?.at(-1) === source || !canInsert(to, entry)) return false;
  return { siblings: from.at(-2)?.children ?? nodes, parent, source, entry };
}

export function canNest(nodes: ResumeNode[], id: string, target: string) {
  return !!nestingDestination(nodes, id, target);
}

export function nest(nodes: ResumeNode[], id: string, target: string) {
  const move = nestingDestination(nodes, id, target);
  if (!move) return false;
  const { siblings, parent, source, entry } = move;
  siblings.splice(siblings.indexOf(source), 1);
  (parent.children ??= []).push(entry);
  return true;
}
