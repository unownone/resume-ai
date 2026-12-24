import {historicalPortableFamilies} from "../packages/fonts/historical.ts";
import {exactBundledPdfFace,type PdfFontEvidence} from "./pdf-font-review.ts";
import {validatePdfFontResourceEvidence} from "./pdf-font-version.ts";
import {loadNativeAdvanceFace,nativeAdvanceFaceAsset,nativeAdvanceVersion,corroborateNativeAdvanceGlyphs} from "../packages/word/native-advance.ts";
export type PinnedHistoricalWordShape={text:string;face:{font:string;weight:number;italic:boolean};sizePt:number;assetSha256:string;versionProof?:{resourceKey:string;version:string;glyphWidths:{unicode:string;widthEm:number}[]};words:{start:number;end:number;text:string;widthPt:number}[]};
/** Independently measure the exact licensed historical static face adopted
 * by the editor. Only simple, unsubstituted Latin glyph runs qualify; never
 * load arbitrary user font binaries or infer a source version by name. */
export async function measurePinnedHistoricalWords(text:string,face:PinnedHistoricalWordShape["face"],sizePt:number,fetcher:typeof fetch=fetch):Promise<PinnedHistoricalWordShape|undefined>{
 if(!/^[\x21-\x7e]+(?: [\x21-\x7e]+){3,30}$/u.test(text)||text.length>500||!Number.isFinite(sizePt)||sizePt<6||sizePt>24)return;
 const family=historicalPortableFamilies[face.font],choices=family?.faces.filter(f=>f.weight===face.weight&&f.style===(face.italic?"italic":"normal"));if(choices?.length!==1)return;
 const chosen=choices[0];if(!/^\/fonts\/historical\/[a-z0-9-]+\.ttf$/u.test(chosen.asset)||!/^[a-f0-9]{64}$/u.test(chosen.sha256))return;
 try{
  const response=await fetcher(chosen.asset,{signal:AbortSignal.timeout(10000)});if(!response.ok)return;
  const hint=response.headers.get("content-length");if(hint&&Number(hint)>2_000_000)return;
  const buffer=await response.arrayBuffer();if(buffer.byteLength<44||buffer.byteLength>2_000_000)return;
  const digest=[...new Uint8Array(await crypto.subtle.digest("SHA-256",buffer))].map(x=>x.toString(16).padStart(2,"0")).join("");
  if(digest!==chosen.sha256)return;
  const {create}=await import("fontkit"),font=create(new Uint8Array(buffer));if(!("layout" in font)||!font.postscriptName||!Number.isFinite(font.unitsPerEm)||font.unitsPerEm<16||font.unitsPerEm>16384)return;
  const exact=exactBundledPdfFace(font.postscriptName);if(!exact||exact.font!==family!.fontFamily||exact.weight!==face.weight||exact.italic!==face.italic)return;
  const words: PinnedHistoricalWordShape["words"]=[];
  for(const word of text.matchAll(/\S+/gu)){
   const cp=[...word[0]].map(c=>c.codePointAt(0)!);if(cp.some(c=>!font.hasGlyphForCodePoint(c)))return;
   const run=font.layout(word[0],undefined,"latn",null,"ltr");
   if(run.glyphs.length!==cp.length||run.positions.length!==cp.length||run.glyphs.some((g,i)=>g.id!==font.glyphForCodePoint(cp[i]).id)||
     run.positions.some(p=>!Number.isFinite(p.xAdvance)||p.xAdvance<=0||p.yAdvance!==0||p.yOffset!==0))return;
   const widthPt=run.positions.reduce((a,p)=>a+p.xAdvance,0)*sizePt/font.unitsPerEm;if(!Number.isFinite(widthPt)||widthPt<.1||widthPt>1000)return;
   words.push({start:word.index,end:word.index+word[0].length,text:word[0],widthPt});
  }
  return {text,face,sizePt,assetSha256:chosen.sha256,words};
 }catch{return;}
}

/** Current bundled static fonts get the same independent outline/edge
 * safeguard only when this exact source row and resource prove the loaded
 * version and all distinct lexical glyph advances. Name match alone is not
 * enough. No source font bytes are retained or transferred. */
export function canonicalWideResource(source:PdfFontEvidence,sourceId:string,face:PinnedHistoricalWordShape["face"]){
 if(historicalPortableFamilies[face.font]||!(face.weight===400||face.weight===700))return;
 const row=source.evidence.rows.find(r=>r.sourceId===sourceId),key=source.visualEvidence?.rowFontResources?.[sourceId],resource=key&&source.visualEvidence?.fontResources?.[key];
 const observed=source.observedFaceNames?.[sourceId]??row?.observedFont;
 if(!row||!key||!validatePdfFontResourceEvidence(resource)||!resource.version||resource.page!==row.page||key!==resource.page+":"+resource.resourceId||
    !observed||JSON.stringify(exactBundledPdfFace(observed))!==JSON.stringify(face)||
    JSON.stringify(exactBundledPdfFace(resource.faceName))!==JSON.stringify(face))return;
 const chosen=nativeAdvanceFaceAsset({family:face.font,weight:face.weight,italic:face.italic});
 return chosen?{key,resource,chosen}:undefined;
}
export async function measurePinnedVersionedWords(source:PdfFontEvidence,sourceId:string,text:string,face:PinnedHistoricalWordShape["face"],sizePt:number,fetcher:typeof fetch=fetch):Promise<PinnedHistoricalWordShape|undefined>{
 if(!/^[\x21-\x7e]+(?: [\x21-\x7e]+){3,30}$/u.test(text)||text.length>500||!Number.isFinite(sizePt)||sizePt<6||sizePt>24)return;
 const proof=canonicalWideResource(source,sourceId,face);if(!proof||!(face.weight===400||face.weight===700))return;
 const exact=await loadNativeAdvanceFace({family:face.font,weight:face.weight,italic:face.italic},fetcher),version=exact&&nativeAdvanceVersion(exact);
 if(!exact||!version||exact.identity.sha256!==proof.chosen.sha256||proof.resource.version!.version!==version||
    proof.resource.version!.headRevisionFixed!==Math.round(Number(version)*65536)||
    !corroborateNativeAdvanceGlyphs(exact,text,proof.resource.glyphWidths))return;
 const font=exact.font,expected=font.postscriptName&&exactBundledPdfFace(font.postscriptName);if(JSON.stringify(expected)!==JSON.stringify(face))return;
 const words:PinnedHistoricalWordShape["words"]=[];
 for(const word of text.matchAll(/\S+/gu)){
  const cp=[...word[0]].map(c=>c.codePointAt(0)!);if(cp.some(c=>!font.hasGlyphForCodePoint(c)))return;
  const run=font.layout(word[0],undefined,"latn",null,"ltr");
  if(run.glyphs.length!==cp.length||run.positions.length!==cp.length||run.glyphs.some((g,i)=>g.id!==font.glyphForCodePoint(cp[i]).id)||
    run.positions.some(p=>!Number.isFinite(p.xAdvance)||p.xAdvance<=0||p.yAdvance!==0||p.yOffset!==0))return;
  const widthPt=run.positions.reduce((a,p)=>a+p.xAdvance,0)*sizePt/font.unitsPerEm;if(!Number.isFinite(widthPt)||widthPt<.1||widthPt>1000)return;
  words.push({start:word.index,end:word.index+word[0].length,text:word[0],widthPt});
 }
 const glyphWidths=[...new Set([...text].filter(c=>/\S/u.test(c)))].sort().map(unicode=>({unicode,widthEm:font.glyphForCodePoint(unicode.codePointAt(0)!).advanceWidth/font.unitsPerEm}));
 return {text,face,sizePt,assetSha256:proof.chosen.sha256,versionProof:{resourceKey:proof.key,version,glyphWidths},words};
}
/** Validate that the locally measured version/width scalars still bind to the
 * same source resource in the review. This is not a source identity claim
 * from a font family name, even if the UI has selected that family. */
export function matchesCanonicalWideVersion(source:PdfFontEvidence,sourceId:string,shape:PinnedHistoricalWordShape){
 const proof=canonicalWideResource(source,sourceId,shape.face),version=shape.versionProof;
 if(!proof||!version||shape.assetSha256!==proof.chosen.sha256||version.resourceKey!==proof.key||
    version.version!==proof.resource.version!.version||proof.resource.version!.headRevisionFixed!==Math.round(Number(version.version)*65536))return false;
 const used=[...new Set([...shape.text].filter(c=>/\S/u.test(c)))].sort();
 if(used.length<8||version.glyphWidths.length!==used.length)return false;
 return used.every((c,i)=>{const m=version.glyphWidths[i],sourceWidth=proof.resource.glyphWidths.filter(g=>g.unicode===c);
  return m.unicode===c&&Number.isFinite(m.widthEm)&&m.widthEm>0&&sourceWidth.length===1&&Math.abs(m.widthEm-sourceWidth[0].widthEm)<=.002;});
}
