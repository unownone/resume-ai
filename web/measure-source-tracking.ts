import type { SourceTrackingMetric } from "./pdf-source-tracking-review.ts";

/** Measure one actual unscaled plain heading text node with the approved
 * loaded static Resume face. The no-tracking clone is temporary and uses
 * the same computed font, spacing, shaping and rendering tokens. */
export function measureSourceTrackingOfBlock(block:HTMLElement):SourceTrackingMetric|undefined{
 if(!block.classList.contains("sheet-header")&&!block.classList.contains("sheet-section"))return;
 if(block.closest("[data-layout]")||block.querySelector("a,.sheet-dates,.sheet-trailing-detail"))return;
 const id=block.dataset.blockId;if(!id)return;
 const walker=document.createTreeWalker(block,NodeFilter.SHOW_TEXT);const nodes:Text[]=[];
 while(walker.nextNode())if(walker.currentNode.textContent?.trim())nodes.push(walker.currentNode as Text);
 if(nodes.length!==1)return;
 const node=nodes[0],text=node.textContent??"",parent=node.parentElement;
 if(!parent||!text||text!==text.trim()||block.textContent?.trim()!==text||/[\t\r\n]/u.test(text))return;
 const css=getComputedStyle(parent),px=parseFloat(css.fontSize),weight=parseFloat(css.fontWeight),tracking=parseFloat(css.letterSpacing);
 const italic=css.fontStyle==="italic";
 if(![px,weight,tracking].every(Number.isFinite)||px<=0||tracking>=0||
   !["normal","italic"].includes(css.fontStyle)||css.textTransform!=="none"||
   !(css.wordSpacing==="normal"||parseFloat(css.wordSpacing)===0))return;
 const family=css.fontFamily.split(",")[0].trim().replace(/^["']|["']$/g,"");
 if(!family.endsWith(" Resume"))return;
 const font=family.slice(0,-7);
 // Matching loaded static face, not a fallback or variable/synthetic style.
 const loaded=[...document.fonts].some(f=>f.status==="loaded"&&f.family.replace(/^["']|["']$/g,"")===family&&
   f.weight===String(weight)&&(f.style||"normal")===css.fontStyle);
 if(!loaded||!document.fonts.check(`${css.fontStyle} ${weight} ${px}px "${family}"`,text))return;
 const range=document.createRange();range.selectNodeContents(node);
 if(range.getClientRects().length!==1)return;
 const rendered=range.getBoundingClientRect().width;
 const clone=document.createElement("span");
 Object.assign(clone.style,{position:"fixed",left:"0",top:"0",display:"inline-block",visibility:"hidden",whiteSpace:"pre",pointerEvents:"none",
  fontFamily:css.fontFamily,fontSize:css.fontSize,fontWeight:css.fontWeight,fontStyle:css.fontStyle,
  fontKerning:css.fontKerning,fontFeatureSettings:css.fontFeatureSettings,fontVariationSettings:css.fontVariationSettings,
  fontVariant:css.fontVariant,fontSynthesis:css.fontSynthesis,textRendering:css.textRendering,
  textTransform:css.textTransform,wordSpacing:css.wordSpacing,letterSpacing:"0px",padding:"0",margin:"0",border:"0"});
 clone.textContent=text;
 document.body.append(clone);
 try{
  range.selectNodeContents(clone);
  if(range.getClientRects().length!==1)return;
  const natural=range.getBoundingClientRect().width;
  if(![natural,rendered].every(Number.isFinite)||natural<=0||rendered<=0)return;
  return {id,text,font,sizePt:px*.75,weight,italic,naturalWidthPt:natural*.75,renderedWidthPt:rendered*.75,trackingPt:tracking*.75,loadedFace:true,singleLine:true};
 }finally{clone.remove();}
}
