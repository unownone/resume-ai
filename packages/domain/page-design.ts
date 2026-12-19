import type { ResumeDesign } from "./types.ts";

export const pageMarginKeys = ["marginTop", "marginRight", "marginBottom", "marginLeft"] as const;
export const edgeMarginMm = { min: 0, max: 60 } as const;
export const nameSizePt = { min: 6, max: 60 } as const;

/** CSS/LaTeX edge order; an explicit zero is not the same as no override. */
export function resolvePageMargins(design: Pick<ResumeDesign, "margin" | typeof pageMarginKeys[number]>): [number, number, number, number] {
  return pageMarginKeys.map((key) => design[key] ?? design.margin) as [number, number, number, number];
}
