import {historicalPortableFamilies} from "./historical.ts";
import manifest from "./pinned.json" with { type: "json" };
import portableBundled from "./portable-bundled.json" with { type: "json" };
import type { GoogleFontFace } from "./catalog.ts";

export function pinnedGoogleFaces(family: string): GoogleFontFace[] {
  const historical=historicalPortableFamilies[family];
  if(historical)return historical.faces.map(({asset,style,weight})=>({src:asset,style,weight}));
  const faces = Object.hasOwn(manifest, family) ? manifest[family as keyof typeof manifest] :
    Object.hasOwn(portableBundled, family) ? portableBundled[family as keyof typeof portableBundled].faces : [];
  return faces.map(({ asset, style, weight }) => ({
    src: asset, style: style === "italic" ? "italic" : "normal", weight,
  }));
}
