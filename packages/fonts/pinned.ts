import manifest from "./pinned.json" with { type: "json" };
import type { GoogleFontFace } from "./catalog.ts";

export function pinnedGoogleFaces(family: string): GoogleFontFace[] {
  if (!Object.hasOwn(manifest, family)) return [];
  return manifest[family as keyof typeof manifest].map(({ asset, style, weight }) => ({
    src: asset, style: style === "italic" ? "italic" : "normal", weight,
  }));
}
