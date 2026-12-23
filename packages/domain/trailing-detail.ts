import { isResumeFont } from "../fonts/catalog.ts";
import { safeHref,safeInlineColor,safeInlineSize } from "./rich-text.ts";
import type { ResumeNodeType, RichTextRun, TrailingDetail, TrailingDetailTypography } from "./types.ts";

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

/** A detail is not a role date: omitted properties inherit its paragraph.
 * Each explicit property remains independently validated for renderers. */
export function resolveTrailingDetailTypography(token:TrailingDetailTypography|undefined):TrailingDetailTypography {
  const size=safeInlineSize(token?.size),color=safeInlineColor(token?.color);
  const weight=typeof token?.weight==="number"&&Number.isFinite(token.weight)&&token.weight>=100&&token.weight<=900?token.weight:undefined;
  return {...(isResumeFont(token?.font)?{font:token.font}:{}),...(size!==undefined?{size}:{}),...(weight!==undefined?{weight}:{}),...(typeof token?.italic==="boolean"?{italic:token.italic}:{}),...(color?{color}:{})};
}
