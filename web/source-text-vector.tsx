import React, {useLayoutEffect,useRef} from "react";
import type {CSSProperties} from "react";
import type {SourceTextVector} from "./source-text-vector-model.ts";
const near=(a:number,b:number,t=.02)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=t;
/** These are actual live SVG text glyphs, not an image or duplicate label.
 * Source review and ordinary layout establish lexical line membership before
 * this optional vector paint. Refuse a receiver that doesn't honor the
 * measured positions/advances and restore the ordinary real text instead. */
export function SourceTextVectorView({model,style,onUnsupported}:{model:SourceTextVector;style:CSSProperties;onUnsupported:()=>void}){
 const ref=useRef<SVGSVGElement>(null);
 useLayoutEffect(()=>{
  const svg=ref.current,el=svg?.querySelector("text");if(!svg||!el){onUnsupported();return;}
  const nodes=Array.from(el.querySelectorAll("tspan[data-source-vector-word]"));
  const css=getComputedStyle(el),family=css.fontFamily.split(",")[0];
  if(el.textContent!==model.text||nodes.length!==model.words.length||!document.fonts.check(`${css.fontStyle} ${css.fontWeight} ${css.fontSize} ${family}`,model.text)){onUnsupported();return;}
  for(const [i,node] of nodes.entries()){
   const t=node as SVGTSpanElement,w=model.words[i];try{
    const p=t.getStartPositionOfChar(0);
    if(t.textContent!==w.text||!near(p.x,w.x,.04)||!near(p.y,w.y,.04)||!near(t.getComputedTextLength(),w.width,.2)){onUnsupported();return;}
   }catch{onUnsupported();return;}
  }
 },[model,onUnsupported]);
 let cursor=0;
 return <svg ref={ref} data-source-vector-text="true" width={model.width} height={model.height} style={{position:"absolute",left:0,top:0,overflow:"visible",display:"block",userSelect:"text"}}>
  <text xmlSpace="preserve" style={{fontFamily:style.fontFamily,fontSize:style.fontSize,fontStyle:style.fontStyle??"normal",fontWeight:style.fontWeight,fill:style.color,color:style.color,fontKerning:"normal",textRendering:"geometricPrecision",fontSynthesis:"none",whiteSpace:"pre",userSelect:"text"}}>
   {model.words.map((w,i)=>{const separator=model.text.slice(cursor,w.start);cursor=w.end;return <React.Fragment key={i}>{separator}<tspan data-source-vector-word="true" x={w.x} y={w.y}>{w.text}</tspan></React.Fragment>;})}
  </text>
 </svg>;
}
