import {exactPdfFaceCoversText} from "./pdf-font-review.ts";
import {historicalPortableFamilies} from "../packages/fonts/historical.ts";
type InkFace={font:string;weight:number;italic:boolean};
export type InlineBodyInk={text:string;face:InkFace;sizePt:number;baselines:number[];lineMembership:string[];ascentPt:number;descentPt:number};
const allowed=(f:string)=>["Inter","Instrument Sans","Source Serif 4","Noto Sans","Space Grotesk","Raleway"].includes(f)||Object.hasOwn(historicalPortableFamilies,f);
export function loadedInlineInkFace(css:CSSStyleDeclaration,text:string):InkFace|undefined{
 const family=css.fontFamily.split(",")[0].trim().replace(/^["']|["']$/gu,""),font=family.endsWith(" Resume")?family.slice(0,-7):"",weight=Number(css.fontWeight),size=parseFloat(css.fontSize);
 const face={font,weight,italic:css.fontStyle==="italic"};
 if(!allowed(font)||!Number.isFinite(weight)||!Number.isFinite(size)||size<=0||!["normal","italic"].includes(css.fontStyle)||css.textTransform!=="none"||
    !exactPdfFaceCoversText(face,text)||![...document.fonts].some(f=>f.status==="loaded"&&f.family.replace(/^["']|["']$/gu,"")===family&&f.weight===String(weight)&&(f.style||"normal")===css.fontStyle)||
    !document.fonts.check(`${css.fontStyle} ${weight} ${size}px "${family}"`,text))return;
 return face;
}
/** Same physical body font and actual range line centers, independently
 * anchored by first/last zero-size baseline markers from Preview. Mixed
 * heading glyphs are excluded from prose range measurements. */
export function measureInlineBodyInk(body:HTMLElement,firstBaseline:number,lastBaseline:number):InlineBodyInk|undefined{
 const text=body.textContent??"",walker=document.createTreeWalker(body,NodeFilter.SHOW_TEXT),leaves:Text[]=[];
 while(walker.nextNode()){const t=walker.currentNode as Text;if(t.data.trim()&&t.parentElement)leaves.push(t);}
 if(!leaves.length||leaves.length>128||text.length>6000||body.querySelector("[data-inline-space]"))return;
 const style=getComputedStyle(leaves[0].parentElement!),face=loadedInlineInkFace(style,text),size=parseFloat(style.fontSize),ctx=document.createElement("canvas").getContext("2d");
 if(!face||!ctx||!Number.isFinite(firstBaseline)||!Number.isFinite(lastBaseline))return;
 ctx.font=`${style.fontStyle} ${face.weight} ${size}px ${style.fontFamily}`;
 const centers:number[]=[];let ascent=0,descent=0,height:number|undefined;
 for(const t of leaves){
  const css=getComputedStyle(t.parentElement!);
  if(["fontFamily","fontSize","fontWeight","fontStyle","fontFeatureSettings","fontVariationSettings","fontVariant","textTransform"].some(k=>css[k as keyof CSSStyleDeclaration]!==style[k as keyof CSSStyleDeclaration]))return;
  const r=document.createRange();r.selectNodeContents(t);const rects=[...r.getClientRects()];
  if(!rects.length)return;
  for(const b of rects){if(b.width<=0||b.height<=0||!Number.isFinite(b.top))return;
   if(height!==undefined&&Math.abs(b.height-height)>.05)return;height=b.height;
   const center=(b.top+b.bottom)*.375;
   if(!centers.some(y=>Math.abs(y-center)<.02))centers.push(center);
  }
  const ink=ctx.measureText(t.data);if(!Number.isFinite(ink.actualBoundingBoxAscent)||!Number.isFinite(ink.actualBoundingBoxDescent))return;
  ascent=Math.max(ascent,ink.actualBoundingBoxAscent*.75);descent=Math.max(descent,ink.actualBoundingBoxDescent*.75);
 }
 if(centers.length<3||centers.length>40||centers.some((y,i)=>i>0&&y<=centers[i-1]))return;
 const lineMembership=centers.map(()=>"");
 for(const t of leaves){
  let offset=0;for(const character of t.data){const start=offset;offset+=character.length;if(!/\S/u.test(character))continue;
   const r=document.createRange();r.setStart(t,start);r.setEnd(t,offset);const rects=[...r.getClientRects()];
   if(rects.length!==1||rects[0].height<=0)return;
   const center=(rects[0].top+rects[0].bottom)*.375,l=centers.findIndex(y=>Math.abs(y-center)<.02);if(l<0)return;
   lineMembership[l]+=character;
  }
 }
 if(lineMembership.some(t=>!t)||lineMembership.join("")!==text.replace(/\s/gu,""))return;
 const baselines=centers.map(y=>lastBaseline+y-centers.at(-1)!);
 if(Math.abs(baselines[0]-firstBaseline)>.05||ascent<=0||descent<0)return;
 return {text,face,sizePt:size*.75,baselines,lineMembership,ascentPt:ascent,descentPt:descent};
}
