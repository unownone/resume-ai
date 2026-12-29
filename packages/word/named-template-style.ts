import {layouts} from "../templates/index.ts";
import type {ResumeDesign} from "../domain/types.ts";

/**
 * The first named-template fidelity lane is deliberately limited to ordinary
 * foreground styles without a dark panel/banner, logo, or portrait geometry.
 * Imported/reviewed flow evidence must never enter this path.
 */
export function hasNativeNamedTemplateStyle(design:Partial<ResumeDesign>):boolean{
  if(!design.layout||!Object.hasOwn(layouts,design.layout)||
    design.flowPlan||design.nativeDisplayBaselines||design.nativeAdvanceWitnesses||
    design.nativeMixedBaselines||design.nativePitchWitness||design.nativeAuthoredRegions||
    design.nativePdfAdjacent||design.nativeStyledBlanks)return false;
  return ["single","double","ivy","classic","timeline"].includes(layouts[design.layout].family);
}

type NativeFace={family:string;bold:boolean;weight:number};
// Exact bundled static faces loaded by web/resume-fonts.ts / .css. These
// family names are the fonts' native family IDs, not synthetic new aliases.
const weights:Readonly<Record<string,readonly number[]>>={
  "Instrument Sans":[400,500,600,700],
  "Inter":[100,200,300,400,500,600,700,800,900],
  "Source Serif 4":[200,300,400,500,600,700,800,900],
};
const suffix:Readonly<Record<number,string>>={
  100:"Thin",200:"ExtraLight",300:"Light",500:"Medium",600:"SemiBold",
  800:"ExtraBold",900:"Black",
};
/** CSS font-weight matching, for the named template's bundled static faces.
 * 400..500 searches upward through 500 first; outside it searches in the
 * specified direction before crossing the requested weight. OOXML's bold
 * switch alone cannot address an installed Medium or ExtraBold face.
 */
export function nativeBundledTemplateFace(family:string,requested:number):NativeFace|undefined{
  if(!Object.hasOwn(weights,family)||!Number.isFinite(requested)||requested<100||requested>900)return;
  const available=weights[family];
  const ascending=available.filter(w=>w>=requested);
  const descending=available.filter(w=>w<requested).reverse();
  const order=available.includes(requested)?[requested]:requested>=400&&requested<=500
    ? [...ascending.filter(w=>w<=500),...descending,...ascending.filter(w=>w>500)]
    : requested<400?[...descending,...ascending]:[...ascending,...descending];
  const weight=order[0];
  return {family:suffix[weight]?family+" "+suffix[weight]:family,bold:weight===700,weight};
}
