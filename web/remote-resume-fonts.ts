import {historicalPortableFamilies} from "../packages/fonts/historical.ts";
import { pinnedGoogleFaces } from "../packages/fonts/pinned.ts";
import { defaultFontName, getGoogleFont, isBundledFont, isResumeFont, safeGoogleFontSource } from "../packages/fonts/catalog.ts";
import type { GoogleFontFace } from "../packages/fonts/catalog.ts";
import { plainInlineText, richTextForNode } from "../packages/domain/rich-text.ts";
import { roleParts, supportsDateRow } from "../packages/domain/role-parts.ts";
import type { ResumeNode } from "../packages/domain/types.ts";

export type RemoteResumeFont = { name: string; faces: GoogleFontFace[] };
const fonts = new Map<string, Promise<RemoteResumeFont>>();
const colorSheets = new Map<string, Promise<void>>();

export function resumeCssFont(family: string): string {
  const name = isResumeFont(family) ? family : defaultFontName;
  const cssName = getGoogleFont(name)?.color ? name : name + " Resume";
  const families = name === "Inter" ? ['"Inter Resume"', '"Source Serif 4 Resume"']
    : name === "Source Serif 4" ? ['"' + cssName + '"', '"Inter Resume"']
      : ['"' + cssName + '"', '"Inter Resume"', '"Source Serif 4 Resume"'];
  return [...families, name === "Source Serif 4" ? "serif" : "sans-serif"].join(", ");
}

export function usedRemoteFamilies(family: string | undefined, nodes: readonly ResumeNode[], dateFont?: string, emphasisFont?: string): string[] {
  const names = new Set<string>();
  function add(name: unknown) {
    if (isResumeFont(name) && !isBundledFont(name)) names.add(name);
  }
  add(family);
  function visit(node: ResumeNode) {
    if (node.hidden) return;
    add(node.style?.font);
    add(node.typography?.font);
    if(node.trailingDetail?.text.trim())add(node.trailingDetail.typography?.font);
    if (emphasisFont && !names.has(emphasisFont) && richTextForNode(node).some(run => run.bold)) add(emphasisFont);
    if (dateFont && !names.has(dateFont) && supportsDateRow(node.type) && !node.trailingDetail?.text.trim()) {
      const runs = richTextForNode(node);
      const text = plainInlineText(runs);
      if (text.trim() && roleParts(text, runs, node.dates).dates.length) add(dateFont);
    }
    node.children?.forEach(visit);
  }
  nodes.forEach(visit);
  return [...names];
}

function isFace(input: unknown, family: string): input is GoogleFontFace {
  if (!input || typeof input !== "object") return false;
  const { style, weight, src } = input as Partial<GoogleFontFace>;
  const pinned=historicalPortableFamilies[family];
  if(pinned)return pinned.faces.some(face=>face.asset===src&&face.style===style&&face.weight===weight);
  return (style === "normal" || style === "italic") && typeof weight === "number" &&
    weight >= 100 && weight <= 900 && weight % 100 === 0 && (safeGoogleFontSource(src) ||
      pinnedGoogleFaces(family).some((face) => face.src === src && face.style === style && face.weight === weight));
}

export async function prepareRemoteFont(name: string): Promise<RemoteResumeFont> {
  if (!isResumeFont(name) || isBundledFont(name) || getGoogleFont(name)?.color)
    throw new Error("No static Google font available: " + name + ".");
  let pending = fonts.get(name);
  if (!pending) {
    pending = (async () => {
      const response = await fetch("/api/google-font?" + new URLSearchParams({ family: name }), {
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) throw new Error("Could not load " + name + ".");
      const { faces }: { faces?: unknown } = await response.json();
      if (!Array.isArray(faces) || !faces.length || faces.length > 18 || !faces.every((face) => isFace(face, name)))
        throw new Error("Could not load " + name + ".");
      // Historical versions share a verified original static binary between
      // browser and React-PDF. No arbitrary fonts, source font bytes or Google
      // fallback are permitted for an immutable historical asset key.
      const historical=historicalPortableFamilies[name];
      if(historical){
        if(faces.length!==historical.faces.length||new Set(faces.map(face=>face.style+":"+face.weight)).size!==historical.faces.length)throw Error("Historical font face set is incomplete.");
        const exact=await Promise.all(historical.faces.map(async face=>{
          const response=await fetch(face.asset,{signal:AbortSignal.timeout(10000),credentials:"same-origin"});
          if(!response.ok)throw Error("Could not load the historical font.");
          const size=response.headers.get("content-length");if(size&&Number(size)>2_000_000)throw Error("Historical font exceeds the asset budget.");
          if(!response.body)throw Error("Historical font response has no bytes.");
          const reader=response.body.getReader(),chunks:Uint8Array[]=[];let total=0;
          try{for(;;){const {done,value}=await reader.read();if(done)break;if(!value)continue;total+=value.byteLength;if(total>2_000_000)throw Error("Historical font exceeds the asset budget.");chunks.push(value);}}
          finally{await reader.cancel().catch(()=>{});}
          const joined=new Uint8Array(total);let offset=0;for(const chunk of chunks){joined.set(chunk,offset);offset+=chunk.byteLength;}
          const bytes=joined.buffer;
          if(bytes.byteLength<12||bytes.byteLength>2_000_000||new DataView(bytes).getUint32(0)!==0x00010000)throw Error("Invalid historical TrueType asset.");
          const sha=[...new Uint8Array(await crypto.subtle.digest("SHA-256",bytes))].map(x=>x.toString(16).padStart(2,"0")).join("");
          if(sha!==face.sha256)throw Error("Historical font integrity mismatch.");
          return {face,bytes};
        }));
        const prepared:GoogleFontFace[]=[],registered:FontFace[]=[];
        try{
          for(const {face,bytes} of exact){
            const src=URL.createObjectURL(new Blob([bytes],{type:"font/ttf"}));
            prepared.push({src,style:face.style,weight:face.weight});
            const loaded=new FontFace(name+" Resume",bytes,{style:face.style,weight:String(face.weight),display:"swap"});
            await loaded.load();registered.push(loaded);
          }
          registered.forEach(face=>document.fonts.add(face));
          return {name,faces:prepared};
        }catch(error){prepared.forEach(face=>URL.revokeObjectURL(face.src));throw error;}
      }
      for (const face of faces) if (face.src.startsWith("/")) face.src = new URL(face.src, location.origin).href;
      const upright = faces.filter((f) => f.style === "normal");
      const italic = faces.filter((f) => f.style === "italic");
      // If the family has only one style use it for both, with no browser-only
      // faux italic or fake weight, so PDF and preview use the same outlines.
      if (!upright.length) faces.push(...italic.map((f): GoogleFontFace => ({ ...f, style: "normal" })));
      if (!italic.length) faces.push(...upright.map((f): GoogleFontFace => ({ ...f, style: "italic" })));
      const registered = faces.map(({ src, style, weight }) => new FontFace(name + " Resume", "url(" + src + ")", {
        style, weight: String(weight), display: "swap",
      }));
      registered.forEach((face) => document.fonts.add(face));
      return { name, faces };
    })();
    fonts.set(name, pending);
    void pending.catch(() => { if (fonts.get(name) === pending) fonts.delete(name); });
  }
  return pending;
}

export function previewRemoteFont(name: string): Promise<void> {
  if (!getGoogleFont(name)?.color) return prepareRemoteFont(name).then(() => undefined);
  let pending = colorSheets.get(name);
  if (!pending) {
    pending = new Promise<void>((resolve, reject) => {
      const url = new URL("https://fonts.googleapis.com/css2");
      url.searchParams.set("family", name);
      url.searchParams.set("display", "swap");
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.referrerPolicy = "no-referrer";
      link.href = String(url);
      const fail = () => { clearTimeout(timer); link.remove(); reject(new Error("Could not load " + name + ".")); };
      const timer = setTimeout(fail, 8000);
      link.onload = () => { clearTimeout(timer); resolve(); };
      link.onerror = fail;
      document.head.append(link);
    });
    colorSheets.set(name, pending);
    void pending.catch(() => { if (colorSheets.get(name) === pending) colorSheets.delete(name); });
  }
  return pending;
}
