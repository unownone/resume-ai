import snapshot from "./google-fonts.json" with { type: "json" };

export type FontCatalogEntry = {
  family: string;
  variants: readonly string[];
  color: boolean;
};
export const bundledFontNames = ["Instrument Sans", "Inter", "Source Serif 4"] as const;
export const defaultFontName = bundledFontNames[0];
export const googleFontCatalog: readonly FontCatalogEntry[] = snapshot.map(([family, variants, color]) => ({
  family: family as string, variants: variants as readonly string[], color: color === true,
}));
const lookup = new Map(googleFontCatalog.map((font) => [font.family, font]));
export const getGoogleFont = (family: string) => lookup.get(family);
export function isResumeFont(value: unknown): value is string {
  return typeof value === "string" && lookup.has(value);
}
export function isBundledFont(family: string) {
  return bundledFontNames.some((name) => family === name);
}
export function pdfSupportedFamily(family: string): boolean {
  return !!getGoogleFont(family) && !getGoogleFont(family)?.color;
}

export type GoogleFontFace = { style: "normal" | "italic"; weight: number; src: string };

export function safeGoogleFontSource(value: unknown): value is string {
  return typeof value === "string" &&
    /^https:\/\/fonts\.gstatic\.com\/s\/[a-z0-9_-]+\/v[0-9]+\/[a-z0-9_-]+\.(?:ttf|woff)$/iu.test(value);
}

