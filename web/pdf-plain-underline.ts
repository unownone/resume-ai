import {exactPdfSegmentWords,type PdfTextSegment} from "./pdf-link-segments.ts";
import type {PdfObservedText,PdfVisualPage} from "./pdf-visual-evidence.ts";
export type PdfPlainUnderline={start:number;end:number;text:string;stroke:[number,number,number,number];color:string};

/** An exact lexical word's operator advance edges must uniquely coincide with
 * a separate thin horizontal source stroke below its baseline. The result
 * is local review evidence; it does not mutate imported rich text or infer
 * a link, and it intentionally rejects partial-glyph or multiword strokes. */
export function exactPdfPlainUnderlines(rowText:string,observed:readonly PdfObservedText[],segments:readonly PdfTextSegment[],visual:PdfVisualPage,convert:(x:number,y:number)=>number[],links:readonly {rect:readonly number[]}[]):PdfPlainUnderline[]{
 if(!visual.complete||rowText.length>10000||observed.length>64)return [];
 const result:PdfPlainUnderline[]=[];
 for(const stroke of visual.elements){
  const [l,y,r,b]=stroke.bbox,weight=stroke.strokeWidthPt,color=stroke.color;
  if(stroke.kind!=="rule"||!color||weight===undefined||weight<.15||weight>1.2||Math.abs(y-b)>.025||r-l<3)continue;
  if(links.some(a=>a.rect[0]<=r+.5&&a.rect[2]>=l-.5&&a.rect[1]<=y+3&&a.rect[3]>=y-3))continue;
  const matches:PdfPlainUnderline[]=[];
  for(const span of observed){
   const size=span.sizePt,base=span.bbox[3];
   if(!size||span.color!==color||!Number.isInteger(span.paintIndex)||y-base<size*.08||y-base>size*.23||
     weight>size*.1||span.start<0||span.end>rowText.length||rowText.slice(span.start,span.end)!==span.text)continue;
   const exact=segments.filter(s=>s.paintIndex===span.paintIndex&&s.color===color&&s.text===span.text&&Math.abs(s.size-size)<=.025);
   if(exact.length!==1)continue;
   const segment=exact[0],a=convert(segment.x,segment.y),z=convert(segment.endX,segment.y);
   if(Math.abs(a[0]-span.bbox[0])>.025||Math.abs(z[0]-span.bbox[2])>.5||Math.abs(a[1]-base)>.025||Math.abs(z[1]-base)>.025)continue;
   for(const word of exactPdfSegmentWords(segment)){
    const start=span.start+word.start,end=span.start+word.end,text=rowText.slice(start,end);
    if(!/^\p{L}[\p{L}\p{M}]{1,99}$/u.test(text)||start>0&&!/\s/u.test(rowText[start-1])||
     end<rowText.length&&!/\s/u.test(rowText[end]))continue;
    const first=convert(word.x,segment.y),last=convert(word.endX,segment.y);
    if(Math.abs(first[0]-l)<=.12&&Math.abs(last[0]-r)<=.12)matches.push({start,end,text,stroke:[l,y,r,b],color});
   }
  }
  if(matches.length===1)result.push(matches[0]);
 }
 // Multiple overlapping candidates are not independent proof.
 return result.filter(a=>!result.some(b=>b!==a&&b.start<a.end&&a.start<b.end));
}
