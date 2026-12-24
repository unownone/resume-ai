import { pdfColor } from "./pdf-visual-evidence.ts";
// Optional evidence from the local PDF.js operator list. This deliberately
// supports only absolute, horizontal text matrices with conventional glyph
// advances. If any page command cannot be accounted for, no span is guessed.
/** Observed horizontal blank advance; offset addresses the exact lexical
 * whitespace, em is measured from PDF glyph/TJ units, never CSS inferred. */
export type PdfWordAdvance={offset:number;em:number};
export type PdfTextSegment = {text:string; fontId:string; size:number; x:number; y:number; endX:number;color?:string;wordAdvances?:PdfWordAdvance[];paintIndex?:number};

export type PdfLexicalWord={start:number;end:number;x:number;endX:number};
const lexicalWords=new WeakMap<PdfTextSegment,readonly PdfLexicalWord[]>();
export type PdfGlyphWidthWitness={unicode:string;widthEm:number};
const glyphWidths=new WeakMap<PdfTextSegment,readonly PdfGlyphWidthWitness[]>();
/** Source resource signatures are drawn only from vetted glyph commands,
 * never TJ adjustments, guessed gaps or reconstructed lexical labels.
 * Conflicting widths for one Unicode scalar disqualify that whole resource. */
export function readExactPdfGlyphSignatures(segments:readonly PdfTextSegment[]):Map<string,PdfGlyphWidthWitness[]>{
 if(segments.length>20_000)return new Map();
 const resources=new Map<string,Map<string,number>>(),ambiguous=new Set<string>();
 for(const segment of segments){
  const widths=glyphWidths.get(segment);if(!widths||ambiguous.has(segment.fontId))continue;
  if(!resources.has(segment.fontId)){if(resources.size>=64)return new Map();resources.set(segment.fontId,new Map());}
  const known=resources.get(segment.fontId)!;
  for(const g of widths){
   if(known.has(g.unicode)&&known.get(g.unicode)!==g.widthEm||!known.has(g.unicode)&&known.size>=256){ambiguous.add(segment.fontId);break;}
   known.set(g.unicode,g.widthEm);
  }
 }
 return new Map([...resources].flatMap(([id,widths])=>!ambiguous.has(id)&&widths.size?[[id,[...widths].sort(([a],[b])=>a<b?-1:a>b?1:0).map(([unicode,widthEm])=>({unicode,widthEm}))] as const]:[]));
}
/** Ephemeral operator evidence only, not a transport or saved model field. */
export const exactPdfSegmentWords=(segment:PdfTextSegment)=>lexicalWords.get(segment)??[];
type Glyph = {unicode?:unknown;width?:unknown;isInFont?:unknown;isRotated?:unknown;accent?:unknown};
type FontGeometry = {fontMatrix?:readonly number[];vertical?:boolean;isType3Font?:boolean};
type NumericOps = Record<string,number>;
type OperatorList = {fnArray:ArrayLike<number>;argsArray:ArrayLike<unknown>};
const neutral = new Set(["dependency","setStrokeRGBColor","setDash","setLineCap","setLineWidth",
  "setLineJoin","setMiterLimit","constructPath","stroke","fill","eoFill","fillStroke","eoFillStroke","closeStroke","closeFillStroke","endPath",
  "setFillGray","setStrokeGray","setFillCMYKColor","setStrokeCMYKColor","setRenderingIntent","setFlatness"]);
const finite = (x:unknown): x is number => typeof x==="number"&&Number.isFinite(x);
const matrix = (value:unknown):number[]|undefined => {
  if(!value || typeof value!=="object")return;
  if((value as ArrayLike<unknown>).length!==6)return;
  const values=Array.from(value as ArrayLike<unknown>);
  if(values.length!==6||!values.every(finite))return;
  return values;
};
const approx=(a:number,b:number,tolerance=.0001)=>Math.abs(a-b)<=tolerance;

export function readExactPdfLinkSegments(list:OperatorList,ops:NumericOps,font:(id:string)=>FontGeometry|undefined):PdfTextSegment[]{
  // Even if the PDF.js worker succeeds, avoid unbounded operator/glyph scans.
  if(list.fnArray.length>20_000||list.fnArray.length!==list.argsArray.length)return [];
  const names=new Map(Object.entries(ops).map(([name,value])=>[value,name]));
  const result:PdfTextSegment[]=[];
  let glyphs=0,inside=false,identity=true,tm:number[]|undefined,fontId="",size=0,color:string|undefined;
  const stack:{identity:boolean;fontId:string;size:number;color?:string}[]=[];
  for(let i=0;i<list.fnArray.length;i++){
    const op=names.get(list.fnArray[i]),input=list.argsArray[i],args=Array.isArray(input)?input:[];
    if(!op)return [];
    if(op==="setFillRGBColor"){color=pdfColor(args[0]);continue;}
    if(op==="setFillGray"||op==="setFillCMYKColor"){color=undefined;continue;}
    if(neutral.has(op))continue;
    switch(op){
      case "save":
        if(inside||stack.length>=32)return [];
        stack.push({identity,fontId,size,color});break;
      case "restore": {
        if(inside||!stack.length)return [];
        ({identity,fontId,size,color}=stack.pop()!);break;
      }
      case "transform": {
        // A path may have a CTM inside a q/Q pair, but no text geometry
        // is accepted while the transform is anything other than identity.
        if(inside)return [];
        const m=matrix(args);
        if(!m)return [];
        identity=identity&&m.every((v,j)=>approx(v,[1,0,0,1,0,0][j]));break;
      }
      case "paintImageXObject":case "paintInlineImageXObject":
        // A separate image paint changes no text geometry or fill state.
        // Its CTM remains accounted for by the enclosing graphics stack.
        if(inside)return [];
        break;
      case "beginText":
        if(inside||!identity)return [];
        inside=true;tm=undefined;break;
      case "endText":
        if(!inside)return [];
        inside=false;tm=undefined;break;
      case "setFont":
        if(typeof args[0]!=="string"||!finite(args[1])||args[1]<=0||args[1]>200)return [];
        fontId=args[0];size=args[1];break;
      case "setTextMatrix":
        tm=matrix(args[0]??args);
        if(!inside||!tm||!tm.slice(0,4).every((v,j)=>approx(v,[1,0,0,1][j])))return [];
        break;
      case "setCharSpacing":
      case "setWordSpacing":
      case "setTextRise":
      case "setTextRenderingMode":
        if(args[0]!==0)return [];break;
      case "setHScale":
        if(args[0]!==100)return [];break;
      case "setLeading":
        if(!finite(args[0]))return [];break;
      case "showText": {
        if(!inside||!identity||!tm||!fontId||!size)return [];
        const f=font(fontId),fm=matrix(f?.fontMatrix);
        if(!f||!fm||f.vertical||f.isType3Font||!fm.every((v,j)=>approx(v,[.001,0,0,.001,0,0][j],.0000001)))return [];
        const items=args[0];
        if(!Array.isArray(items)||!items.length)return [];
        let text="",advance=0,startAdvance=0,parts=0,wordAdvances:PdfWordAdvance[]=[], words:PdfLexicalWord[]=[],word:PdfLexicalWord|undefined,observedGlyphWidths:PdfGlyphWidthWitness[]=[];
        const finishWord=()=>{if(word){words.push(word);word=undefined;}};
        const emit=()=>{
          const x=tm![4]+startAdvance*size*.001,y=tm![5],endX=tm![4]+advance*size*.001;
          if(!text||text.length>2000||!Number.isFinite(x)||!Number.isFinite(endX)||endX<=x||++parts>64)return false;
          finishWord();
          const segment={text,fontId,size,x,y,endX,paintIndex:i,...(color?{color}:{}),...(wordAdvances.length?{wordAdvances}: {})};
          result.push(segment);lexicalWords.set(segment,words);glyphWidths.set(segment,observedGlyphWidths);return true;
        };
        for(const [index,raw] of items.entries()){
          if(++glyphs>20_000)return [];
          if(finite(raw)){
            if(Math.abs(raw)>1000)return [];
            if(raw < -650){
              // PDF.js often splits an independently positioned word after a
              // wide (but bounded) TJ advance. Never manufacture whitespace
              // into either lexical glyph segment: both pieces must later
              // match exact text, font, baseline and physical item edges.
              const previous=items[index-1] as Glyph|undefined,next=items[index+1] as Glyph|undefined;
              if(!text||/\s$/u.test(text)||!previous||typeof previous.unicode!=="string"||/\s$/u.test(previous.unicode)||
                !next||typeof next.unicode!=="string"||/^\s/u.test(next.unicode)||!next.unicode||!emit())return [];
              advance-=raw;startAdvance=advance;text="";wordAdvances=[];words=[];observedGlyphWidths=[];continue;
            }
            advance-=raw;
            // A synthesis of ordinary whitespace is only accepted when the
            // reconstructed label matches a unique verbatim source span.
            if(raw<=-150){
              const previous=items[index-1] as Glyph|undefined,next=items[index+1] as Glyph|undefined;
              if(text&&!/\s$/u.test(text)&&previous&&typeof previous.unicode==="string"&&!/\s$/u.test(previous.unicode)&&
                next&&typeof next.unicode==="string"&&next.unicode&&!/^\s/u.test(next.unicode))
                wordAdvances.push({offset:text.length,em:-raw*.001});
              finishWord();text+=" ";
            }
          } else {
            const g=raw as Glyph|undefined;
            if(!g||typeof g.unicode!=="string"||!g.unicode.length||g.unicode.length>8||
               /[\u0000-\u001f\u007f]/u.test(g.unicode)||!finite(g.width)||g.width<0||g.width>3000||
               (g.isInFont!==true&&g.unicode!==" ")||g.isRotated||g.accent)return [];
            if(g.isInFont===true&&g.width>0&&[...g.unicode].length===1&&/^\S$/u.test(g.unicode))observedGlyphWidths.push({unicode:g.unicode,widthEm:g.width*.001});
            if(g.unicode===" "&&g.width>=150&&g.width<=650&&text&&!/\s$/u.test(text)){
              const next=items[index+1] as Glyph|undefined;
              if(next&&typeof next.unicode==="string"&&next.unicode&&!/^\s/u.test(next.unicode))wordAdvances.push({offset:text.length,em:g.width*.001});
            }
            if(/^\S+$/u.test(g.unicode)&&g.width>0){
              const left=tm![4]+advance*size*.001,right=left+g.width*size*.001;
              if(!word)word={start:text.length,end:text.length+g.unicode.length,x:left,endX:right};
              else {word.end=text.length+g.unicode.length;word.endX=right;}
            }else finishWord();
            text+=g.unicode;advance+=g.width;
          }
        }
        if(!emit())return [];
        // A second showText must have its own explicit absolute matrix.
        tm=undefined;break;
      }
      default:return [];
    }
  }
  return inside||stack.length?[]:result;
}

type RawItem={str:string;transform:number[];width:number;fontName:string};
type SourceRectangle=readonly number[];
export function exactPdfLinkSubstring(item:RawItem,rect:SourceRectangle,segments:readonly PdfTextSegment[]):{start:number;end:number}|undefined{
  const t=item.transform;
  if(rect.length!==4||!rect.every(finite)||!segments.length||!t.every(finite)||t.length!==6||
      t[0]<=0||!approx(t[0],t[3],.01)||!approx(t[1],0,.01)||!approx(t[2],0,.01)||t[0]<6||t[0]>60)return;
  const l=Math.min(rect[0],rect[2]),r=Math.max(rect[0],rect[2]),bottom=Math.min(rect[1],rect[3]),top=Math.max(rect[1],rect[3]);
  const x=t[4],y=t[5],end=x+item.width;
  if(!(l<r&&bottom<=y&&top>=y&&top-bottom<=t[0]*1.5))return;
  // TeX hyperref and similar writers add a small border to the tight range.
  // Both edges must match a whole measured showText command; neither a
  // midpoint estimate nor guessed proportion of item text is used.
  const tolerance=1.25;
  const candidates=segments.filter(s=>s.fontId===item.fontName&&approx(s.size,t[0],.01)&&approx(s.y,y,.025)&&
    s.x>=x-.025&&s.endX<=end+.025&&s.x>=l-.05&&s.endX<=r+.05&&Math.abs(l-s.x)<=tolerance&&Math.abs(r-s.endX)<=tolerance);
  if(candidates.length!==1)return;
  const segment=candidates[0];
  // Another visible command touching the same annotation makes its target
  // correspondence ambiguous, even when that command uses a different font.
  if(segments.some(other=>other!==segment&&Math.abs(other.y-y)<=.75&&other.x<r-.025&&other.endX>l+.025))return;
  if(!segment.text.trim()||segment.text!==segment.text.trim())return;
  const start=item.str.indexOf(segment.text),finish=start+segment.text.length;
  if(start<0||item.str.lastIndexOf(segment.text)!==start||
    (start===0&&finish===item.str.length))return;
  // Require source word boundaries; adjacent punctuation or a segmented
  // ligature may be valid, but we cannot prove those cases in this lane.
  if((start>0&&!/\s/u.test(item.str[start-1]))||(finish<item.str.length&&!/\s/u.test(item.str[finish])))return;
  return {start,end:finish};
}

/** Exact horizontal item correspondence including separately painted glyph
 * commands. PDF.js may coalesce a literal marker and body, or mixed-color
 * text, into one text item. Only a complete ordered, non-overlapping set of
 * embedded-glyph commands with exact lexical spans and measured item edges
 * can recover ink; whitespace gaps are permitted only across a positive
 * physical advance. */
export function exactPdfItemColorSpans(item:RawItem,segments:readonly PdfTextSegment[]):{start:number;end:number;color?:string;x:number;endX:number;wordAdvances?:PdfWordAdvance[];paintIndex?:number}[]|undefined{
 const t=item.transform;if(t.length!==6||!t.every(finite)||!approx(t[0],t[3],.01)||!approx(t[1],0,.01)||!approx(t[2],0,.01))return;
 const x=t[4],right=x+item.width,base=t[5];
 const touching=segments.filter(s=>Math.abs(s.y-base)<=.025&&s.x<right-.025&&s.endX>x+.025);
 if(!touching.length||touching.length>64||touching.some(s=>s.fontId!==item.fontName||!approx(s.size,t[0],.01)||s.x<x-.5||s.endX>right+.5))return;
 const ordered=[...touching].sort((a,b)=>a.x-b.x);
 if(!approx(ordered[0].x,x,.025)||!approx(ordered.at(-1)!.endX,right,.5))return;
 const spans:{start:number;end:number;color?:string;x:number;endX:number;wordAdvances?:PdfWordAdvance[];paintIndex?:number}[]=[];let cursor=0,previous=x;
 for(const s of ordered){
   if(!s.text||s.endX<=s.x||s.x<previous-.025)return;
   const start=item.str.indexOf(s.text,cursor),end=start+s.text.length;
   if(start<cursor||item.str.slice(cursor,start).trim()||start>cursor&&s.x-previous<=.025)return;
   const advances=s.wordAdvances?.filter(a=>Number.isInteger(a.offset)&&a.offset>0&&a.offset<s.text.length-1&&s.text[a.offset]===" "&&
      !/\s/u.test(s.text[a.offset-1])&&!/\s/u.test(s.text[a.offset+1])&&finite(a.em)&&a.em>=.15&&a.em<=.65);
   spans.push({start,end,...(s.color?{color:s.color}:{}),x:s.x,endX:s.endX,
     ...(Number.isInteger(s.paintIndex)&&s.paintIndex!>=0&&s.paintIndex!<20000?{paintIndex:s.paintIndex}:{}),
     ...(advances?.length?{wordAdvances:advances.map(a=>({...a,offset:start+a.offset}))}:{})});cursor=end;previous=s.endX;
 }
 if(cursor!==item.str.length)return;
 return spans;
}
export function exactPdfItemColor(item:RawItem,segments:readonly PdfTextSegment[]):string|undefined{
 const spans=exactPdfItemColorSpans(item,segments);
 const color=spans?.[0].color;return color&&spans?.every(s=>s.color===color)?color:undefined;
}
