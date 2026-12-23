import {exactPdfSegmentWords,type PdfTextSegment} from "./pdf-link-segments.ts";
import type {PdfObservedText} from "./pdf-visual-evidence.ts";
export type PdfSourceWord={start:number;end:number;text:string;widthPt:number;leftPt:number;rightPt:number;faceName:string;sizePt:number;paintIndex:number};
const near=(a:number,b:number,t=.025)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=t;
const round=(n:number)=>Math.round(n*10000)/10000;

/** Exact whole lexical source words, bound to original horizontal glyph
 * commands with independently observed source lexical offsets/physical
 * edges/face/size/paint index. No inferred width for a word split over
 * multiple source commands; unsupported coverage yields no row metadata. */
export function readPdfSourceWordGeometry(text:string,observed:readonly PdfObservedText[],segments:readonly PdfTextSegment[],fonts:ReadonlyMap<string,string>,convert:(x:number,y:number)=>number[]):PdfSourceWord[]|undefined{
 if(!text||text.length>2000||!observed.length||observed.length>64)return;
 const expected=[...text.matchAll(/\S+/gu)];if(!expected.length||expected.length>128)return;
 const words:PdfSourceWord[]=[];
 for(const span of observed){
  const face=span.faceName,size=span.sizePt,paintIndex=span.paintIndex;
  if(!face||!size||!Number.isInteger(paintIndex)||span.start<0||span.end>text.length||text.slice(span.start,span.end)!==span.text)return;
  const matching=segments.filter(s=>s.paintIndex===paintIndex&&s.text===span.text&&near(s.size,size)&&fonts.get(s.fontId)?.replace(/^[A-Z]{6}\+/,"").trim()===face);
  if(matching.length!==1)return;
  const segment=matching[0],a=convert(segment.x,segment.y),b=convert(segment.endX,segment.y);
  if(a.length!==2||b.length!==2||!near(a[0],span.bbox[0])||!near(b[0],span.bbox[2],.5)||!near(a[1],span.bbox[3])||!near(b[1],span.bbox[3]))return;
  for(const word of exactPdfSegmentWords(segment)){
   const start=span.start+word.start,end=span.start+word.end,lexical=text.slice(start,end);
   if(start< span.start||end>span.end||!lexical||/\s/u.test(lexical)||
    start>0&&!/\s/u.test(text[start-1])||end<text.length&&!/\s/u.test(text[end]))return;
   const l=convert(word.x,segment.y),r=convert(word.endX,segment.y);
   if(l.length!==2||r.length!==2||!near(l[1],a[1])||!near(r[1],a[1])||!Number.isFinite(l[0])||!Number.isFinite(r[0])||
    r[0]<=l[0]||l[0]<a[0]-.025||r[0]>b[0]+.025)return;
   words.push({start,end,text:lexical,widthPt:round(r[0]-l[0]),leftPt:round(l[0]),rightPt:round(r[0]),faceName:face,sizePt:size,paintIndex:paintIndex!});
  }
 }
 if(words.length!==expected.length||words.some((word,i)=>word.start!==expected[i].index||word.end!==word.start+expected[i][0].length||word.text!==expected[i][0]||
  i>0&&word.leftPt<words[i-1].rightPt-.025))return;
 return words;
}
