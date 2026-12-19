import type { ResumeDraft } from "../packages/domain/types.ts";

export type EditableDraft = Pick<ResumeDraft, "name" | "folderId" | "children" | "design" | "photo">;

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b))
      .filter(([, v]) => v !== undefined).map(([k, v]) => [k, canonical(v)]));
  }
  return value;
}
export function sameEditableDraft(a: EditableDraft, b: EditableDraft) {
  const contents = (d: EditableDraft) => [d.name, d.folderId, d.children, d.design, d.photo ?? null];
  return JSON.stringify(canonical(contents(a))) === JSON.stringify(canonical(contents(b)));
}
export function copyDraftBody<T extends EditableDraft>(target: T, source: EditableDraft) {
  return {
    ...target, children: structuredClone(source.children), design: structuredClone(source.design), photo: source.photo ?? null,
  };
}
