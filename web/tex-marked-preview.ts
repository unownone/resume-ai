import {applicableNativeAdvanceWitnesses,type NativeTexGlueRow} from "../packages/domain/flow-layout.ts";
import {richTextForNode,sliceInlineRuns} from "../packages/domain/rich-text.ts";
import type {ResumeDesign,ResumeNode,RichTextRun} from "../packages/domain/types.ts";
import {loadNativeAdvanceFace,nativeAdvanceVersion} from "../packages/word/native-advance.ts";
import {modelAdoptedTexMarkedRagged,planAdoptedTexMarkedRagged} from "../packages/word/tex-marked-ragged.ts";
import {measureRenderedJoinedWordLines} from "./measure-rendered-joined-word-lines.ts";
import {withExactBrowserWordMeasure} from "./pdf-source-lexical-preview.ts";
import {measureNativeAuthoredInk} from "./measure-native-authored-ink.ts";

type Draft={children:readonly ResumeNode[];design?:Partial<ResumeDesign>;photo?:string|null};
export type MarkedPreviewRow={row:NativeTexGlueRow;runs:RichTextRun[];secondLine:NonNullable<ReturnType<typeof modelAdoptedTexMarkedRagged>>["words"];split:number;color:string;exactGaps?:ReadonlyMap<number,number>};
export type MarkedPreviewRows=ReadonlyMap<string,MarkedPreviewRow>;
const flat=(ns:readonly ResumeNode[]):ResumeNode[]=>ns.flatMap(n=>n.hidden?[]:[n,...flat(n.children??[])]);

/** Only fresh owner-reviewed explicit preview consent. Recompute the source
 * first-pass model from the pinned independently verified loaded font. No
 * canonical content is rewritten and no native Word witness is synthesized. */
export function markedPreviewKey(draft:Draft):string{
 const w=applicableNativeAdvanceWitnesses({...draft,design:draft.design??{}});
 return w?.texMarkedGlue?.preview===true?JSON.stringify([w.documentSha256,w.texMarkedGlue]):"";
}
export async function loadMarkedPreviewRows(draft:Draft,fetcher?:Parameters<typeof loadNativeAdvanceFace>[1]):Promise<MarkedPreviewRows>{
 const w=applicableNativeAdvanceWitnesses({...draft,design:draft.design??{}}),rows=new Map<string,MarkedPreviewRow>();
 if(w?.texMarkedGlue?.preview!==true)return rows;
 const nodes=flat(draft.children);
 for(const row of w.texMarkedGlue.rows){
  const n=nodes.find(n=>n.id===row.blockId);if(!n)continue;
  const face=await loadNativeAdvanceFace({family:row.font,weight:400,italic:false},fetcher);
  if(!face||face.identity.sha256!==row.assetSha256||nativeAdvanceVersion(face)!==row.version)continue;
  const original=richTextForNode(n),model=modelAdoptedTexMarkedRagged(original,row.sizePt,row.widthPt,face);
  if(!model||!planAdoptedTexMarkedRagged(original,row,face))continue;
  let runs=[...model.prefix,...model.runs];const split=model.prefix.map(r=>r.text).join("").length;
  // The independently proven literal two-line model already supplies
  // source natural prefix and compressed tail positions. Correct only
  // existing intra-line blanks for the exact loaded selected browser face.
  // Never extend this model to an implicit input EOF.
  const refined=await withExactBrowserWordMeasure(row,n.text,measure=>{
   const original=runs,blankAt=(at:number)=>{let offset=0;for(const r of original){if(at>=offset&&at<offset+r.text.length)return r.text[at-offset]===" "?{...r,text:" "}:undefined;offset+=r.text.length;}},shape=(s:string)=>face.font.layout(s,{},"latn",null,"ltr").positions.reduce((a,p)=>a+p.xAdvance,0)*row.sizePt/face.font.unitsPerEm;
   const natural=shape(" "),gaps=new Map<number,number>(),desired=new Map<number,number>();
   if(!near(measure(" "),natural,.025))return;
   const prefix=n.text.slice(0,split-1),words=[...prefix.matchAll(/[^ ]+/g)];
   if(words.length<2||words.some(w=>/[.!?:]/u.test(w[0])))return;
   for(let i=0;i<words.length-1;i++){
    const w=words[i],at=w.index!+w[0].length,actual=measure(w[0]),source=shape(w[0]+" "),gap=source-actual;
    if(!near(actual,shape(w[0]),.15)||!near(gap,natural,.15)||gap<1||gap>16)return;
    gaps.set(at,gap);desired.set(at,source);
   }
   for(let i=0;i<model.words.length-1;i++){
    const word=model.words[i],next=model.words[i+1],at=split+word.end,actual=measure(n.text.slice(split+word.start,at)),source=next.sourceLeftPt-word.sourceLeftPt,gap=source-actual;
    const originalBlank=blankAt(at);
    if(!originalBlank||originalBlank.spacePt===undefined||!near(actual,word.sourceWidthPt,.15)||!near(gap,originalBlank.spacePt,.15)||gap<1||gap>16)return;
    gaps.set(at,gap);desired.set(at,source);
   }
   const output:RichTextRun[]=[];let cursor=0;
   for(const [at,spacePt] of gaps){const blank=blankAt(at);if(!blank||blank.underline||blank.strike)return;output.push(...sliceInlineRuns(original,cursor,at),{...blank,spacePt});cursor=at+1;}
   output.push(...sliceInlineRuns(original,cursor,n.text.length));
   if(output.map(r=>r.text).join("")!==n.text||JSON.stringify(nonblankPaint(output,n.typography?.color??"#172c29"))!==JSON.stringify(nonblankPaint(original,n.typography?.color??"#172c29"))||JSON.stringify(output.flatMap(r=>Array.from(r.text,c=>[c,r.href??null,!!r.underline])))!==JSON.stringify(original.flatMap(r=>Array.from(r.text,c=>[c,r.href??null,!!r.underline]))))return;
   return {output,desired};
  });
  if(refined)runs=refined.output;
  if(runs.map(r=>r.text).join("")!==n.text||!split)continue;
  rows.set(row.blockId,{row,runs,secondLine:model.words,split,color:n.typography?.color??n.style?.color??"#172c29",...(refined?{exactGaps:refined.desired}:{})});
 }
 return rows;
}

const near=(a:number,b:number,t:number)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=t;
const nonblankPaint=(runs:readonly {text:string;href?:string;underline?:boolean;color?:string}[],color:string)=>runs.flatMap(r=>Array.from(r.text).filter(c=>/\S/u.test(c)).map(c=>[c,r.href??null,!!r.underline,(r.color??color).toLowerCase()]));
/** Actual unscaled editor proof, not requested typography. Require the
 * complete physical second line and exact lexical membership, source-shaped
 * word positions, width and visible loaded face/color/link/underline. */
export function verifyMarkedPreviewRow(block:HTMLElement,model:MarkedPreviewRow):boolean{
 const measured=measureRenderedJoinedWordLines(block),ink=measureNativeAuthoredInk(block);
 const {row,secondLine,split}=model,body=block.getBoundingClientRect(),sheet=block.closest<HTMLElement>(".resume-sheet");
 if(!sheet||!measured||!ink||measured.lines.length!==2||measured.text!==model.runs.map(r=>r.text).join("")||
    measured.face.font!==row.font||measured.face.weight!==400||measured.face.italic||
    !near(measured.sizePt,row.sizePt,.005)||!near(body.width*.75,row.widthPt,.15))return false;
 const [lead,tail]=measured.lines;
 const x=(body.left-sheet.getBoundingClientRect().left)*.75;
 if(lead.end!==split-1||tail.start!==split||tail.words.length!==secondLine.length||
   !near(lead.words[0].leftPt,x,.05)||!near(tail.words[0].leftPt,x,.05))return false;
 // Font engine fractional-size quantization is bounded independently at
 // 0.2% of this exact authored line width (maximum one physical point).
 // No tracking, wrapping or row size is fitted to the observed renderer.
 const epsilon=Math.min(1,row.widthPt*.002);
 if(!tail.words.every((word,i)=>{const expected=secondLine[i];return word.start===split+expected.start&&word.end===split+expected.end&&
   near(word.leftPt-x,expected.sourceLeftPt,epsilon)&&near(word.rightPt-word.leftPt,expected.sourceWidthPt,.15);})||
    !near(tail.words.at(-1)!.rightPt-x,row.widthPt,epsilon))return false;
 if(model.exactGaps){
  let count=0;for(const line of measured.lines)for(let i=0;i<line.words.length-1;i++){
   const w=line.words[i],target=model.exactGaps.get(w.end);if(target===undefined||!near(line.words[i+1].leftPt-w.leftPt,target,.025))return false;count++;
  }
  if(count!==model.exactGaps.size)return false;
 }
 return ink.every(r=>r.part==="body"&&r.face.font===row.font&&r.face.weight===400&&!r.face.italic&&near(r.sizePt,row.sizePt,.02)&&!!r.paint)&&
   JSON.stringify(nonblankPaint(model.runs,model.color))===JSON.stringify(nonblankPaint(ink.map(r=>({text:r.text,...r.paint!})),model.color));
}
