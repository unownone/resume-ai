import { z } from "zod";
import { isResumeFont } from "../fonts/catalog.ts";
import { dateSizePt } from "./date-typography.ts";

export const semanticTypographySchema = z.strictObject({
  emphasisFont: z.string().max(101).refine(isResumeFont, "Select a family from the Google Fonts catalog.").optional(),
  underlineLinks: z.boolean().optional(),
  date: z.strictObject({
    font: z.string().max(101).refine(isResumeFont, "Select a family from the Google Fonts catalog.").optional(),
    size: z.number().min(dateSizePt.min).max(dateSizePt.max).optional(),
    italic: z.boolean().optional(),
    color: z.string().regex(/^#[0-9a-f]{6}$/iu).optional(),
  }).optional(),
});
