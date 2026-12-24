import test from "node:test";
import assert from "node:assert/strict";
import type {PdfFontEvidence} from "./pdf-font-review.ts";
import type {PdfNaturalSpaceMeasure} from "./pdf-explicit-space-review.ts";
import {groupedPdfBullet,proposePdfContinuations,attachPdfContinuation} from "./pdf-continuation-review.ts";
import {proposePdfJoinedBlanks,applyPdfJoinedBlanks,validateMeasuredPdfJoinedBlanks} from "./pdf-joined-blank-review.ts";
import {stageImport} from "../server/import-evidence.ts";
import type {ResumeNode} from "../packages/domain/types.ts";
const face={font:"Noto Sans",weight:400,italic:false},name="NotoSans-Regular";
function fixture(sentence=false){
 const texts=sentence?["A substantial finance team created reliable reports. Another source row explains","the recurring controls for each metric.","A careful analyst created dependable models. Another reviewed process covers","the monthly reporting and controls."]:["• introduced a budget variance library with clear definitions source lineage","and exception routing for each metric.","• another source line maintains reliable reporting controls across teams","without repeated errors during review."];
 const geometry:PdfFontEvidence["pages"][number]["rows"]=[],rows:NonNullable<PdfFontEvidence["visualEvidence"]>["rows"]={},lexicalWords:NonNullable<NonNullable<PdfFontEvidence["visualEvidence"]>["lexicalWords"]>={};
 for(const [i,t] of texts.entries()){
  const id="row"+i,lexical=[...t.matchAll(/\S+/gu)],first=i%2===0,left=first||sentence?40:48,baseline=50+i*12,gaps=lexical.slice(1).map((_,j)=>sentence?(first&&lexical[j][0].endsWith(".")?3.45:2.6):first?(j===0?4:2):2.6);
  const bodyCount=lexical.length-(first&&!sentence?1:0),bodyWidth=first?(550-left-(sentence?0:4)-gaps.reduce((a,b)=>a+b,0))/bodyCount:25;
  let x=left;
  const words=lexical.map((w,j)=>{const widthPt=first&&j===0&&!sentence?4:bodyWidth,start=w.index,end=start+w[0].length,ret={text:w[0],start,end,widthPt,leftPt:x,rightPt:x+widthPt,faceName:name,sizePt:10,paintIndex:i};x=ret.rightPt+(gaps[j]??0);return ret;});
  const bbox=[left,baseline-10,words.at(-1)!.rightPt,baseline] as [number,number,number,number];
  geometry.push({sourceId:id,bbox,measuredSizePt:10});
  rows[id]=[{text:t,start:0,end:t.length,bbox,faceName:name,sizePt:10,paintIndex:i,wordAdvances:words.slice(0,-1).map((w,j)=>({offset:w.end,em:gaps[j]/10}))}];
  lexicalWords[id]=words;
 }
 const raw=texts.map((text,i)=>({sourceId:"row"+i,page:1,kind:"paragraph" as const,runs:[{text}],observedFont:name}));
 const source:PdfFontEvidence={evidence:{format:"pdf",rows:raw},pages:[{page:1,widthPt:595,heightPt:842,rotation:0,rows:geometry}],warnings:[],observedFaceNames:Object.fromEntries(raw.map(r=>[r.sourceId,name])),visualEvidence:{pages:[],rows,lexicalWords}};
 let review={...source.evidence,rows:raw.map(r=>groupedPdfBullet(r)??r)};
 const pairs=proposePdfContinuations(source,review);assert.equal(pairs.length,2);
 for(const pair of pairs)review=attachPdfContinuation(source,review,pair) as typeof review;
 const stage=stageImport(review),flatten=(nodes:ResumeNode[]):ResumeNode[]=>nodes.flatMap(n=>[n,...flatten(n.children??[])]);
 const node=flatten(stage.children).find(n=>n.id===stage.provenance[0].blockId)!;
 node.typography={...face,size:10,align:sentence?"left":"justify"};
 const other=flatten(stage.children).find(n=>n.id===stage.provenance[1].blockId)!;if(sentence)other.typography={...node.typography};
 const words:NonNullable<PdfNaturalSpaceMeasure["words"]>=[],spaces:NonNullable<PdfNaturalSpaceMeasure["spaces"]>=[];let x=0,offset=0;
 for(const [i,id] of ["row0","row1"].entries()){
  if(i)offset++;
  const body=lexicalWords[id].filter(w=>sentence||i!==0||w.start>=2);
  for(const w of body){
   const start=offset+w.start-(i||sentence?0:2),end=offset+w.end-(i||sentence?0:2);
   words.push({start,end,text:w.text,widthPt:w.widthPt,face,sizePt:10,leftPt:x,rightPt:x+w.widthPt});
   spaces.push({offset:end,spacePt:2.6});x+=w.widthPt+2.6;
  }
  offset+=texts[i].length-(i||sentence?0:2);
 }
 spaces.pop();x-=2.6;
 const m:PdfNaturalSpaceMeasure={sourceId:"row0",blockId:node.id,text:node.text,face,sizePt:10,naturalWidthPt:x,naturalSpacePt:2.6,words,spaces};
 const otherWords:NonNullable<PdfNaturalSpaceMeasure["words"]>=[],otherSpaces:NonNullable<PdfNaturalSpaceMeasure["spaces"]>=[];let y=0,joint=0;
 if(sentence)for(const [i,id] of ["row2","row3"].entries()){if(i)joint++;
 for(const w of lexicalWords[id]){const start=joint+w.start,end=joint+w.end;otherWords.push({start,end,text:w.text,widthPt:w.widthPt,face,sizePt:10,leftPt:y,rightPt:y+w.widthPt});otherSpaces.push({offset:end,spacePt:2.6});y+=w.widthPt+2.6;}joint+=texts[i+2].length;}
 otherSpaces.pop();y-=2.6;
 const m2:PdfNaturalSpaceMeasure={sourceId:"row2",blockId:other.id,text:other.text,face,sizePt:10,naturalWidthPt:y,naturalSpacePt:2.6,words:otherWords,spaces:otherSpaces};
 return {source,review,stage,pairs,node,m,m2};
}
test("compressed source-row gaps restore exact internal blank widths while preserving marker and natural continuation separator",()=>{
 const f=fixture(),proposals=proposePdfJoinedBlanks(f.source,f.review,f.stage.provenance,f.stage.children,f.pairs,[f.m]);assert.equal(proposals.length,1);
 const p=proposals[0],boundary=p.sourceLines[0].end;
 assert(p.spaces.length>=3);assert(p.spaces.every(g=>g.spacePt===2&&g.offset<boundary));
 assert.equal(p.sourceLines.length,2);assert.equal(p.sourceLines[1].start,boundary+1);
 assert.equal(p.runs.map(r=>r.text).join(""),f.node.text);assert.equal(p.runs.filter(r=>r.spacePt!==undefined).length,p.spaces.length);
 assert.notDeepEqual(applyPdfJoinedBlanks([f.node],proposals),[f.node]);
 const changed={...f.node,typography:{...f.node.typography!,size:11}};assert.deepEqual(applyPdfJoinedBlanks([changed],proposals),[changed]);
 const actual={text:f.node.text,face,sizePt:10,lines:p.sourceLines.map(({sourceId,...line})=>line)};
 const before=[{id:f.node.id,lineCount:3,segment:0,region:"main"},{id:"other",lineCount:1,segment:0,region:"main"}];
 const after=[{...before[0],lineCount:2,actualWordLines:actual},{...before[1],actualWordLines:undefined}];
 assert(validateMeasuredPdfJoinedBlanks(proposals,before,after));
 const wrong=structuredClone(after);wrong[0].actualWordLines!.lines[0].words.at(-1)!.rightPt+=1;
 assert(!validateMeasuredPdfJoinedBlanks(proposals,before,wrong));
 assert(!validateMeasuredPdfJoinedBlanks(proposals,before,[{...after[0],lineCount:3},after[1]]));
 assert(!validateMeasuredPdfJoinedBlanks(proposals,before,[after[0],{...after[1],lineCount:2}]));
});
test("absent/conflicting source operator words, candidate adjacency or exact face, unreviewed justification and final-line changes reject instead of fitting",()=>{
 for(const change of [
  (f:ReturnType<typeof fixture>)=>{delete f.source.visualEvidence!.lexicalWords!.row0;},
  (f:ReturnType<typeof fixture>)=>{f.source.visualEvidence!.lexicalWords!.row0[1].paintIndex=99;},
  (f:ReturnType<typeof fixture>)=>{f.m.words![0].widthPt+=.11;},
  (f:ReturnType<typeof fixture>)=>{f.m.words![1].leftPt!+=.15;f.m.words![1].rightPt!+=.15;},
  (f:ReturnType<typeof fixture>)=>{f.m.spaces![0].spacePt=3;},
  (f:ReturnType<typeof fixture>)=>{f.node.typography!.font="Inter";},
  (f:ReturnType<typeof fixture>)=>{f.node.typography!.align="left";},
  (f:ReturnType<typeof fixture>)=>{f.source.visualEvidence!.rows.row1[0].wordAdvances![0].em=.30;},
  (f:ReturnType<typeof fixture>)=>{f.node.richText![0].href="https://example.test";},
 ]){const f=fixture();change(f);assert.deepEqual(proposePdfJoinedBlanks(f.source,f.review,f.stage.provenance,f.stage.children,f.pairs,[f.m]),[]);}
});

test("repeated positive literal sentence gaps preserve existing two-line layout and reject independent proof loss",()=>{
 const f=fixture(true),all=[f.m,f.m2],p=proposePdfJoinedBlanks(f.source,f.review,f.stage.provenance,f.stage.children,f.pairs,all);
 assert.equal(p.length,2);assert(p.every(q=>q.basis==="repeated-sentence-gap"&&q.spaces.length===1&&q.spaces[0].spacePt===3.45));
 assert.deepEqual(proposePdfJoinedBlanks(f.source,f.review,f.stage.provenance,f.stage.children,f.pairs,[f.m]),[]);
 const before=p.map(q=>({id:q.blockId,lineCount:2,region:"main"}));
 const after=p.map(q=>({id:q.blockId,lineCount:2,region:"main",actualWordLines:{text:q.runs.map(r=>r.text).join(""),face,sizePt:10,lines:q.sourceLines}}));
 assert(validateMeasuredPdfJoinedBlanks(p,before,after));assert(!validateMeasuredPdfJoinedBlanks(p,before.map((r,i)=>({...r,lineCount:i?2:3})),after));
});
