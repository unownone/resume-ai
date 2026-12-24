import {planAdoptedTexLinkedBullet} from "../packages/word/tex-linked-bullet.ts";
import {planAdoptedTexSentenceGaps} from "../packages/word/tex-sentence-gaps.ts";
import {applicableNativeAdvanceWitnesses} from "../packages/domain/flow-layout.ts";
import {sourceLexicalPreviewWitness,nativeExplicitAdvanceBlanks,nativeAdoptedMarkedWidthPt,type NativeAdvanceRow,type NativeSourceTitleAdvanceRow,type NativeTexGlueRow} from "../packages/domain/flow-layout.ts";
import {richTextForNode,sliceInlineRuns} from "../packages/domain/rich-text.ts";
import type {ResumeDesign,ResumeNode,RichTextRun} from "../packages/domain/types.ts";
import {loadNativeAdvanceFace,nativeAdvanceVersion,planNativeAdvanceFragments,planNativeSourceTitleAdvance} from "../packages/word/native-advance.ts";
import {isBundledFont} from "../packages/fonts/catalog.ts";
import {previewRemoteFont,resumeCssFont} from "./remote-resume-fonts.ts";
import {measureRenderedJoinedWordLines} from "./measure-rendered-joined-word-lines.ts";
import {measureNativeAuthoredInk} from "./measure-native-authored-ink.ts";
type Draft={children:readonly ResumeNode[];design?:Partial<ResumeDesign>;photo?:string|null};
export type SourceLexicalPreviewRow={row:NativeAdvanceRow;runs:RichTextRun[];offsets:ReadonlyMap<number,number>;sentence?:true;plainRagged?:true;lineEnds?:number[];title?:true;linked?:true};
export type SourceLexicalPreviewRows=ReadonlyMap<string,SourceLexicalPreviewRow>;
const flat=(ns:readonly ResumeNode[]):ResumeNode[]=>ns.flatMap(n=>n.hidden?[]:[n,...flat(n.children??[])]);
const near=(a:number,b:number,t:number)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=t;
export function sourceLexicalPreviewKey(draft:Draft):string{
 const w=sourceLexicalPreviewWitness({...draft,design:draft.design??{}});
 const n=applicableNativeAdvanceWitnesses({...draft,design:draft.design??{}});return w?JSON.stringify([w.documentSha256,w.rows]):n&&(n.texSentenceGaps?.preview===true||n.texPlainPreview===true)?JSON.stringify([n.documentSha256,n.texSentenceGaps,n.texPlainPreview,n.rows,n.titleRows,n.texLinkedBullets]):"";
}
/** Correct only an existing literal blank, based on an independently
 * observed source word advance and the exact loaded browser word width.
 * No font-size/letter-spacing changes or inferred target line widths. */
export function modelSourceLexicalPreview(node:ResumeNode,row:NativeAdvanceRow,measure:(s:string)=>number):SourceLexicalPreviewRow|undefined{
 const text=node.text,original=richTextForNode(node);
 if(node.id!==row.blockId||!["paragraph","bullet"].includes(node.type)||node.children?.length||node.dates||node.trailingDetail||node.inlineAfter||
   node.dividerAfter||node.hidden||node.style||node.typography?.font!==row.font||node.typography?.size!==row.sizePt||
   node.typography?.weight!==row.weight||!!node.typography?.italic!==row.italic||(node.typography?.letterSpacing??0)!==0||
   node.typography?.align==="justify"||node.typography?.underline||node.typography?.strike||node.typography?.tabWidth!==undefined||
   original.some(r=>r.href||r.bold||r.italic||r.underline||r.strike||r.color||r.sizePt!==undefined||r.spacePt!==undefined&&r.text!==" ")||
   original.map(r=>r.text).join("")!==text||row.tokens.length<3)return;
 const existing=nativeExplicitAdvanceBlanks(node,row);if(!existing)return;
 const natural=measure(" ");
 if(!Number.isFinite(natural)||natural<row.sizePt*.15||natural>row.sizePt*.65)return;
 const offsets=new Map<number,number>();let prior=0;
 for(const t of row.tokens){
   const word=text.slice(t.start,t.end-1),at=t.end-1;
   if(!Number.isInteger(t.start)||!Number.isInteger(t.end)||t.start<prior||t.end>=text.length||at<=t.start||
     !/^[!-~]+$/u.test(word)||text[at]!==" "||text[t.end]===" "||t.start>0&&text[t.start-1]!==" ")return;
   prior=t.end;
   const width=measure(word),sourceGap=t.sourceAdvancePt-t.sourceWidthPt,ordinary=existing.get(at)??natural,desired=t.sourceAdvancePt-width;
   if(!Number.isFinite(width)||width<=0||!near(width,t.sourceWidthPt,.15)||
      !Number.isFinite(desired)||!near(sourceGap,ordinary,.045)||desired<ordinary-.005||desired>ordinary+.18||
      desired<row.sizePt*.15||desired>row.sizePt*.65)return;
   // Preserve existing canonical physical blanks if correction is negligible.
   if(desired>ordinary+.005)offsets.set(at,desired);
 }
 if(offsets.size<3)return;
 const runs:RichTextRun[]=[];let cursor=0;
 for(const [at,spacePt] of offsets){runs.push(...sliceInlineRuns(original,cursor,at),{text:" ",spacePt});cursor=at+1;}
 runs.push(...sliceInlineRuns(original,cursor,text.length));
 if(runs.map(r=>r.text).join("")!==text)return;
 return {row,runs,offsets};
}
/** Literal standard raggedright source with exact selected static face.
 * First-pass natural line count must beat every shorter compressed path;
 * all competing equally cheap source paths must retain natural spaces.
 * Preview may only correct existing interior blanks on the exact ordinary
 * loaded line membership. No stored source pixels or fitted target widths. */
export function modelPlainRaggedPreview(node:ResumeNode,row:NativeAdvanceRow,face:NonNullable<Awaited<ReturnType<typeof loadNativeAdvanceFace>>>,measure:(s:string)=>number,sentence?:import("../packages/domain/flow-layout.ts").NativeTexSentenceGapRow):SourceLexicalPreviewRow|undefined{
 const text=node.text,width=row.plainRaggedWidthPt;
 if(width===undefined||face.identity.sha256!=="89c3c497f618fdaa0b2d1e98fef93582f28c71debd2c4a8cdf41f190ced2909d"||row.font!==face.identity.family||
   row.weight!==400||row.italic||!nativeExplicitAdvanceBlanks(node,row)||!/^[A-Za-z0-9.,:;!?()'"-]+(?: [A-Za-z0-9.,:;!?()'"-]+){4,79}$/u.test(text))return;
 const blank=measure(" "),shape=(s:string)=>face.font.layout(s,{},"latn",null,"ltr").positions.reduce((a,p)=>a+p.xAdvance,0)*row.sizePt/face.font.unitsPerEm;
 const natural=shape(" "),sentencePlan=sentence&&planAdoptedTexSentenceGaps(richTextForNode(node),sentence,face);
 if(!near(blank,natural,.025)||sentence&&!sentencePlan)return;
 const words=[...text.matchAll(/[^ ]+/g)].map(m=>({text:m[0],start:m.index!,end:m.index!+m[0].length,w:shape(m[0])}));
 const tokens=row.tokens,space=words.map(w=>{
  let factor=1000;for(const c of w.text){const next=({".":3000,"!":3000,"?":3000,",":1250,":":2000,";":1500,")":0,"'":0,'"':0} as Record<string,number>)[c]??(/[A-Z]/u.test(c)?999:1000);if(next)factor=next>1000&&factor<1000?1000:next;}
  const g=factor>=2000?natural*4/3:natural;
  return {g,shrink:natural/3*1000/factor};
 });
 if(words.some((w,i)=>!Number.isFinite(w.w)||w.w<=0||i<words.length-1&&(!near(tokens[i]?.sourceWidthPt,w.w,.01)||tokens[i]?.start!==w.start||tokens[i]?.end!==w.end+1||!near(tokens[i]?.sourceAdvancePt-w.w,natural,.01)))||
   space.some((g,i)=>i<words.length-1&&g.g>natural+.001&&!sentencePlan?.offsets.has(words[i].end)))return;
 const bounds=(i:number,j:number)=>({n:words.slice(i,j).reduce((a,w)=>a+w.w,0)+space.slice(i,j-1).reduce((a,g)=>a+g.g,0),s:space.slice(i,j-1).reduce((a,g)=>a+g.shrink,0)});
 const greedy=(limit:number)=>{const ends:number[]=[];let i=0;while(i<words.length){let j=i+1;while(j<words.length&&bounds(i,j+1).n<=limit)j++;if(bounds(i,j).n>limit)return [];ends.push(j);i=j;}return ends;};
 const ends=greedy(width);if(!ends.length||ends.length>2||JSON.stringify(ends)!==JSON.stringify(greedy(width-.1))||JSON.stringify(ends)!==JSON.stringify(greedy(width+.1)))return;
 const whole=bounds(0,words.length);
 if(ends.length===2){
  if(whole.n-whole.s<=width+.1)return;
  // Zero-badness natural two-line first pass beats longer paths. Reject
  // any equally cheap compressed alternate including a physical rounding
  // band. Literal hyphen break alternatives with natural glue do not change
  // interior lexical advances; ambiguous compressed ones are rejected.
  const nearCompressed=(m:{n:number;s:number})=>m.n>width-.1&&m.n<=width+.1+m.s*Math.cbrt(.005);
  for(let i=1;i<words.length;i++)if(nearCompressed(bounds(0,i))||nearCompressed(bounds(i,words.length)))return;
  for(let i=0;i<words.length;i++)if(words[i].text.includes("-")){
   const h=words[i].text.indexOf("-"),a=bounds(0,i+1),b=bounds(i,words.length);
   const p=shape(words[i].text.slice(0,h+1)),q=shape(words[i].text.slice(h+1));
   if(nearCompressed({n:a.n-words[i].w+p,s:a.s})||nearCompressed({n:b.n-words[i].w+q,s:b.s}))return;
  }
 }
 const offsets=new Map<number,number>(),used:NativeAdvanceRow["tokens"]=[];let start=0;
 for(const end of ends){
  for(let i=start;i<end-1;i++){
   const t=tokens[i],actual=measure(words[i].text),source=t.sourceWidthPt+space[i].g,gap=source-actual;
   if(!near(actual,t.sourceWidthPt,.15)||!near(gap,space[i].g,.15)||gap<1||gap>row.sizePt*.65)return;
   offsets.set(t.end-1,gap);used.push({...t,sourceAdvancePt:source});
  }start=end;
 }
 if(offsets.size<3)return;
 const runs:RichTextRun[]=[];let cursor=0;for(const [at,spacePt] of offsets){runs.push(...sliceInlineRuns(richTextForNode(node),cursor,at),{text:" ",spacePt});cursor=at+1;}runs.push(...sliceInlineRuns(richTextForNode(node),cursor,text.length));
 return {row:{...row,tokens:used},runs,offsets,plainRagged:true,lineEnds:ends.map(i=>words[i-1].end)};
}

type ExactFace=NonNullable<Awaited<ReturnType<typeof loadNativeAdvanceFace>>>;
/** Verify the exact loaded selected browser face and measure real word
 * boxes with the same authored CSS shaping settings as the paper model. */
export async function withExactBrowserWordMeasure<T>(row:{font:string;weight:number;italic:boolean;sizePt:number},text:string,build:(measure:(s:string)=>number)=>T):Promise<T|undefined>{
 try{
  if(!isBundledFont(row.font))await previewRemoteFont(row.font);
  const clone=document.createElement("span"),family=row.font+" Resume",size=row.sizePt*96/72,style=row.italic?"italic":"normal";
  Object.assign(clone.style,{position:"fixed",left:"0",top:"0",visibility:"hidden",pointerEvents:"none",display:"inline-block",whiteSpace:"pre",width:"max-content",fontFamily:resumeCssFont(row.font),fontSize:size+"px",fontWeight:String(row.weight),fontStyle:style,fontSynthesis:"none",fontKerning:"normal",textRendering:"geometricPrecision",letterSpacing:"0px",wordSpacing:"0px",fontVariantNumeric:"normal",textSizeAdjust:"none",margin:"0",padding:"0",border:"0",direction:"ltr"});
  document.body.append(clone);
  try{
   clone.textContent=text;clone.getBoundingClientRect();await document.fonts.ready;
   if(![...document.fonts].some(f=>f.status==="loaded"&&f.family.replace(/^["']|["']$/gu,"")===family&&f.weight===String(row.weight)&&(f.style||"normal")===style)||
      !document.fonts.check(`${style} ${row.weight} ${size}px "${family}"`,text))return;
   const range=document.createRange();return build((word:string)=>{clone.textContent=word;range.selectNodeContents(clone);return range.getClientRects().length===1?range.getBoundingClientRect().width*.75:NaN;});
  }finally{clone.remove();}
 }catch{return;}
}
/** Already source-reviewed literal title or labelled item. Existing
 * font/physical-width/mark proof must recompute; only original interior
 * blanks are corrected, preserving source runs and separate date cell. */
export function modelLiteralTitleOrLinkedPreview(node:ResumeNode,witness:NativeSourceTitleAdvanceRow|NativeTexGlueRow,face:ExactFace,width:number,measure:(s:string)=>number):SourceLexicalPreviewRow|undefined{
 const title="tokens" in witness,original=richTextForNode(node),text=node.text;
 if(face.identity.sha256!==witness.assetSha256||nativeAdvanceVersion(face)!==witness.version||face.identity.family!==witness.font||face.identity.weight!==witness.weight||face.identity.italic!==witness.italic||
   width<100||width>600||original.map(r=>r.text).join("")!==text)return;
 if(title?!planNativeSourceTitleAdvance(text,witness,face,width,true):!planAdoptedTexLinkedBullet(node,witness,face))return;
 const shape=(s:string)=>face.font.layout(s,{},"latn",null,"ltr").positions.reduce((a,p)=>a+p.xAdvance,0)*witness.sizePt/face.font.unitsPerEm;
 const space=shape(" "),ordinary=measure(" ");if(!near(space,ordinary,.025))return;
 const tokens=title?witness.tokens:[...text.matchAll(/[^ ]+ (?=\S)/gu)].map(m=>({start:m.index!,end:m.index!+m[0].length,sourceWidthPt:shape(m[0].slice(0,-1)),sourceAdvancePt:shape(m[0])}));
 if(tokens.length<3||title&&tokens.some(t=>!/[\p{L}\p{N}]/u.test(text.slice(t.start,t.end-1))))return;
 const offsets=new Map<number,number>(),runs:RichTextRun[]=[];let cursor=0;
 for(const t of tokens){
  const at=t.end-1,word=text.slice(t.start,at),actual=measure(word),gap=t.sourceAdvancePt-actual;
  if(text[at]!==" "||!near(actual,t.sourceWidthPt,.15)||!near(gap,space,.15)||gap<1||gap>16)return;
  const blank=sliceInlineRuns(original,at,at+1);if(blank.length!==1||blank[0].text!==" "||blank[0].underline||blank[0].strike||blank[0].spacePt!==undefined)return;
  runs.push(...sliceInlineRuns(original,cursor,at),{...blank[0],spacePt:gap});offsets.set(at,gap);cursor=at+1;
 }
 runs.push(...sliceInlineRuns(original,cursor,text.length));
 if(runs.map(r=>r.text).join("")!==text)return;
 const row:NativeAdvanceRow={blockId:witness.blockId,blockSha256:witness.blockSha256,font:witness.font,weight:witness.weight,italic:witness.italic,sizePt:witness.sizePt,assetSha256:witness.assetSha256,version:witness.version,tokens};
 return {row,runs,offsets,...(title?{title:true as const}:{linked:true as const}),lineEnds:[text.length]};
}
export async function loadSourceLexicalPreviewRows(draft:Draft,fetcher?:Parameters<typeof loadNativeAdvanceFace>[1]):Promise<SourceLexicalPreviewRows>{
 const w=sourceLexicalPreviewWitness({...draft,design:draft.design??{}}),out=new Map<string,SourceLexicalPreviewRow>();
 const n=applicableNativeAdvanceWitnesses({...draft,design:draft.design??{}}),sentences=n?.texSentenceGaps?.preview===true?n.texSentenceGaps.rows:[];
 if(!w&&!sentences.length&&!n?.texPlainPreview)return out;
 const nodes=flat(draft.children);
 const faces=new Map<string,Awaited<ReturnType<typeof loadNativeAdvanceFace>>>();
 for(const row of w?.rows??n?.rows.filter(r=>sentences.some(g=>g.blockId===r.blockId)||n.texPlainPreview===true&&r.plainRaggedWidthPt!==undefined)??[]){
  const node=nodes.find(n=>n.id===row.blockId),id=JSON.stringify([row.font,row.weight,row.italic]);if(!node)continue;
  try{
   if(!faces.has(id)){if(!isBundledFont(row.font))await previewRemoteFont(row.font);faces.set(id,await loadNativeAdvanceFace({family:row.font,weight:row.weight,italic:row.italic},fetcher));}
   const exact=faces.get(id),existing=nativeExplicitAdvanceBlanks(node,row);
   if(!exact||exact.identity.sha256!==row.assetSha256||nativeAdvanceVersion(exact)!==row.version||!existing||!planNativeAdvanceFragments(node.text,row,exact,existing))continue;
   const clone=document.createElement("span"),family=row.font+" Resume",size=row.sizePt*96/72,style=row.italic?"italic":"normal";
   Object.assign(clone.style,{position:"fixed",left:"0",top:"0",visibility:"hidden",pointerEvents:"none",display:"inline-block",whiteSpace:"pre",width:"max-content",fontFamily:resumeCssFont(row.font),fontSize:size+"px",fontWeight:String(row.weight),fontStyle:style,fontSynthesis:"none",fontKerning:"normal",textRendering:"geometricPrecision",letterSpacing:"0px",wordSpacing:"0px",fontVariantNumeric:"normal",textSizeAdjust:"none",margin:"0",padding:"0",border:"0",direction:"ltr"});
   document.body.append(clone);
   try{
    clone.textContent=node.text;clone.getBoundingClientRect();await document.fonts.ready;
    if(![...document.fonts].some(f=>f.status==="loaded"&&f.family.replace(/^["']|["']$/gu,"")===family&&f.weight===String(row.weight)&&(f.style||"normal")===style)||
      !document.fonts.check(`${style} ${row.weight} ${size}px "${family}"`,node.text))continue;
    const range=document.createRange(),measure=(word:string)=>{clone.textContent=word;range.selectNodeContents(clone);return range.getClientRects().length===1?range.getBoundingClientRect().width*.75:NaN;};
    const sentence=sentences.find(g=>g.blockId===row.blockId);
    const plain=n?.texPlainPreview===true&&row.plainRaggedWidthPt!==undefined?modelPlainRaggedPreview(node,row,exact,measure,sentence):undefined;
    if(plain){out.set(row.blockId,plain);continue;}
    if(sentence){
     const plan=planAdoptedTexSentenceGaps(richTextForNode(node),sentence,exact);if(!plan)continue;
     const tokens=row.tokens.filter(t=>plan.offsets.has(t.end-1)).map(t=>({...t,sourceAdvancePt:t.sourceWidthPt+plan.offsets.get(t.end-1)!}));
     const offsets=new Map<number,number>();for(const t of tokens){const word=measure(node.text.slice(t.start,t.end-1)),gap=t.sourceAdvancePt-word;if(!near(word,t.sourceWidthPt,.15)||!Number.isFinite(gap)||gap<=measure(" ")||gap>row.sizePt*.65)break;offsets.set(t.end-1,gap);}
     if(offsets.size!==sentence.offsets.length)continue;
     const runs:RichTextRun[]=[];let cursor=0;for(const [at,spacePt] of offsets){runs.push(...sliceInlineRuns(richTextForNode(node),cursor,at),{text:" ",spacePt});cursor=at+1;}runs.push(...sliceInlineRuns(richTextForNode(node),cursor,node.text.length));
     out.set(row.blockId,{row:{...row,tokens},runs,offsets,sentence:true});
    }else{const candidate=modelSourceLexicalPreview(node,row,measure);if(candidate)out.set(row.blockId,candidate);}
   }finally{clone.remove();}
  }catch{/* the ordinary editor remains available */}
 }
 if(n?.texPlainPreview===true){
  for(const witness of [...n.titleRows??[],...n.texLinkedBullets??[]]){
   const node=nodes.find(x=>x.id===witness.blockId);if(!node)continue;
   const width="tokens" in witness?nativeAdoptedMarkedWidthPt(draft.children,draft.design??{},node.id):witness.widthPt;if(width===undefined)continue;
   const face=await loadNativeAdvanceFace({family:witness.font,weight:witness.weight,italic:witness.italic},fetcher);if(!face)continue;
   const model=await withExactBrowserWordMeasure(witness,node.text,measure=>modelLiteralTitleOrLinkedPreview(node,witness,face,width,measure));
   if(model)out.set(node.id,model);
  }
 }
 return out;
}
const paint=(ink:NonNullable<ReturnType<typeof measureNativeAuthoredInk>>)=>ink.flatMap(r=>Array.from(r.text).filter(c=>/\S/u.test(c)).map(c=>[c,r.part,r.face,r.paint]));
/** Independently verify actual source advance closure, same ordinary paper
 * line membership and row geometry, loaded ink and all marks. No line has
 * been forced, and unsupported actual shapes fall back to ordinary flow. */
export function verifySourceLexicalPreviewRow(candidate:HTMLElement,ordinary:HTMLElement,model:SourceLexicalPreviewRow):boolean{
 const a=measureRenderedJoinedWordLines(candidate,true,!!model.title),b=measureRenderedJoinedWordLines(ordinary,false,!!model.title);
 const ai=measureNativeAuthoredInk(candidate,!!model.title),bi=measureNativeAuthoredInk(ordinary,!!model.title),row=model.row,ab=candidate.getBoundingClientRect(),bb=ordinary.getBoundingClientRect();
 if(!a||!b||!ai||!bi||a.text!==b.text||a.text!==model.runs.map(r=>r.text).join("")||a.lines.length!==b.lines.length||
    !near(ab.height,bb.height,.02)||!near(ab.width,bb.width,.02)||
    ![a,b].every(m=>m.face.font===row.font&&m.face.weight===row.weight&&m.face.italic===row.italic&&near(m.sizePt,row.sizePt,.005))||
    ![...ai,...bi].every(r=>(r.part==="body"&&near(r.sizePt,row.sizePt,.02)||model.title&&r.part==="date")&&!!r.paint)||
    JSON.stringify(paint(ai))!==JSON.stringify(paint(bi)))return false;
 if(model.title||model.linked){
   const sameRect=(selector:string)=>{const x=candidate.querySelector<HTMLElement>(selector),y=ordinary.querySelector<HTMLElement>(selector);if(!x||!y)return !x&&!y;const a=x.getBoundingClientRect(),b=y.getBoundingClientRect();return x.textContent===y.textContent&&["left","top","width","height"].every(k=>near(a[k as "left"],b[k as "left"],.02));};
   if(!sameRect(".sheet-dates")||!sameRect(".sheet-marker")||candidate.querySelector(".sheet-trailing-detail")||ordinary.querySelector(".sheet-trailing-detail"))return false;
 }
 for(let i=0;i<a.lines.length;i++){
   const x=a.lines[i],y=b.lines[i];
   if(x.start!==y.start||x.end!==y.end||x.words.length!==y.words.length||
      !near(x.words[0].leftPt,y.words[0].leftPt,.03)||
      x.words.some((v,k)=>v.start!==y.words[k].start||v.end!==y.words[k].end||v.text!==y.words[k].text))return false;
 }
 if(model.lineEnds&&!near(a.lines.length,model.lineEnds.length,0)||model.lineEnds&&a.lines.some((l,i)=>l.end!==model.lineEnds![i]))return false;
 let improved=0;
 for(const t of row.tokens){
   const i=a.lines.findIndex(l=>l.words.some(w=>w.start===t.start));if(i<0)return false;
   const c=a.lines[i].words,d=b.lines[i].words,j=c.findIndex(w=>w.start===t.start);
   if(j<0||j+1>=c.length||c[j+1].start!==t.end||d[j+1].start!==t.end||
     !near(c[j].rightPt-c[j].leftPt,t.sourceWidthPt,.15))return false;
   const delta=Math.abs(c[j+1].leftPt-c[j].leftPt-t.sourceAdvancePt),before=Math.abs(d[j+1].leftPt-d[j].leftPt-t.sourceAdvancePt);
   if(!model.offsets.has(t.end-1))continue;
   if(!near(c[j+1].leftPt-c[j].leftPt,t.sourceAdvancePt,.025)||delta>before+.015)return false;
   if(delta<before-.005)improved++;
 }
 return improved>=(model.title||model.linked?2:model.plainRagged?3:model.sentence?model.offsets.size:3);
}
