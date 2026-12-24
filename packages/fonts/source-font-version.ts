import registry from "./source-font-versions.json" with {type:"json"};
export type PdfFontVersionEvidence={version:string;headRevisionFixed:number;evidence:"converted-sfnt-name-head"};
export type PdfGlyphWidthEvidence={unicode:string;widthEm:number};
export type SourceFontFaceVersion=Omit<(typeof registry.records)[number],"widths"> & {widths:Readonly<Record<string,number|undefined>>};
export type SourceFontVersionProposal={fontFamily:string;versionId:string;weight:number;style:"normal"|"italic";postScript:string;sha256:string;matchedGlyphs:number;distinguishingGlyphs:number;basis:"corroborated-version-and-advances"|"unique-known-advance-signature";requiresReview:true};
/** Identify an independently registered *candidate version* from local PDF
 * metadata and bounded normalized glyph advances. This is not a claim that
 * the embedded subset bytes equal the original, nor consent to replace the
 * user's current choice. Unknown or indistinguishable versions stay unset.
 * Neither source font bytes nor source text is returned or retained. */
export function proposeSourceFontVersion(sourceName:unknown,version:PdfFontVersionEvidence|undefined,glyphs:readonly PdfGlyphWidthEvidence[],faces:readonly SourceFontFaceVersion[]=registry.records):SourceFontVersionProposal|undefined {
 if(typeof sourceName!=="string"||sourceName.length<1||sourceName.length>150||!/^[A-Za-z0-9+_. -]+$/u.test(sourceName)||!Array.isArray(glyphs)||glyphs.length<8||glyphs.length>20000||faces.length<1||faces.length>200)return;
 const name=sourceName.replace(/^[A-Z]{6}\+/u,"");
 const related=faces.filter(f=>f.postScript===name||f.fullName===name);
 if(!related.length||related.some(f=>f.unitsPerEm!==1000||!["normal","italic"].includes(f.style)||!Number.isFinite(f.headRevisionFixed)))return;
 if(version&&(!/^[1-9]\d{0,2}\.\d{1,6}$/u.test(version.version)||version.evidence!=="converted-sfnt-name-head"||!Number.isInteger(version.headRevisionFixed)||Math.abs(Number(version.version)-version.headRevisionFixed/65536)>1/65536))return;
 const near=(a:number,b:number)=>Math.abs(a-b)<=.00025;
 const observed=new Map<number,number>();
 for(const g of glyphs){
  if(!g||typeof g.unicode!=="string"||typeof g.widthEm!=="number"||!Number.isFinite(g.widthEm)||g.widthEm<0||g.widthEm>3)return;
  const cps=[...g.unicode];if(cps.length!==1)continue; // Ligatures do not have a single cmap advance.
  const cp=cps[0].codePointAt(0)!;
  if(cp<32||cp>591||!related.some(f=>f.widths[String(cp)]!==undefined))continue;
  const prior=observed.get(cp);
  if(prior!==undefined&&!near(prior,g.widthEm))return; // Inconsistent source glyph resource.
  observed.set(cp,g.widthEm);
 }
 if(observed.size<8)return;
 const matches=(f:SourceFontFaceVersion)=>[...observed].every(([cp,width])=>{const advance=f.widths[String(cp)];return advance!==undefined&&near(width,advance/f.unitsPerEm);});
 const candidates=related.filter(matches).filter(f=>!version||f.version===version.version&&f.headRevisionFixed===version.headRevisionFixed);
 if(candidates.length!==1)return;
 const match=candidates[0],others=related.filter(f=>f!==match);
 const distances=others.map(f=>[...observed].filter(([cp,width])=>{const advance=f.widths[String(cp)];return advance!==undefined&&!near(width,advance/f.unitsPerEm);}).length);
 const distinguishing=distances.length?Math.min(...distances):0;
 if(!version&&(!others.length||distinguishing<3))return;
 return {fontFamily:match.fontFamily,versionId:match.versionId,weight:match.weight,style:match.style as "normal"|"italic",postScript:match.postScript,sha256:match.sha256,matchedGlyphs:observed.size,distinguishingGlyphs:distinguishing,basis:version?"corroborated-version-and-advances":"unique-known-advance-signature",requiresReview:true};
}
export function sourceFontVersionCandidates(){return registry.records.map(({widths,...entry})=>entry);}
