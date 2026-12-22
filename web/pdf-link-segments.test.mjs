import test from "node:test";
import assert from "node:assert/strict";
import {exactPdfLinkSubstring,readExactPdfLinkSegments} from "./pdf-link-segments.ts";
import {appendPdfPage,emptyPdfEvidence,mergeVerifiedLinkSpans} from "./pdf-import-evidence.ts";

const OPS={beginText:1,endText:2,setFont:3,setTextMatrix:4,showText:5,setFillRGBColor:6,transform:7,setCharSpacing:8,save:9,restore:10,setWordSpacing:11,setHScale:12,setTextRise:13,setTextRenderingMode:14};
const glyph=unicode=>({unicode,width:500,isInFont:true});
const segmentCommands=[["beginText"],["setFont",["face",10]],
  ["setTextMatrix",[[1,0,0,1,40,760]]],["showText",[Array.from("First",glyph)]],
  ["setTextMatrix",[[1,0,0,1,68,760]]],["showText",[[...Array.from("linked",glyph),-300,...Array.from("phrase",glyph)]]],
  ["setTextMatrix",[[1,0,0,1,134,760]]],["showText",[Array.from("last",glyph)]],["endText"]];
const operatorList=rows=>({fnArray:rows.map(([op])=>OPS[op]),argsArray:rows.map(([,arg])=>arg)});
const font=()=>({fontMatrix:[.001,0,0,.001,0,0],vertical:false,isType3Font:false});
const exact=readExactPdfLinkSegments(operatorList(segmentCommands),OPS,font);
const item={str:"First linked phrase last",transform:[10,0,0,10,40,760],fontName:"face",width:114,height:10,hasEOL:true};
const annotation={subtype:"Link",url:"https://example.com?a=1&b=2",rect:[67,757,132,772]};
const page=(overrides={})=>({number:1,width:595,height:842,rotation:0,items:[item],annotations:[annotation],fonts:new Map(),convert:(x,y)=>[x,842-y],...overrides});
const evidence=(overrides={})=>{const out=emptyPdfEvidence();appendPdfPage(out,page(overrides));return out;};

test("whole showText glyph advances prove exactly one partial link span in a merged text item",()=>{
  assert.equal(exact.length,3);
  assert.deepEqual(exact[1],{text:"linked phrase",fontId:"face",size:10,x:68,y:760,endX:131});
  assert.deepEqual(exactPdfLinkSubstring(item,annotation.rect,exact),{start:6,end:19});
  const before=evidence(),after=evidence({segments:exact});
  assert(before.warnings.some(w=>w.code==="link_range_requires_review"));
  assert(!after.warnings.some(w=>w.code==="link_range_requires_review"));
  assert.deepEqual(after.evidence.rows[0].runs,[{text:"First "},
    {text:"linked phrase",link:{href:annotation.url,evidence:"exact-annotation-span"}},{text:" last"}]);
  const merged=mergeVerifiedLinkSpans(before,after);
  assert.deepEqual(merged,after);
  assert.equal(mergeVerifiedLinkSpans(after,before),after);
});

test("no estimated partial annotation, duplicate text, overlapping command, unsafe URI, multi-rectangle annotation or second annotation",()=>{
  for(const overrides of [
    {items:[{...item,str:"First linked phrase linked phrase"}]},
    {annotations:[{...annotation,rect:[70,757,131,772]}]},
    {annotations:[{...annotation,rect:[67,757,129,772]}]},
    {annotations:[{...annotation,unsafeUrl:"javascript:evil()"}]},
    {annotations:[{...annotation,unsafeUrl:"https:\\example.com"}]},
    {annotations:[{...annotation,unsafeUrl:"https://credentials@example.com"}]},
    {annotations:[{...annotation,quadPoints:[68,760,131,760]}]},
    {annotations:[annotation,{...annotation,url:"https://example.com/conflicting",rect:[80,758,100,772]}]},
    {annotations:[annotation,{...annotation,unsafeUrl:"javascript:evil()",rect:[80,758,100,772]}]},
  ]){
    const rejected=evidence({segments:exact,...overrides});
    assert(!rejected.evidence.rows[0].runs.some(r=>r.link),JSON.stringify(overrides));
    assert(rejected.warnings.some(w=>w.code==="link_range_requires_review"||w.code==="unsupported_link_annotation"));
  }
  assert.equal(exactPdfLinkSubstring(item,annotation.rect,[...exact,{...exact[0],x:100,endX:123}]),undefined);
});

test("operators outside the verified simple horizontal lane fail closed",()=>{
  const unsupported=[
    [...segmentCommands.slice(0,2),["setCharSpacing",[.01]],...segmentCommands.slice(2)],
    [...segmentCommands.slice(0,2),["setWordSpacing",[1]],...segmentCommands.slice(2)],
    [...segmentCommands.slice(0,2),["setHScale",[95]],...segmentCommands.slice(2)],
    [...segmentCommands.slice(0,2),["setTextRise",[1]],...segmentCommands.slice(2)],
    [...segmentCommands.slice(0,2),["setTextRenderingMode",[3]],...segmentCommands.slice(2)],
    [["transform",[1,0,0,1,1,0]],...segmentCommands],
    [...segmentCommands.slice(0,2),["showText",[[glyph("x")]]],...segmentCommands.slice(2)],
  ];
  for(const ops of unsupported)assert.deepEqual(readExactPdfLinkSegments(operatorList(ops),OPS,font),[]);
  assert.deepEqual(readExactPdfLinkSegments(operatorList(segmentCommands),OPS,()=>({...font(),vertical:true})),[]);
  assert.deepEqual(readExactPdfLinkSegments(operatorList(segmentCommands),OPS,()=>({...font(),fontMatrix:[.002,0,0,.001,0,0]})),[]);
  assert.deepEqual(readExactPdfLinkSegments(operatorList(segmentCommands),OPS,()=>undefined),[]);
});

test("optional proof cannot replace text, row coordinates, or prior link targets",()=>{
  const before=evidence(),after=evidence({segments:exact});
  const changedText=structuredClone(after);changedText.evidence.rows[0].runs[0].text="Changed ";
  assert.equal(mergeVerifiedLinkSpans(before,changedText),before);
  const changedGeometry=structuredClone(after);changedGeometry.pages[0].rows[0].bbox[0]++;
  assert.equal(mergeVerifiedLinkSpans(before,changedGeometry),before);
  const changedLink=structuredClone(after);changedLink.evidence.rows[0].runs[1].link.href="https://example.com/replaced";
  assert.equal(mergeVerifiedLinkSpans(after,changedLink),after);
});

test("any disagreement elsewhere in the independent metadata pass rejects all new spans",()=>{
  const other={...item,str:"Separate unchanged text",transform:[10,0,0,10,40,730],width:110};
  const base=evidence({items:[item,other]});
  const verified=evidence({items:[item,other],segments:exact});
  verified.evidence.rows[1].runs[0].text="Not the same text";
  assert.equal(mergeVerifiedLinkSpans(base,verified),base);
});
