import { richTextForNode } from "./rich-text.ts";
import type { ResumeDraft, ResumeNode } from "./types.ts";

export const resumeLockModes = ["unlocked", "template", "resume"] as const;
export type ResumeLockMode = typeof resumeLockModes[number];

const canonical = (value: unknown): unknown => Array.isArray(value)
  ? value.map(canonical)
  : value && typeof value === "object"
    ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
      .map(([key, field]) => [key, canonical(field)]))
    : value;

function templateNode(node: ResumeNode): unknown {
  const { text, dates, richText, trailingDetail, children, ...fixed } = node;
  // Compare rendered marks, not source Markdown spelling or run segmentation.
  // Plain labels can be freely rewritten, but cannot add, remove or move links.
  const styles: (boolean | string | number | null)[][] = [];
  for (const run of richTextForNode(node)) {
    const style = [!!run.bold, !!run.italic, !!run.underline, !!run.strike, run.href ?? null, run.color ?? null, run.sizePt ?? null,run.spacePt ?? null];
    if (JSON.stringify(styles.at(-1)) !== JSON.stringify(style)) styles.push(style);
  }
  return { ...fixed, trailingDetail: trailingDetail ? { href: trailingDetail.href ?? null, typography: trailingDetail.typography ?? null } : null,
    marks: styles.some(s => s.some(Boolean)) ? styles : [],
    children: (children ?? []).map(templateNode) };
}
export function assertResumeWritable(draft: Pick<ResumeDraft, "lockMode">) {
  if (draft.lockMode === "resume") throw Error("Resume locked. Unlock it in Resume Settings.");
}
export function assertResumeEdit(before: ResumeDraft, after: ResumeDraft) {
  assertResumeWritable(before);
  if (before.lockMode !== "template") return;
  const snapshot = (d: ResumeDraft) => JSON.stringify(canonical({
    name: d.name, folderId: d.folderId, photo: d.photo ?? null, design: d.design,
    children: d.children.map(templateNode),
  }));
  if (snapshot(before) !== snapshot(after))
    throw Error("Template locked. Only text and dates in existing blocks can change.");
}
