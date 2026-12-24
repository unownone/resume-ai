import type {RichTextRun} from "../domain/types.ts";
import {planReviewedPositionedBlanks,type VerifiedFace} from "./native-space-planner.ts";
import {nativeAdvanceVersion,planNativeAdvanceFragments} from "./native-advance.ts";
import {historicalPortableFamilies} from "../fonts/historical.ts";

export const texMarkedRaggedModel="luaotfload-article-ragged-marked-v1" as const;
type Word={start:number;end:number;sourceWidthPt:number;sourceLeftPt:number};
type MarkedModel={prefix:RichTextRun[];runs:RichTextRun[];words:Word[];ratio:number};
/** Source-derived first pass only. Standard article raggedright supplies
 * infinite rightskip; a complete 2-line path must be unique even allowing
 * every explicit hyphen breakpoint, and cheaper than any 3-line path.
 * The selected source font supplies all natural and sentence-space glue.
 * No observed source raster, desired native wrapping or stored positions. */
export function modelAdoptedTexMarkedRagged(runs:readonly RichTextRun[],sizePt:number,widthPt:number,verified:VerifiedFace):MarkedModel|undefined{
 const {font,identity}=verified,text=runs.map(r=>r.text).join("");
 if(!historicalPortableFamilies[identity.family]||identity.weight!==400||identity.italic||!nativeAdvanceVersion(verified)||
 !Number.isFinite(sizePt)||sizePt<6||sizePt>18||!Number.isFinite(widthPt)||widthPt<100||widthPt>600||
 !/^[A-Za-z0-9.,:;!?()'"]+(?:[-][A-Za-z0-9]+)?(?: [A-Za-z0-9.,:;!?()'"]+(?:[-][A-Za-z0-9]+)?){4,79}$/u.test(text)||
 runs.some(r=>r.bold||r.italic||r.strike||r.sizePt!==undefined||r.spacePt!==undefined))return;
 try{
  const shape=(value:string)=>{const r=font.layout(value,{},"latn",null,"ltr");if(r.glyphs.some(g=>!g.id)||r.positions.some(p=>p.yAdvance!==0||p.yOffset!==0||!Number.isFinite(p.xAdvance)||p.xAdvance<0))return NaN;return r.positions.reduce((a,p)=>a+p.xAdvance,0)*sizePt/font.unitsPerEm;};
  const space=shape(" "),marks=runs.flatMap(r=>Array.from(r.text,()=>({...r,text:""})));
  if(!(space>sizePt*.15&&space<sizePt*.65)||marks.length!==text.length)return;
  const style=(a:number,b:number)=>JSON.stringify(marks[a])===JSON.stringify(marks[b]);
  const tokens=[...text.matchAll(/[^ ]+/g)].map(m=>({text:m[0],start:m.index!,end:m.index!+m[0].length,width:shape(m[0])}));
  if(tokens.some(w=>!Number.isFinite(w.width)||w.width<=0||!marks.slice(w.start,w.end).every((_,i)=>style(w.start,w.start+i))))return;
  // Underline is the literal kernel box for a single whole word. Hyperref
  // link words remain ordinary breakable glue, never an approximate font.
  if(tokens.some(w=>(marks[w.start].href||marks[w.start].underline)&&w.text.includes("-")))return;
  if(marks.some((r,i)=>text[i]===" "&&r.underline))return;
  const glue=(word:string)=>{let factor=1000;for(const c of word){const next=({".":3000,"!":3000,"?":3000,",":1250,":":2000,";":1500,")":0,"'":0,'"':0} as Record<string,number>)[c]??(/[A-Z]/u.test(c)?999:1000);if(next)factor=next>1000&&factor<1000?1000:next;}
   return {natural:space+(factor>=2000?space/3:0),shrink:space/3*1000/factor};};
  const metric=(words:readonly string[])=>{let natural=0,shrink=0;for(const [i,w] of words.entries()){natural+=shape(w);if(i<words.length-1){const g=glue(w);natural+=g.natural;shrink+=g.shrink;}}return {natural,shrink};};
  const words=tokens.map(w=>w.text),whole=metric(words);if(!Number.isFinite(whole.natural)||whole.natural-whole.shrink<=widthPt+.1)return;
  const candidates=(width:number)=>{
   const splits:number[]=[];
   for(let i=1;i<words.length;i++){const a=metric(words.slice(0,i)),b=metric(words.slice(i));if(a.natural-a.shrink<=width&&b.natural-b.shrink<=width)splits.push(i);}
   // The first pass may also see literal, non-automatic hyphen breaks.
   // Reject any feasible alternate path, even if its penalty would lose.
   for(let i=0;i<words.length;i++){const h=words[i].indexOf("-");if(h>0){const a=metric([...words.slice(0,i),words[i].slice(0,h+1)]),b=metric([words[i].slice(h+1),...words.slice(i+1)]);if(a.natural-a.shrink<=width&&b.natural-b.shrink<=width)return;}}
   return splits.length===1?splits[0]:undefined;
  };
  const split=candidates(widthPt);if(split===undefined||candidates(widthPt-.1)!==split||candidates(widthPt+.1)!==split)return;
  const a=metric(words.slice(0,split)),b=metric(words.slice(split)),ratio=(b.natural-widthPt)/b.shrink;
  if(!(a.natural<=widthPt-.1&&ratio>.1&&ratio<.6))return;
  // Both source lines have decent fitness and two-line demerits strictly
  // below three zero-badness lines; no reliance on engine tie-breaking.
  if(Math.round(100*ratio**3)>4)return;
  const start=tokens[split].start;
  if(tokens.slice(0,split).some(w=>marks[w.start].href||marks[w.start].underline)||
     !tokens.slice(split).some(w=>marks[w.start].href)||!tokens.slice(split).some(w=>marks[w.start].underline))return;
  const prefix:RichTextRun[]=[];let cursor=0;
  for(const r of runs){const amount=Math.max(0,Math.min(r.text.length,start-cursor));if(amount)prefix.push({...r,text:r.text.slice(0,amount)});cursor+=r.text.length;}
  const output:RichTextRun[]=[],evidence:Word[]=[];let left=0;
  for(let i=split;i<tokens.length;i++){
   const w=tokens[i],mark=marks[w.start];output.push({...mark,text:w.text});
   evidence.push({start:w.start-start,end:w.end-start,sourceWidthPt:w.width,sourceLeftPt:left});
   left+=w.width;
   if(i<tokens.length-1){
    const gap=glue(w.text),spacePt=gap.natural-ratio*gap.shrink,blank=marks[w.end];
    if(!blank||blank.underline||blank.strike||spacePt<1||spacePt>16)return;
    // An ordinary literal blank has no colored ink. Preserve link
    // membership, but do not associate its paint with either visible glyph.
    const {color:_,...plain}=blank;output.push({...plain,text:" ",spacePt});left+=spacePt;
   }
  }
  if(Math.abs(left-widthPt)>.01||prefix.map(r=>r.text).join("")+output.map(r=>r.text).join("")!==text)return;
  return {prefix,runs:output,words:evidence,ratio};
 }catch{return;}
}

/** Recompute model and use the same exact OpenType blank transport as verified
 * PDF rows, without persisting or claiming measured source word positions. */
export function planAdoptedTexMarkedRagged(runs:readonly RichTextRun[],row:{blockId:string;blockSha256:string;font:string;sizePt:number;assetSha256:string;version:string;widthPt:number},face:VerifiedFace){
 const model=modelAdoptedTexMarkedRagged(runs,row.sizePt,row.widthPt,face);if(!model)return;
 const plan=planReviewedPositionedBlanks(model.runs,{...row,words:model.words},face);if(!plan)return;

 // The independently selected literal first-pass path creates an ordinary
 // unmarked first line. Its natural word origins use the same exact selected
 // static font; compensate only its legal native half-point quantization,
 // preserving the breakable terminal separator and second-line model.
 const prefixText=model.prefix.map(r=>r.text).join("");
 const first=prefixText.slice(0,-1),prefixMark=model.prefix[0];
 const firstWords=[...first.matchAll(/[^ ]+/gu)];
 const naturalWidth=(value:string,size:number)=>face.font.layout(value,{},"latn",null,"ltr").positions.reduce((sum,p)=>sum+p.xAdvance,0)*size/face.font.unitsPerEm;
 const nativeSize=Math.round(row.sizePt*2)/2,ordinarySpace=naturalWidth(" ",row.sizePt);
 let prefixPlan:{run:RichTextRun;nativeSpacing?:number}[]|undefined;
 if(prefixText.endsWith(" ")&&firstWords.length>=2&&prefixMark&&model.prefix.every(r=>!r.href&&!r.underline&&!r.bold&&!r.italic&&!r.strike&&r.sizePt===undefined&&r.spacePt===undefined&&r.color===prefixMark.color)&&
    firstWords.every(w=>!/[.!?:]/u.test(w[0]))){
  const tokens=[...first.matchAll(/[^ ]+ (?=\S)/gu)].map(w=>({start:w.index!,end:w.index!+w[0].length,sourceWidthPt:naturalWidth(w[0].slice(0,-1),row.sizePt),sourceAdvancePt:naturalWidth(w[0],row.sizePt)}));
  const left=naturalWidth(first,row.sizePt);
  const proposed=planNativeAdvanceFragments(first,{...row,weight:400,italic:false,tokens},face,new Map(),true);
  const candidate=proposed?.parts.map(p=>({run:{...prefixMark,text:p.text},...(p.spacingTwips!==undefined?{nativeSpacing:p.spacingTwips}:{})}));
  const next=model.runs[0]?.text;
  // Same natural first-line membership before/after native spacing:
  // no source fit by a desired boundary, no forcing the next word.
  if(candidate&&next&&!next.includes("-")){
   const projected=candidate.reduce((sum,p)=>sum+naturalWidth(p.run.text,nativeSize)+(p.nativeSpacing??0)*p.run.text.length/20,0);
   if(Number.isFinite(projected)&&left<=row.widthPt-.2&&naturalWidth(first,nativeSize)<=row.widthPt-.2&&projected<=row.widthPt-.2&&
      left+ordinarySpace+naturalWidth(next,row.sizePt)>row.widthPt+.2&&
      projected+naturalWidth(" "+next,nativeSize)>row.widthPt+.2){
    prefixPlan=[...candidate,{run:{...prefixMark,text:" "}}];
   }
  }
 }
 const ordinary:{run:RichTextRun;nativeSpacing?:number}[]=[...model.prefix.map(run=>({run})),...plan];
 const text=runs.map(r=>r.text).join("");
 const shape=(value:string)=>{const x=face.font.layout(value,{},"latn",null,"ltr");return x.glyphs.map((g,i)=>[g.id,x.positions[i].xAdvance,x.positions[i].yAdvance,x.positions[i].xOffset,x.positions[i].yOffset]);};
 const complete=(out:typeof ordinary)=>out.map(r=>r.run.text).join("")===text&&JSON.stringify(shape(text))===JSON.stringify(out.flatMap(p=>shape(p.run.text)));
 let out=prefixPlan?[...prefixPlan,...plan]:ordinary;
 if(!complete(out))out=ordinary;
 if(!complete(out))return;
 // For every visible character and all link membership (including spaces),
 // compare exact original marks. Whitespace ink has no visible paint.
 const marks=(rs:readonly RichTextRun[])=>rs.flatMap(r=>Array.from(r.text,c=>[c,r.href??null,!!r.underline,!!r.bold,!!r.italic,!!r.strike,c===" "?null:r.color??null]));
 if(JSON.stringify(marks(runs))!==JSON.stringify(marks(out.map(p=>p.run))))return;
 return out;
}
