import type {ParagraphMetric} from "./Preview.tsx";

/** A semantic inline heading is a verified second text span on the preceding
 * physical line. Its measured bottom is the physical block bottom (including
 * an authored divider); it is not a second normal-flow box. */
export function verifiedInlineHeadingMetric(body:ParagraphMetric,heading:{
 id:string;top:number;bottom:number;baseline:number;left:number;bodyRight:number;
 inkAscentPt:number;inkDescentPt:number;sizePt:number;lineHeightPt:number;inkFace?:ParagraphMetric["inkFace"];
}):ParagraphMetric|undefined {
 const {id,top,bottom,baseline,left,bodyRight,inkAscentPt,inkDescentPt,sizePt,lineHeightPt,inkFace}=heading;
 if(!id||id===body.id||body.lastBaseline===undefined||
  ![top,bottom,baseline,left,bodyRight,inkAscentPt,inkDescentPt,sizePt,lineHeightPt,body.lastBaseline].every(Number.isFinite)||
  Math.abs(baseline-body.lastBaseline)>.1||left<bodyRight-.1||bottom<baseline||top>=baseline||
  Math.abs(bottom-(body.top+body.height))>.02||inkAscentPt<=0||inkDescentPt<0||sizePt<6||sizePt>60||lineHeightPt<=0)return;
 return {id,inlineHeadingOf:body.id,top,height:bottom-top,marginBefore:0,baseline,lastBaseline:baseline,lineCount:1,singleLine:true,inkAscentPt,inkDescentPt,sizePt,lineHeightPt,...(inkFace?{inkFace}:{})};
}
/** The sole intentional overlap exception: a measured inline heading follows
 * its own actual terminal body baseline. Nothing else bypasses the ink gate. */
export function sharesInlineHeadingBaseline(previous:ParagraphMetric,next:ParagraphMetric):boolean{
 return next.inlineHeadingOf===previous.id&&previous.lastBaseline!==undefined&&
  Math.abs(next.baseline-previous.lastBaseline)<=.1&&next.lineCount===1&&
  Math.abs(next.top+next.height-previous.top-previous.height)<=.02;
}
