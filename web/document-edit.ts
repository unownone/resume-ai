import type {
  ResumeNode,
  RichTextRun,
  InlineMark,
} from "../packages/domain/types.ts";
import {
  plainInlineText,
  richTextForNode,
  sliceInlineRuns,
} from "../packages/domain/rich-text.ts";
import { allowedEditorChildren, nodePath } from "./editor-tree.ts";

export function putRuns(node: ResumeNode, runs: RichTextRun[]) {
  node.text = plainInlineText(runs);
  node.richText = runs.length ? sliceInlineRuns(runs, 0) : undefined;
}

// Anchor at the caret to disambiguate repeated characters at style boundaries.
export function replaceText(
  node: ResumeNode,
  value: string,
  caret = value.length,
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
  const style = sliceInlineRuns(runs, pos, pos + 1)[0];
  putRuns(node, [
    ...sliceInlineRuns(runs, 0, start),
    ...(insertion ? [{ ...style, spacePt: undefined, text: insertion }] : []),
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
    !!parent !== !!from.at(-2)
  )
    return false;
  if (parent && !allowedEditorChildren(parent).includes(source.type))
    return false;
  if (!parent && source.type !== "section") return false;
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
