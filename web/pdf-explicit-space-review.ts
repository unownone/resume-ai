import {historicalPortableFamilies} from "../packages/fonts/historical.ts";
import {matchesCanonicalWideVersion,type PinnedHistoricalWordShape} from "./measure-pinned-historical-words.ts";
import type {MeasuredJoinedWordLines,SourceJoinedWord} from "./pdf-joined-blank-review.ts";
import {resolvePdfReviewedFace} from "./historical-font-review.ts";
import type { PdfFontEvidence } from "./pdf-font-review.ts";
import { exactBundledPdfFace } from "./pdf-font-review.ts";
import type { ImportEvidence } from "../server/import-evidence.ts";
import type { ResumeNode,RichTextRun,Typography } from "../packages/domain/types.ts";
import {safeInlineSpace,safeHref,hasLinkedInlineSpaceContext} from "../packages/domain/rich-text.ts";

type Face=Required<Pick<Typography,"font"|"weight"|"italic">>;
type Witness={offset:number;spacePt:number;linked:boolean;href?:string;basis:"glyph-advance"|"adjacent-operator-gap"};
export type ExactSourceSpaces={sourceId:string;page:number;faceName:string;sizePt:number;widthPt:number;spaces:Witness[];wideSeparators?:number[]};
const equal=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const finite=(n:number)=>Number.isFinite(n);
const bounded=(n:number,min:number,max:number)=>finite(n)&&n>=min&&n<=max;
const round=(n:number)=>Math.round(n*10000)/10000;
const rawText=(row:ImportEvidence["rows"][number])=>row.runs.map(r=>r.text).join("");

/** Every lexical ASCII blank must be measured. An inter-operator space is
 * accepted only as exactly one omitted source space between uniquely bound
 * adjacent glyph spans at the same size/face/baseline, never by proportion.
 * No inference from desired wrapping, output width, or CSS. */
export function provePdfSourceSpaces(source:PdfFontEvidence,id:string):ExactSourceSpaces|undefined{
 const rows=source.evidence.rows.filter(r=>r.sourceId===id),spans=source.visualEvidence?.rows[id];
 if(rows.length!==1||!spans?.length||spans.length>64)return;
 const row=rows[0],page=source.pages.find(p=>p.page===row.page&&!p.rotation),geometry=page?.rows.find(r=>r.sourceId===id),size=geometry?.measuredSizePt;
 if(!page||!geometry||!size||!bounded(size,6,24))return;
 const text=rawText(row),face=spans[0].faceName;
 const observedName=source.observedFaceNames?.[id]??row.observedFont;
 if(!face||!observedName||!equal(exactBundledPdfFace(face),exactBundledPdfFace(observedName))||!exactBundledPdfFace(face)||
  text!==text.trim()||text.length>2000||spans.some(s=>s.faceName!==face||s.sizePt!==size||!Number.isInteger(s.paintIndex)))return;
 const wanted:number[]=[];for(let i=1;i<text.length-1;i++)if(text[i]===" "&&!/\s/u.test(text[i-1])&&!/\s/u.test(text[i+1]))wanted.push(i);
 if(wanted.length<2||[...text.matchAll(/\s/gu)].length!==wanted.length)return;
 const links=new Map<number,{href:string;run:number;exact:boolean}>();let cursor=0;
 for(const [runIndex,run] of row.runs.entries()){
  if(run.link)for(let i=0;i<run.text.length;i++)links.set(cursor+i,{href:run.link.href,run:runIndex,exact:run.link.evidence==="exact-annotation-span"});
  cursor+=run.text.length;
 }
 const actual=new Map<number,Witness>(),wide:Witness[]=[];
 const add=(offset:number,spacePt:number,basis:Witness["basis"])=>{
  if(!wanted.includes(offset)||actual.has(offset)||safeInlineSpace(round(spacePt))===undefined)return false;
  const ordinary=bounded(spacePt,size*.15,size*.65);
  // A wider separator is a distinct source witness, never an extension of
  // ordinary word-space tolerances. Only actual inter-operator gaps in a
  // bounded em range can be corroborated; a glyph-space or isolated outlier
  // may not introduce a separator.
  if(!ordinary&&(basis!=="adjacent-operator-gap"||!bounded(spacePt,size*.75,size*1.5)))return false;
  const link=links.get(offset),before=links.get(offset-1),after=links.get(offset+1);
  const href=link?.exact&&safeHref(link.href)===link.href&&before?.run===link.run&&after?.run===link.run&&before.href===link.href&&after.href===link.href?link.href:undefined;
  const witness={offset,spacePt:round(spacePt),linked:!!link,...(href?{href}:{}),basis};
  if(!ordinary){
   // An unlinked separator may sit between two independent safe annotations,
   // but cannot split one label or depend on an ambiguous link boundary.
   if(link||before&&(!before.exact||safeHref(before.href)!==before.href)||after&&(!after.exact||safeHref(after.href)!==after.href)||before&&after&&before.href===after.href)return false;
   wide.push(witness);
  }
  actual.set(offset,witness);return true;
 };
 let last:typeof spans[number]|undefined;
 for(const span of spans){
  const b=span.bbox;
  if(!b.every(finite)||b[2]<=b[0]||Math.abs(b[3]-geometry.bbox[3])>.025||
    !Number.isInteger(span.start)||!Number.isInteger(span.end)||span.end<=span.start||span.end>text.length||text.slice(span.start,span.end)!==span.text)return;
  if(!last){if(span.start!==0||Math.abs(b[0]-geometry.bbox[0])>.025)return;}
  else {
   if(span.start<last.end||b[0]<last.bbox[2]-.025)return;
   if(span.start!==last.end){
    // Different complete source commands, one actual lexical blank.
    if(span.start!==last.end+1||text[last.end]!==" "||last.paintIndex===span.paintIndex||
      !add(last.end,b[0]-last.bbox[2],"adjacent-operator-gap"))return;
   }
  }
  for(const witness of span.wordAdvances??[]){
   if(!Number.isInteger(witness.offset)||witness.offset<=span.start||witness.offset>=span.end-1||
     !add(witness.offset,witness.em*size,"glyph-advance"))return;
  }
  last=span;
 }
 if(!last||last.end!==text.length||Math.abs(last.bbox[2]-geometry.bbox[2])>.5||
   actual.size!==wanted.length||wanted.some(i=>!actual.has(i)))return;
 if(wide.length){
  if(wide.length<2||Math.max(...wide.map(w=>w.spacePt))-Math.min(...wide.map(w=>w.spacePt))>.025||
   /[|¦‖]/u.test(text)||text.split(" ").some(word=>/^(?:[•·/—–]+)$/u.test(word))||
   [...links.values()].some(link=>!link.exact||safeHref(link.href)!==link.href))return;
 }else if(wanted.length<3)return;
 return {sourceId:id,page:page.page,faceName:face,sizePt:size,widthPt:geometry.bbox[2]-geometry.bbox[0],spaces:wanted.map(i=>actual.get(i)!),...(wide.length?{wideSeparators:wide.map(w=>w.offset)}:{})};
}

export type PdfNaturalWordMeasure={start:number;end:number;text:string;widthPt:number;face:Face;sizePt:number;leftPt?:number;rightPt?:number};
export type PdfNaturalSpaceMeasure={sourceId:string;blockId:string;text:string;face:Face;sizePt:number;naturalWidthPt:number;naturalSpacePt:number;words?:PdfNaturalWordMeasure[];spaces?:{offset:number;spacePt:number}[]};
type WordEvidence={basis:"complete-word-advances"|"historical-pinned-word-advances"|"version-pinned-word-advances";words:number;maxWordDeltaPt:number;sourceWordWidthPt:number;candidateWordWidthPt:number;nonspaceResidualPt:number;sourceClosurePt:number;candidateClosurePt:number;predictedResidualPt:number};
export type PdfExplicitSpaceProposal={sourceId:string;blockId:string;spaces:Witness[];unrepresentableLinked:Witness[];predictedAllWidthPt:number;predictedPartialWidthPt:number;sourceWidthPt:number;wordEvidence?:WordEvidence;historicalWideEdges?:{face:Face;sizePt:number;text:string;words:SourceJoinedWord[]};originalRuns:RichTextRun[];originalTypography?:Typography;runs:RichTextRun[]};
const flat=(nodes:readonly ResumeNode[]):ResumeNode[]=>nodes.flatMap(n=>[n,...flat(n.children??[])]);
function hrefs(runs:readonly {text:string;href?:string}[]){return runs.flatMap(r=>Array.from({length:r.text.length},()=>r.href??null));}

// Predeclared independent subpixel limits: each complete word <=.10pt;
// each whole line decomposition <=.25pt. This is stronger than aggregate
// natural-width-only matching: every nonspace advance and every blank has
// its own witness. It never adjusts any glyph/space by the residual.
const WORD_TOLERANCE_PT=.10,DECOMPOSITION_TOLERANCE_PT=.25;
export function proveCompletePdfWordWidths(source:PdfFontEvidence,proof:ExactSourceSpaces,m:PdfNaturalSpaceMeasure):WordEvidence|undefined{
 const expected=[...m.text.matchAll(/\S+/gu)],sourceWords=source.visualEvidence?.lexicalWords?.[proof.sourceId],actual=m.words;
 const observations=source.visualEvidence?.rows[proof.sourceId],geometry=source.pages.find(p=>p.page===proof.page)?.rows.find(r=>r.sourceId===proof.sourceId);
 if(!sourceWords||!actual||!observations||!geometry||!expected.length||expected.length>128||
   expected.length!==sourceWords.length||expected.length!==actual.length||expected.length!==proof.spaces.length+1)return;
 let sourceWordWidth=0,candidateWordWidth=0,maxWordDelta=0;
 for(const [i,word] of sourceWords.entries()){
  const lexical=expected[i],measured=actual[i];
  if(word.start!==lexical.index||word.end!==word.start+lexical[0].length||word.text!==lexical[0]||
   measured.start!==word.start||measured.end!==word.end||measured.text!==word.text||
   word.faceName!==proof.faceName||word.sizePt!==proof.sizePt||measured.sizePt!==proof.sizePt||!equal(measured.face,m.face)||
   !bounded(word.widthPt,.1,1000)||!bounded(measured.widthPt,.1,1000)||
   !finite(word.leftPt)||!finite(word.rightPt)||Math.abs(word.rightPt-word.leftPt-word.widthPt)>.0002||
   Math.abs(word.widthPt-measured.widthPt)>WORD_TOLERANCE_PT)return;
  const span=observations.filter(s=>s.paintIndex===word.paintIndex&&s.faceName===word.faceName&&s.sizePt===word.sizePt&&s.start<=word.start&&s.end>=word.end);
  if(span.length!==1||word.leftPt<span[0].bbox[0]-.025||word.rightPt>span[0].bbox[2]+.5)return;
  if(i===0){if(Math.abs(word.leftPt-geometry.bbox[0])>.025)return;}
  else{
   const prior=sourceWords[i-1],blank=proof.spaces[i-1];
   if(blank.offset!==prior.end||word.start!==prior.end+1||Math.abs(word.leftPt-prior.rightPt-blank.spacePt)>.025)return;
  }
  if(i===sourceWords.length-1&&Math.abs(word.rightPt-geometry.bbox[2])>.5)return;
  sourceWordWidth+=word.widthPt;candidateWordWidth+=measured.widthPt;maxWordDelta=Math.max(maxWordDelta,Math.abs(word.widthPt-measured.widthPt));
 }
 const sourceSpaces=proof.spaces.reduce((sum,e)=>sum+e.spacePt,0),candidateSpaces=proof.spaces.length*m.naturalSpacePt;
 const sourceClosure=sourceWordWidth+sourceSpaces-proof.widthPt,candidateClosure=candidateWordWidth+candidateSpaces-m.naturalWidthPt;
 if(Math.abs(sourceClosure)>DECOMPOSITION_TOLERANCE_PT||Math.abs(candidateClosure)>DECOMPOSITION_TOLERANCE_PT)return;
 const nonspaceResidual=candidateWordWidth-sourceWordWidth;
 const predictedResidual=m.naturalWidthPt+sourceSpaces-candidateSpaces-proof.widthPt;
 if(Math.abs(predictedResidual-(nonspaceResidual+sourceClosure-candidateClosure))>.025)return;
 return {basis:"complete-word-advances",words:expected.length,maxWordDeltaPt:round(maxWordDelta),sourceWordWidthPt:round(sourceWordWidth),candidateWordWidthPt:round(candidateWordWidth),nonspaceResidualPt:round(nonspaceResidual),sourceClosurePt:round(sourceClosure),candidateClosurePt:round(candidateClosure),predictedResidualPt:round(predictedResidual)};
}

/** A distinct, stronger proof for repeated wide source operator separators
 * when the exact historical font has independently verified outline advances
 * but the actual browser rounds an individual word differently. The .10pt
 * word-shape tolerance remains unchanged. Actual DOM natural word/gap edges
 * must independently close and predicted source edges must already meet the
 * existing .75pt rendered-position guard; final actual edges are remeasured. */
export function provePinnedHistoricalWideWords(source:PdfFontEvidence,proof:ExactSourceSpaces,m:PdfNaturalSpaceMeasure,shape:PinnedHistoricalWordShape){
 const family=historicalPortableFamilies[m.face.font],pinned=family?.faces.find(f=>f.weight===m.face.weight&&f.style===(m.face.italic?"italic":"normal"));
 const canonical=!family&&matchesCanonicalWideVersion(source,proof.sourceId,shape);
 if(!proof.wideSeparators?.length||!canonical&&(!pinned||shape.assetSha256!==pinned.sha256)||shape.text!==m.text||!equal(shape.face,m.face)||shape.sizePt!==m.sizePt||
    !equal(m.face,resolvePdfReviewedFace(source,[proof.sourceId],proof.faceName,m.face.font)))return;
 const src=source.visualEvidence?.lexicalWords?.[proof.sourceId],actual=m.words,spaces=m.spaces;
 if(!src||!actual||!spaces||src.length!==actual.length||src.length!==shape.words.length||spaces.length!==proof.spaces.length||src.length!==spaces.length+1)return;
 // Reuse exactly the same independent source lexical/paint geometry and
 // unchanged .10pt word tolerance, but for measured static face advances.
 const shapedWidth=shape.words.reduce((n,w)=>n+w.widthPt,0)+proof.spaces.length*m.naturalSpacePt;
 const outline=proveCompletePdfWordWidths(source,proof,{...m,naturalWidthPt:shapedWidth,words:shape.words.map(w=>({...w,face:m.face,sizePt:m.sizePt}))});
 if(!outline)return;
 const near=(a:number,b:number,t=.025)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=t;
 const first=src[0].leftPt,expected=[...m.text.matchAll(/\S+/gu)];let predicted=first,actualWidth=0,actualSpaces=0;
 for(const [i,w] of actual.entries()){
  const sourceWord=src[i],token=expected[i];
  if(!token||w.text!==token[0]||w.text!==sourceWord.text||w.start!==sourceWord.start||w.end!==sourceWord.end||!equal(w.face,m.face)||w.sizePt!==m.sizePt||
     w.leftPt===undefined||w.rightPt===undefined||!bounded(w.widthPt,.1,1000)||!near(w.rightPt-w.leftPt,w.widthPt,.025)||
     !near(predicted,sourceWord.leftPt,.75)||!near(predicted+w.widthPt,sourceWord.rightPt,.75))return;
  if(i===0&&!near(w.leftPt,0))return;
  if(i>0){const blank=spaces[i-1],prior=actual[i-1];if(blank.offset!==proof.spaces[i-1].offset||!bounded(blank.spacePt,m.sizePt*.15,m.sizePt*.65)||
    !near(blank.spacePt,m.naturalSpacePt,.025)||prior.rightPt===undefined||!near(w.leftPt-prior.rightPt,blank.spacePt))return;actualSpaces+=blank.spacePt;}
  actualWidth+=w.widthPt;predicted+=w.widthPt+(proof.spaces[i]?.spacePt??0);
 }
 if(!near(actual.at(-1)!.rightPt!,m.naturalWidthPt)||!near(actualWidth+actualSpaces,m.naturalWidthPt,DECOMPOSITION_TOLERANCE_PT))return;
 const candidateClosure=actualWidth+actualSpaces-m.naturalWidthPt,predictedResidual=m.naturalWidthPt+proof.spaces.reduce((n,x)=>n+x.spacePt,0)-actualSpaces-proof.widthPt;
 if(!near(predictedResidual,actualWidth-outline.sourceWordWidthPt+outline.sourceClosurePt-candidateClosure))return;
 const evidence:WordEvidence={...outline,basis:canonical?"version-pinned-word-advances":"historical-pinned-word-advances",candidateWordWidthPt:round(actualWidth),
   nonspaceResidualPt:round(actualWidth-outline.sourceWordWidthPt),candidateClosurePt:round(candidateClosure),predictedResidualPt:round(predictedResidual)};
 return {evidence,edges:{face:m.face,sizePt:m.sizePt,text:m.text,words:src.map(w=>({start:w.start,end:w.end,text:w.text,leftPt:w.leftPt,rightPt:w.rightPt}))}};
}

/** Pure local review proposal for an unchanged single source row. The
 * measured actual selected face's untracked natural full text/blank widths
 * must reproduce the independently observed source width using every source
 * blank. Linked blanks are representable only within the exact same source
 * annotated label, with visible same-href text on both candidate sides.
 * Any unsupported linked blank remains intact and explicitly disclosed. */
export function proposePdfExplicitSpaces(source:PdfFontEvidence,review:ImportEvidence,refs:readonly {sourceId:string;blockId:string;page?:number}[],nodes:readonly ResumeNode[],measurements:readonly PdfNaturalSpaceMeasure[],pinnedShapes:ReadonlyMap<string,PinnedHistoricalWordShape>=new Map()):PdfExplicitSpaceProposal[]{
 if(review.format!=="pdf")return [];
 return measurements.flatMap(m=>{
  const proof=provePdfSourceSpaces(source,m.sourceId),original=source.evidence.rows.find(r=>r.sourceId===m.sourceId),row=review.rows.find(r=>r.sourceId===m.sourceId);
  const matches=refs.filter(r=>r.sourceId===m.sourceId&&r.blockId===m.blockId&&r.page===proof?.page),node=flat(nodes).find(n=>n.id===m.blockId);
  if(!proof||!original||!row||!equal(original,row)||row.kind!=="paragraph"||row.date||row.detail||!node||matches.length!==1||
   node.type!=="paragraph"||node.hidden||node.children?.length||node.trailingDetail||node.dates||node.text!==m.text||m.text!==rawText(row)||
   measurements.filter(x=>x.sourceId===m.sourceId||x.blockId===m.blockId).length!==1||!node.richText||!equal(hrefs(node.richText),hrefs(row.runs.map(r=>({text:r.text,href:r.link?.href}))))||
   !equal(m.face,resolvePdfReviewedFace(source,[m.sourceId],proof.faceName,m.face.font))||m.sizePt!==proof.sizePt||node.typography?.font!==m.face.font||node.typography.weight!==m.face.weight||
   !!node.typography.italic!==m.face.italic||node.typography.size!==m.sizePt||(node.typography.letterSpacing??0)!==0||
   node.typography.align==="justify"||node.typography.underline||node.typography.strike||
   !bounded(m.naturalWidthPt,1,10000)||!bounded(m.naturalSpacePt,m.sizePt*.15,m.sizePt*.65))return [];
  if(node.richText.some(r=>r.spacePt!==undefined||r.sizePt!==undefined||r.bold||r.italic))return [];
  const predicted=m.naturalWidthPt+proof.spaces.reduce((sum,e)=>sum+e.spacePt-m.naturalSpacePt,0);
  // Wide separators require the stronger complete lexical decomposition
  // even if the aggregate happens to close. No inferred spacing from a
  // measured candidate width alone, and no relaxation for ordinary spaces.
  const requiresWords=!!proof.wideSeparators?.length||Math.abs(predicted-proof.widthPt)>.35;
  const direct=requiresWords?proveCompletePdfWordWidths(source,proof,m):undefined;
  const shape=pinnedShapes.get(m.blockId),pinned=requiresWords&&!direct&&shape?provePinnedHistoricalWideWords(source,proof,m,shape):undefined;
  const wordEvidence=direct??pinned?.evidence;
  if(requiresWords&&!wordEvidence)return [];
  const candidateHrefs=hrefs(node.richText);
  const markable=(e:Witness)=>!e.linked||!!e.href&&candidateHrefs[e.offset-1]===e.href&&candidateHrefs[e.offset]===e.href&&candidateHrefs[e.offset+1]===e.href;
  const marks=proof.spaces.filter(e=>markable(e)&&Math.abs(e.spacePt-m.naturalSpacePt)>.025),
    unrepresentable=proof.spaces.filter(e=>!markable(e)&&Math.abs(e.spacePt-m.naturalSpacePt)>.025);
  if(!marks.length||pinned&&unrepresentable.length)return [];
  const partial=m.naturalWidthPt+marks.reduce((sum,e)=>sum+e.spacePt-m.naturalSpacePt,0);
  // In the independently word-proved lane only the remaining blank adjustment
  // can be uncertain; the separately measured nonspace residual is disclosed.
  if(wordEvidence?Math.abs(partial-predicted)>.5:Math.abs(partial-proof.widthPt)>.5)return [];
  const byOffset=new Map(marks.map(e=>[e.offset,e])),runs:RichTextRun[]=[];
  let offset=0;
  for(const run of node.richText){
   if(run.text.length===0)continue;
   let start=0;
   for(let i=0;i<run.text.length;i++){
    const e=byOffset.get(offset+i);if(!e)continue;
    if(run.text[i]!==" "||run.href!==e.href||run.bold||run.italic||run.underline||run.strike||run.sizePt!==undefined)return [];
    if(i>start)runs.push({...run,text:run.text.slice(start,i)});
    runs.push({text:" ",spacePt:e.spacePt,...(e.href?{href:e.href}:{})});start=i+1;
   }
   if(start<run.text.length)runs.push({...run,text:run.text.slice(start)});offset+=run.text.length;
  }
  if(runs.length>40||runs.map(r=>r.text).join("")!==node.text||!equal(hrefs(runs),candidateHrefs)||
   runs.some((_,i)=>!hasLinkedInlineSpaceContext(runs,i)))return [];
  return [{sourceId:m.sourceId,blockId:m.blockId,spaces:marks,unrepresentableLinked:unrepresentable,predictedAllWidthPt:predicted,
    predictedPartialWidthPt:partial,sourceWidthPt:proof.widthPt,...(wordEvidence?{wordEvidence}:{}),...(pinned?{historicalWideEdges:pinned.edges}:{}),originalRuns:structuredClone(node.richText),originalTypography:structuredClone(node.typography),runs}];
 });
}

/** Apply only an exact unchanged reviewed candidate row, never a coincident
 * block ID after content, link, formatting, or typography edits. */
export function applyPdfExplicitSpaces(nodes:readonly ResumeNode[],proposals:readonly PdfExplicitSpaceProposal[]):ResumeNode[]{
 return nodes.map(node=>{
  const matches=proposals.filter(p=>p.blockId===node.id),p=matches.length===1?matches[0]:undefined;
  const safe=p&&node.type==="paragraph"&&!node.hidden&&!node.children?.length&&!node.dates&&!node.trailingDetail&&
   equal(node.richText,p.originalRuns)&&equal(node.typography,p.originalTypography)&&node.text===p.runs.map(r=>r.text).join("")&&
   equal(hrefs(p.runs),hrefs(p.originalRuns))&&!p.runs.some((_,i)=>!hasLinkedInlineSpaceContext(p.runs,i));
  return {...node,...(safe?{richText:structuredClone(p.runs)}:{}),...(node.children?{children:applyPdfExplicitSpaces(node.children,proposals)}:{})};
 });
}

/** Multi-run and linked rows intentionally lack the single-text-node ink
 * witness. Full actual visual line count is the independent wrap witness.
 * The complete row sequence and every unaffected line count must persist. */
export function validateMeasuredPdfExplicitSpaces(proposals:readonly Pick<PdfExplicitSpaceProposal,"blockId"|"historicalWideEdges">[],before:readonly {id:string;lineCount?:number;segment?:number;region?:string}[],after:readonly {id:string;lineCount?:number;segment?:number;region?:string;actualWordLines?:MeasuredJoinedWordLines}[]):boolean{
 if(before.length!==after.length||new Set(before.map(m=>m.id)).size!==before.length||new Set(after.map(m=>m.id)).size!==after.length)return false;
 const selected=new Set(proposals.map(p=>p.blockId));
 if(selected.size!==proposals.length)return false;
 if(before.some((m,i)=>m.id!==after[i].id||m.segment!==after[i].segment||m.region!==after[i].region||(!selected.has(m.id)&&m.lineCount!==after[i].lineCount)))return false;
 return proposals.every(p=>{
  const m=after.find(m=>m.id===p.blockId);if(m?.lineCount!==1)return false;
  if(!p.historicalWideEdges)return true;
  const e=p.historicalWideEdges,actual=m.actualWordLines,line=actual?.lines[0];
  if(!actual||actual.text!==e.text||!equal(actual.face,e.face)||actual.sizePt!==e.sizePt||actual.lines.length!==1||line?.words.length!==e.words.length)return false;
  return e.words.every((w,i)=>{const a=line.words[i];return w.start===a.start&&w.end===a.end&&w.text===a.text&&[a.leftPt,a.rightPt].every(Number.isFinite)&&
   Math.abs(a.leftPt-w.leftPt)<=.75&&Math.abs(a.rightPt-w.rightPt)<=.75;});
 });
}
