import {exactPdfFaceCoversText} from "./pdf-font-review.ts";
export type NativeAuthoredInkRun={part:"body"|"date"|"detail";text:string;face:{font:string;weight:number;italic:boolean};sizePt:number;ascentPt:number;descentPt:number;paint?:{color:string;underline:boolean;href?:string}};
/** Independently inspect each actual loaded static text face in a measured
 * source-authored row. Do not use its requested CSS family without checking
 * font loading and glyph coverage; no mutation or forced wrapping. */
export function measureNativeAuthoredInk(block:HTMLElement,verifyRightCell=false):NativeAuthoredInkRun[]|undefined{
 if(block.querySelector(".sheet-inline-heading,[data-inline-heading-id]")||!verifyRightCell&&block.querySelector(".sheet-trailing-detail"))return;
 const bodyTops:number[]=[],rightTops:number[]=[];
 const walker=document.createTreeWalker(block,NodeFilter.SHOW_TEXT),out:NativeAuthoredInkRun[]=[];
 const ctx=document.createElement("canvas").getContext("2d");if(!ctx)return;
 while(walker.nextNode()){
  const n=walker.currentNode as Text,p=n.parentElement,text=n.data;if(!p||!text.trim()||p.closest(".sheet-marker,[data-inline-space]"))continue;
  const css=getComputedStyle(p),family=css.fontFamily.split(",")[0].trim().replace(/^["']|["']$/gu,""),font=family.endsWith(" Resume")?family.slice(0,-7):"",weight=Number(css.fontWeight),size=Number.parseFloat(css.fontSize);
  const face={font,weight,italic:css.fontStyle==="italic"};
  if(!font||![400,700].includes(weight)||!Number.isFinite(size)||size<=0||css.direction!=="ltr"||css.textTransform!=="none"||!["normal","italic"].includes(css.fontStyle)||
    !exactPdfFaceCoversText(face,text)||![...document.fonts].some(f=>f.status==="loaded"&&f.family.replace(/^["']|["']$/gu,"")===family&&f.weight===String(weight)&&(f.style||"normal")===css.fontStyle)||
    !document.fonts.check(`${css.fontStyle} ${weight} ${size}px "${family}"`,text))return;
  const r=document.createRange();r.selectNodeContents(n);const rects=[...r.getClientRects()].filter(x=>x.width>0&&x.height>0);if(!rects.length)return;
  const part=p.closest(".sheet-dates")?"date":p.closest(".sheet-trailing-detail")?"detail":"body";
  (part==="body"?bodyTops:rightTops).push(...rects.map(x=>x.top));
  ctx.font=`${css.fontStyle} ${weight} ${size}px ${css.fontFamily}`;const ink=ctx.measureText(text);
  const ascentPt=ink.actualBoundingBoxAscent*.75,descentPt=ink.actualBoundingBoxDescent*.75;
  if(!Number.isFinite(ascentPt)||!Number.isFinite(descentPt)||ascentPt<=0||descentPt<0)return;
  // Decoration is propagated through nested inline ancestors; the direct
  // text leaf's computed textDecorationLine alone can miss an outer <u>.
  const color=css.color.match(/^rgb\((\d+), (\d+), (\d+)\)$/u);
  let underline=false,paintSafe=!!color;
  for(let a:HTMLElement|null=p;a;a=a.parentElement){
   const decoration=getComputedStyle(a),line=decoration.textDecorationLine;
   if(line!=="none"&&line!=="underline")paintSafe=false;
   if(line==="underline"){if(decoration.textDecorationStyle!=="solid"||decoration.textDecorationColor!==css.color)paintSafe=false;underline=true;}
   if(a===block)break;
  }
  const anchor=p.closest("a"),href=anchor?.getAttribute("href");
  if(anchor&&!href)paintSafe=false;
  const paint=paintSafe&&color?{color:"#"+color.slice(1).map(v=>Number(v).toString(16).padStart(2,"0")).join(""),underline,...(href?{href}:{})}:undefined;
  out.push({part,text,face,sizePt:size*.75,ascentPt,descentPt,...(paint?{paint}:{})});if(out.length>128)return;
 }
 // A date or trailing detail is an actual separate right-aligned cell,
 // not an ordinary second line. Require both complete text regions to
 // share one rendered line rectangle before treating their ink together.
 if(verifyRightCell&&rightTops.length&&(!bodyTops.length||Math.max(...bodyTops,...rightTops)-Math.min(...bodyTops,...rightTops)>.1))return;
 return out.length?out:undefined;
}
