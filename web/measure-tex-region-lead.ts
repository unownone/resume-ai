import { exactPdfFaceCoversText } from "./pdf-font-review.ts";
export type TexRegionLeadInk={text:string;sizePt:number;descentPt:number;ascentPt?:number;face:{font:string;weight:number;italic:boolean}};
/** A single visibly unwrapped lead paragraph using one independently loaded
 * static face, including linked runs or literal horizontal-space spans.
 * Never infer depth from CSS line height or requested (possibly fallback) font. */
export function measureTexRegionLeadInk(block:HTMLElement,verifiedMainRegion=false):TexRegionLeadInk|undefined{
 if((!verifiedMainRegion&&!block.closest(".sheet-top"))||block.querySelector(".sheet-dates,.sheet-trailing-detail,.sheet-marker,[data-inline-heading-id]"))return;
 const walker=document.createTreeWalker(block,NodeFilter.SHOW_TEXT),leaves:Text[]=[];
 while(walker.nextNode()){const leaf=walker.currentNode as Text;if(leaf.textContent?.trim()&&leaf.parentElement)leaves.push(leaf);}
 if(!leaves.length||leaves.length>128)return;
 const style=getComputedStyle(leaves[0].parentElement!),size=parseFloat(style.fontSize),weight=parseFloat(style.fontWeight);
 const family=style.fontFamily.split(",")[0].trim().replace(/^["']|["']$/gu,""),font=family.endsWith(" Resume")?family.slice(0,-7):"";
 if(!font||!Number.isFinite(size)||size<=0||!Number.isFinite(weight)||!["normal","italic"].includes(style.fontStyle)||style.textTransform!=="none")return;
 const face={font,weight,italic:style.fontStyle==="italic"},text=block.textContent??"";
 if(!text.trim()||!exactPdfFaceCoversText(face,text)||![...document.fonts].some(f=>f.status==="loaded"&&f.family.replace(/^["']|["']$/gu,"")===family&&f.weight===String(weight)&&(f.style||"normal")===style.fontStyle)||!document.fonts.check(`${style.fontStyle} ${weight} ${size}px "${family}"`,text))return;
 const ctx=document.createElement("canvas").getContext("2d");if(!ctx)return;
 ctx.font=`${style.fontStyle} ${weight} ${size}px ${style.fontFamily}`;
 let y:number|undefined,descent=0,ascent=0;
 for(const leaf of leaves){
  const computed=getComputedStyle(leaf.parentElement!);
  if(["fontFamily","fontSize","fontWeight","fontStyle","textTransform","fontFeatureSettings","fontVariationSettings","fontVariant"].some(key=>computed[key as keyof CSSStyleDeclaration]!==style[key as keyof CSSStyleDeclaration]))return;
  const range=document.createRange();range.selectNodeContents(leaf);
  const rects=range.getClientRects();if(rects.length!==1||rects[0].height<=0||rects[0].width<=0)return;
  if(y!==undefined&&Math.abs(y-rects[0].top)>.1)return;y=rects[0].top;
  const ink=ctx.measureText(leaf.textContent??"");if(!Number.isFinite(ink.actualBoundingBoxDescent)||!Number.isFinite(ink.actualBoundingBoxAscent))return;
  descent=Math.max(descent,ink.actualBoundingBoxDescent*.75);ascent=Math.max(ascent,ink.actualBoundingBoxAscent*.75);
 }
 return {text,sizePt:size*.75,descentPt:descent,ascentPt:ascent,face};
}
