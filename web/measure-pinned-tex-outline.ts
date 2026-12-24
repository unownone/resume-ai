import manifest from "../packages/fonts/pinned.json" with {type:"json"};
import portable from "../packages/fonts/portable-bundled.json" with {type:"json"};
import {exactBundledPdfFace,exactPdfFaceCoversText} from "./pdf-font-review.ts";
export type PinnedOutlineInk={text:string;sizePt:number;face:{font:string;weight:number;italic:boolean};ascentPt:number;descentPt:number;assetSha256:string};
type Face= {font:string;weight:number;italic:boolean};
type Asset={asset:string;sha256:string;style:string;weight:number};
const assets:Record<string,readonly Asset[]>={...manifest,Inter:portable.Inter.faces,Raleway:portable.Raleway.faces};
const finite=(v:number,lo:number,hi:number)=>Number.isFinite(v)&&v>=lo&&v<=hi;
/** Recover an unhinted glyph-box witness from a known integrity-pinned
 * static face used by the already-reviewed editor. Never inspect embedded
 * user font data, fetch arbitrary URLs, or assume matching family names
 * imply the source has the same font version. This is the actual adopted
 * face's nominal TeX glyph geometry, not a raster-fit result. */
export async function measurePinnedTexOutline(text:string,face:Face,sizePt:number,fetcher:typeof fetch=fetch):Promise<PinnedOutlineInk|undefined>{
 if(!/^[A-Za-z0-9][A-Za-z0-9 .,:;!?()/'&+\-–—]{0,199}$/u.test(text)||text!==text.trim()||!finite(sizePt,6,60)||!exactPdfFaceCoversText(face,text))return;
 const choices=assets[face.font]?.filter(f=>f.weight===face.weight&&f.style===(face.italic?"italic":"normal"));
 if(choices?.length!==1)return;
 const source=choices[0];
 if(!/^\/fonts\/(?:pinned|portable)\/[a-z0-9-]+\.woff$/u.test(source.asset)||!/^[a-f0-9]{64}$/u.test(source.sha256))return;
 try{
  const response=await fetcher(source.asset,{signal:AbortSignal.timeout(10000)});if(!response.ok)return;
  const sizeHint=response.headers.get("content-length");if(sizeHint&&Number(sizeHint)>2_000_000)return;
  const buffer=await response.arrayBuffer();if(buffer.byteLength<44||buffer.byteLength>2_000_000)return;
  const digest=[...new Uint8Array(await crypto.subtle.digest("SHA-256",buffer))].map(x=>x.toString(16).padStart(2,"0")).join("");
  if(digest!==source.sha256)return;
  const {create}=await import("fontkit"),font=create(new Uint8Array(buffer));
  if(!("layout" in font)||!font.postscriptName||!finite(font.unitsPerEm,16,16384)||!exactBundledPdfFace(font.postscriptName))return;
  const exact=exactBundledPdfFace(font.postscriptName)!;
  if(exact.font!==face.font||exact.weight!==face.weight||exact.italic!==face.italic)return;
  const chars=[...text].map(c=>c.codePointAt(0)!);
  if(chars.some(cp=>!font.hasGlyphForCodePoint(cp)))return;
  const run=font.layout(text,undefined,"latn",null,"ltr");
  // No shaping-dependent substitutions or vertically contextual positioning
  // are admitted without a render-engine equivalence proof. Glyph ink is
  // read in original design units, not a rounded Canvas pixel box.
  if(run.glyphs.length!==chars.length||run.positions.length!==chars.length||run.glyphs.some((g,i)=>g.id!==font.glyphForCodePoint(chars[i]).id)||
     run.positions.some(p=>p.yAdvance!==0||p.yOffset!==0))return;
  const ascent=run.bbox.maxY*sizePt/font.unitsPerEm,descent=Math.max(0,-run.bbox.minY*sizePt/font.unitsPerEm);
  if(!finite(ascent,.01,sizePt*1.5)||!finite(descent,0,sizePt))return;
  return {text,sizePt,face,ascentPt:ascent,descentPt:descent,assetSha256:source.sha256};
 }catch{return;}
}
