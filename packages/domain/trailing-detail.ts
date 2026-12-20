import { safeHref } from "./rich-text.ts";
import type { ResumeNodeType, RichTextRun, TrailingDetail } from "./types.ts";

export const trailingDetailMax = 160;

export function supportsTrailingDetail(type: ResumeNodeType): boolean {
  return type === "paragraph" || type === "subtitle";
}

/** Historical data and an in-progress field still pass the shared link guard. */
export function trailingDetailRuns(detail?: TrailingDetail): RichTextRun[] {
  const text = detail?.text?.trim();
  if (!text) return [];
  const href = safeHref(detail?.href);
  return [{ text, ...(href ? { href } : {}) }];
}
