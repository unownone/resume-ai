import { pinnedGoogleFaces } from "../packages/fonts/pinned.ts";
import { getGoogleFont, isBundledFont, safeGoogleFontSource } from "../packages/fonts/catalog.ts";

import type { GoogleFontFace } from "../packages/fonts/catalog.ts";

const maxCss = 96_000;
const provider = "https://fonts.googleapis.com/css2";
export function googleFontCssUrl(family: string): URL {
  const entry = getGoogleFont(family);
  if (!entry || entry.historicalVersion || isBundledFont(family)) throw new Error("Remote Google font not found.");
  const italic = entry.variants.some((variant) => variant.endsWith("i"));
  const variants = entry.variants.map((variant) =>
    italic ? (variant.endsWith("i") ? "1," : "0,") + Number.parseInt(variant, 10) : variant,
  ).sort();
  const url = new URL(provider);
  url.searchParams.set("family", family + ":" + (italic ? "ital," : "") + "wght@" + variants.join(";"));
  return url;
}

export function parseGoogleFontCss(css: string, family: string): GoogleFontFace[] {
  const entry = getGoogleFont(family);
  if (!entry || entry.historicalVersion || css.length > maxCss) return [];
  const matches = [...css.matchAll(/@font-face\s*\{([^{}]+)\}/gu)];
  const faces = new Map<string, GoogleFontFace>();
  for (const [, rule] of matches) {
    const name = rule.match(/\bfont-family:\s*['"]([^'"]+)['"]\s*;/u)?.[1];
    const style = rule.match(/\bfont-style:\s*(normal|italic)\s*;/u)?.[1];
    const weight = Number(rule.match(/\bfont-weight:\s*([1-9]00)\s*;/u)?.[1]);
    const src = rule.match(/\bsrc:\s*url\(['"]?(https:\/\/[^\s)'"]+)['"]?\)\s*format\(['"](?:truetype|woff)['"]\)/u)?.[1];
    if (name !== family || !safeGoogleFontSource(src) || (style !== "normal" && style !== "italic") ||
        // The same whole static font must work in both browser and PDF.
        /\bunicode-range:/u.test(rule)) continue;
    const key = String(weight) + (style === "italic" ? "i" : "");
    if (entry.variants.includes(key)) faces.set(key, { style, weight, src });
  }
  return [...faces.values()].sort((a, b) => a.weight - b.weight || a.style.localeCompare(b.style));
}

async function readBounded(response: Response) {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0, text = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if ((bytes += value.byteLength) > maxCss) {
      await reader.cancel();
      throw new Error("Oversized Google Fonts response");
    }
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}

export async function serveGoogleFont(request: Request, fetchUpstream: typeof fetch = fetch): Promise<Response> {
  if (request.method !== "GET") return new Response(null, { status: 405, headers: { Allow: "GET" } });
  const params = new URL(request.url).searchParams;
  const family = params.get("family");
  if (!family || params.size !== 1 || !getGoogleFont(family) || isBundledFont(family))
    return Response.json({ error: "Google font not found." }, { status: 404 });
  const pinned = pinnedGoogleFaces(family);
  if (pinned.length) return Response.json({ faces: pinned }, { headers: { "Cache-Control": "public, max-age=86400" } });
  try {
    // A fixed non-browser UA asks Google for full static TrueType faces, not
    // per-script WOFF2 subsets or variable fonts unsupported by React PDF.
    const upstream = await fetchUpstream(googleFontCssUrl(family), {
      headers: { "User-Agent": "ResumeAI/1.0", Accept: "text/css" },
      signal: AbortSignal.timeout(8000), redirect: "error",
    });
    if (!upstream.ok) throw new Error("Upstream rejected font");
    const faces = parseGoogleFontCss(await readBounded(upstream), family);
    if (!faces.length) throw new Error("No supported static Google font files");
    return Response.json({ faces }, { headers: { "Cache-Control": "public, max-age=86400" } });
  } catch {
    return Response.json({ error: "The selected Google font is unavailable." }, {
      status: 502, headers: { "Cache-Control": "no-store" },
    });
  }
}
