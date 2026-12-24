import { z } from "zod";
import { getGoogleFont, resumeFontCatalog, isBundledFont } from "../packages/fonts/catalog.ts";
import type { FontCatalogEntry } from "../packages/fonts/catalog.ts";

export const fontCatalogFields = {
  family: z.string().trim().min(1).max(101).optional()
    .describe("Exact catalog family name. Unknown families are reported, not replaced."),
  query: z.string().trim().min(1).max(101).optional()
    .describe("Case-insensitive family substring search. Cannot be combined with family."),
  offset: z.number().int().min(0).max(10000).optional(),
  limit: z.number().int().min(1).max(50).optional(),
  weight: z.number().min(100).max(900).optional(),
  style: z.enum(["normal", "italic"]).optional(),
};
type FontQuery = { [K in keyof typeof fontCatalogFields]?: z.infer<(typeof fontCatalogFields)[K]> };

function describe(entry: FontCatalogEntry) {
  const bundled = isBundledFont(entry.family);
  return {
    family: entry.family,
    source: bundled ? "bundled" : entry.historicalVersion ? "historical_licensed" : "google",
    ...(entry.historicalVersion?{versionId:entry.historicalVersion}:{}),
    variants: entry.variants.map((key) => ({
      weight: Number.parseInt(key, 10),
      style: key.endsWith("i") ? "italic" : "normal",
    })),
    pdfSupport: entry.color ? "unsupported_color_font"
      : bundled ? "bundled_latin_faces" : entry.historicalVersion ? "pinned_historical_static_faces" : "remote_static_faces_unverified",
  } as const;
}

function findExact(fonts: readonly FontCatalogEntry[], name: string) {
  return getGoogleFont(name) ?? fonts.find(({ family }) => family.toLowerCase() === name.toLowerCase());
}

// This is catalog evidence, not a glyph, network, or emitted-PDF check.
export function discoverFonts(args: FontQuery) {
  if (args.family !== undefined) {
    if (args.query !== undefined || args.offset !== undefined || args.limit !== undefined)
      throw Error("Use either exact family lookup or paginated search.");
    const requested = args.style !== undefined || args.weight !== undefined
      ? { style: args.style ?? "normal", weight: args.weight ?? 400 } as const
      : null;
    const entry = findExact(resumeFontCatalog, args.family);
    const font = entry ? describe(entry) : null;
    const warnings = !font
      ? ["family_not_in_catalog"]
      : [
          ...(font.pdfSupport === "unsupported_color_font" ? ["color_font_not_supported_in_pdf"] : []),
          ...(font.pdfSupport === "remote_static_faces_unverified" ? ["remote_faces_not_verified"] : []),
          ...(font.pdfSupport === "bundled_latin_faces" ? ["bundled_faces_cover_latin_only"] : []),
        ];
    const requestedVariantCatalogued = font && requested
      ? font.variants.some((variant) => variant.weight === requested.weight && variant.style === requested.style)
      : null;
    if (requestedVariantCatalogued === false) warnings.push("variant_not_in_catalog");
    return {
      family: font?.family ?? args.family,
      font, requested, requestedVariantCatalogued, warnings,
      variableAxesSupported: false,
      glyphCoverageVerified: false,
    };
  }
  if (args.weight !== undefined || args.style !== undefined)
    throw Error("Specify a family when checking an exact variant.");
  const query = args.query?.toLowerCase();
  const matches = query ? resumeFontCatalog.filter(({ family }) => family.toLowerCase().includes(query)) : resumeFontCatalog;
  const start = args.offset ?? 0;
  const end = start + (args.limit ?? 20);
  return {
    fonts: matches.slice(start, end).map(describe),
    total: matches.length,
    nextOffset: end < matches.length ? end : null,
    variableAxesSupported: false,
    glyphCoverageVerified: false,
  };
}
