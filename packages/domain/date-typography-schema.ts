import { z } from "zod";
import { dateSizePt } from "./date-typography.ts";

export const semanticTypographySchema = z.strictObject({
  date: z.strictObject({
    size: z.number().min(dateSizePt.min).max(dateSizePt.max).optional(),
    italic: z.boolean().optional(),
  }).optional(),
});
