import {historicalRegularBulletAdvanceEm} from "../packages/fonts/historical.ts";
import type {TexItemizeMarkerMeasure,TexItemizeProposal} from "./tex-itemize-review.ts";
export type TexBlockMarkerMeasure=Omit<TexItemizeMarkerMeasure,"listId">;
/** Actual ordinary pseudo-element marker from the selected loaded static face.
 * Require an independently measured detached same-style glyph and agreement
 * with the real pseudo-element box. No guessed bullet width or new layout. */
export function measureTexMarker(block:HTMLElement):TexBlockMarkerMeasure|undefined{
 if(!block.classList.contains("sheet-bullet")||block.closest("[data-layout]")||block.dataset.marker!=="•")return;
 const css=getComputedStyle(block,"::before"),size=parseFloat(css.fontSize),weight=parseFloat(css.fontWeight),width=parseFloat(css.width),point=.75;
 if(!Number.isFinite(size)||size<=0||weight!==400||css.fontStyle!=="normal"||css.textTransform!=="none"||!Number.isFinite(width)||width<=0||
  !["normal","0px"].includes(css.letterSpacing)||!["normal","0px"].includes(css.wordSpacing))return;
 const family=css.fontFamily.split(",")[0].trim().replace(/^["']|["']$/gu,"");
 // The selected local static Latin faces contain the regular bullet. Unknown
 // remote/synthetic families remain unproved rather than measuring fallback.
 const historicalAdvance=family.endsWith(" Resume")?historicalRegularBulletAdvanceEm(family.slice(0,-7)):undefined;
 if(!["Inter Resume","Instrument Sans Resume","Source Serif 4 Resume","Noto Sans Resume","Space Grotesk Resume","Raleway Resume"].includes(family)&&historicalAdvance===undefined)return;
 if(![...document.fonts].some(f=>f.status==="loaded"&&f.family.replace(/^["']|["']$/gu,"")===family&&f.weight==="400"&&(f.style||"normal")==="normal")||
  !document.fonts.check(`400 ${size}px "${family}"`,"•"))return;
 const probe=document.createElement("span");
 Object.assign(probe.style,{position:"fixed",top:"0",left:"0",visibility:"hidden",pointerEvents:"none",display:"inline-block",whiteSpace:"pre",
  fontFamily:css.fontFamily,fontSize:css.fontSize,fontWeight:css.fontWeight,fontStyle:css.fontStyle,fontKerning:css.fontKerning,fontFeatureSettings:css.fontFeatureSettings,
  fontVariationSettings:css.fontVariationSettings,fontVariant:css.fontVariant,fontSynthesis:css.fontSynthesis,textRendering:css.textRendering,
  letterSpacing:css.letterSpacing,wordSpacing:css.wordSpacing,margin:"0",padding:"0",border:"0"});
 probe.textContent="•";document.body.append(probe);
 try{
  const measured=probe.getBoundingClientRect().width*point;
  if(!Number.isFinite(measured)||measured<=0||Math.abs(measured-width*point)>.025||historicalAdvance!==undefined&&Math.abs(measured-historicalAdvance*size*point)>.05)return;
  return {font:family.slice(0,-7),sizePt:Math.round(size*point*10000)/10000,weight,italic:false,glyph:"•",widthPt:measured};
 }finally{probe.remove();}
}
/** Every exact list block must supply the same actual marker witness. */
export function collectTexMarkerMeasurements(proposals:readonly TexItemizeProposal[],metrics:readonly {id:string;markerGlyph?:TexBlockMarkerMeasure}[]):TexItemizeMarkerMeasure[]{
 return proposals.flatMap(p=>{
  const rows=p.blockIds.map(id=>metrics.filter(m=>m.id===id));
  if(rows.some(r=>r.length!==1||!r[0].markerGlyph))return [];
  const m=rows[0]?.[0]?.markerGlyph;if(!m||rows.some(r=>JSON.stringify(r[0].markerGlyph)!==JSON.stringify(m)))return [];
  return [{listId:p.listId,...m}];
 });
}
