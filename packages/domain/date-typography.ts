import { isResumeFont } from "../fonts/catalog.ts";
import {safeInlineColor} from "./rich-text.ts";
import type { DateTypography } from "./types.ts";

export const dateSizePt = { min: 6, max: 60 } as const;

export function resolveDateTypography(token: DateTypography | undefined, roleSizePt: number) {
  return {
    size: token?.size ?? roleSizePt * .89,
    italic: token?.italic ?? true,
    font: isResumeFont(token?.font) ? token.font : undefined,
    ...(safeInlineColor(token?.color)?{color:safeInlineColor(token?.color)}:{}),
  };
}
