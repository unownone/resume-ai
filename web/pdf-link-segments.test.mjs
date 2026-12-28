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
  assert.deepEqual(exact[1],{text:"linked phrase",fontId:"face",size:10,x:68,y:760,endX:131,paintIndex:5,wordAdvances:[{offset:6,em:.3}]});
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
    [["transform",[0,1,-1,0,0,0]],...segmentCommands],
    [["transform",[2,0,0,1,0,0]],...segmentCommands],
    [["showText",[[glyph("x")]]],...segmentCommands],
  ];
  for(const ops of unsupported)assert.deepEqual(readExactPdfLinkSegments(operatorList(ops),OPS,font),[]);
  assert.deepEqual(readExactPdfLinkSegments(operatorList(segmentCommands),OPS,()=>({...font(),vertical:true})),[]);
  assert.deepEqual(readExactPdfLinkSegments(operatorList(segmentCommands),OPS,()=>({...font(),fontMatrix:[.002,0,0,.001,0,0]})),[]);
  assert.deepEqual(readExactPdfLinkSegments(operatorList(segmentCommands),OPS,()=>undefined),[]);
});

test("pure translation CTM and moveText recover exact segments and trailing punctuation links",()=>{
  const texOps={...OPS,moveText:15,setLeadingMoveText:16,nextLine:17,setLeading:18};
  const texList=operatorList([
    ["save"],
    ["transform",[1,0,0,1,72,769.89]],
    ["setFillRGBColor",["#e6664c"]],
    ["beginText"],
    ["setFont",["face",10]],
    ["moveText",[-44.64,12.84]],
    ["showText",[Array.from("example.org",glyph)]],
    ["endText"],
    ["restore"],
  ]);
  texList.fnArray=texList.fnArray.map((v,i)=>["save","transform","setFillRGBColor","beginText","setFont","moveText","showText","endText","restore"][i]==="moveText"?texOps.moveText:v);
  const segs=readExactPdfLinkSegments(texList,texOps,font);
  assert.equal(segs.length,1);
  assert.equal(segs[0].text,"example.org");
  assert.equal(segs[0].color,"#e6664c");
  assert(Math.abs(segs[0].x-(72-44.64))<0.001);
  assert(Math.abs(segs[0].y-(769.89+12.84))<0.001);
  const commaItem={str:"at example.org, and",transform:[10,0,0,10,segs[0].x-15,segs[0].y],fontName:"face",width:95,height:10,hasEOL:true};
  assert.deepEqual(exactPdfLinkSubstring(commaItem,[segs[0].x-0.5,segs[0].y-2,segs[0].endX+0.5,segs[0].y+10],segs),{start:3,end:14});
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

import {exactPdfItemColor,exactPdfItemColorSpans} from "./pdf-link-segments.ts";
test("separately painted bullet and body prove source ink without inferring a marker or gap color",()=>{
 const item={str:"• Body",fontName:"f",transform:[10,0,0,10,40,100],width:35};
 const segments=[{text:"•",fontId:"f",size:10,x:40,y:100,endX:46,color:"#000000"},{text:"Body",fontId:"f",size:10,x:51,y:100,endX:75,color:"#000000"}];
 assert.equal(exactPdfItemColor(item,segments),"#000000");
 assert.deepEqual(exactPdfItemColorSpans(item,segments).map(s=>[s.start,s.end,s.color]),[[0,1,"#000000"],[2,6,"#000000"]]);
 const mixed=[segments[0],{...segments[1],color:"#175b83"}];assert.equal(exactPdfItemColor(item,mixed),undefined);assert.equal(exactPdfItemColorSpans(item,mixed)[1].color,"#175b83");
 assert.equal(exactPdfItemColorSpans(item,[...segments,{...segments[1]}]),undefined);
 assert.equal(exactPdfItemColorSpans(item,[segments[0],{...segments[1],x:46}]),undefined);
 assert.equal(exactPdfItemColorSpans({...item,str:"• Lost Body"},segments),undefined);
});

test("bounded wide TJ gap splits exact glyph segments before matching coalesced item, not inferred ink",()=>{
 const commands=[["beginText"],["setFont",["f",10]],["setFillRGBColor",["#192b3b"]],
  ["setTextMatrix",[[1,0,0,1,40,100]]],["showText",[[glyph("A"),-826,glyph("B"),glyph("C")]]],["endText"]];
 const segments=readExactPdfLinkSegments(operatorList(commands),OPS,font);
 assert.deepEqual(segments.map(s=>[s.text,Number(s.x.toFixed(6)),Number(s.endX.toFixed(6)),s.color]),[["A",40,45,"#192b3b"],["BC",53.26,63.26,"#192b3b"]]);
 const item={str:"A BC",fontName:"f",transform:[10,0,0,10,40,100],width:23.26};
 assert.equal(exactPdfItemColor(item,segments),"#192b3b");
 assert.equal(exactPdfItemColor({...item,str:"A XX"},segments),undefined);
 assert.equal(exactPdfItemColor({...item,width:25},segments),undefined);
 assert.equal(exactPdfItemColor({...item,transform:[10,0,0,10,40,101]},segments),undefined);
 for(const raw of [[-826,glyph("A")],[glyph("A"),-826],[glyph("A"),-826,-800,glyph("B")],[glyph("A"),-1001,glyph("B")],[glyph("A"),-826,glyph(" ")]])
  assert.deepEqual(readExactPdfLinkSegments(operatorList(commands.map(([op,args])=>[op,op==="showText"?[raw]:args])),OPS,font),[]);
});

import {readExactPdfGlyphSignatures} from "./pdf-link-segments.ts";
import {mergeVerifiedVisualEvidence} from "./pdf-import-evidence.ts";
test("resource signature records actual single Unicode glyph advances, never TJ blanks or forged segment data",()=>{
 const sig=readExactPdfGlyphSignatures(exact).get("face");assert(sig?.some(g=>g.unicode==="F"&&g.widthEm===.5));
 assert(!sig.some(g=>g.unicode===" "));
 assert.deepEqual(readExactPdfGlyphSignatures(exact.map(s=>({...s}))).size,0);
 const conflict=segmentCommands.map(([op,args],i)=>op==="showText"&&i===5?[op,[[...args[0],{unicode:"F",width:510,isInFont:true}]]]:[op,args]);
 assert.equal(readExactPdfGlyphSignatures(readExactPdfLinkSegments(operatorList(conflict),OPS,font)).has("face"),false);
});
test("single-resource source rows bind local scalar metadata only across exact independent geometry and text",()=>{
 const items=[{str:"First",transform:[10,0,0,10,40,760],fontName:"face",width:25,height:10,hasEOL:true}],fonts=new Map([["face","Subset+NotoSans-Regular"]]);
 // Real subset tags have six uppercase letters.
 fonts.set("face","ABCDEF+NotoSans-Regular");
 const resource={page:1,resourceId:"face",faceName:"NotoSans-Regular",version:{version:"2.004",headRevisionFixed:Math.round(2.004*65536),evidence:"converted-sfnt-name-head"},glyphWidths:readExactPdfGlyphSignatures(exact).get("face")};
 const before=evidence({items,annotations:[]}),after=evidence({items,annotations:[],fonts,segments:exact,visualPage:{page:1,elements:[],complete:true},fontResources:new Map([["face",resource]])});
 const verified=mergeVerifiedVisualEvidence(before,after);
 assert.equal(verified.visualEvidence?.rowFontResources?.["pdf-row-1"],"1:face");
 assert.deepEqual(verified.visualEvidence?.fontResources?.["1:face"],resource);
 const forged=structuredClone(after);forged.visualEvidence.fontResources["1:face"].fontBytes=[1,2,3];
 assert.equal(mergeVerifiedVisualEvidence(before,forged).visualEvidence,undefined);
 const badBinding=structuredClone(after);badBinding.visualEvidence.rowFontResources["pdf-row-1"]="2:face";
 assert.equal(mergeVerifiedVisualEvidence(before,badBinding).visualEvidence,undefined);
 const altered=structuredClone(after);altered.pages[0].rows[0].bbox[0]++;
 assert.equal(mergeVerifiedVisualEvidence(before,altered).visualEvidence,undefined);
});

test("exact-match single segment preserves wordAdvances before substring fallback",()=>{
 const seg={text:"Alpha beta. Gamma",fontId:"f",size:10,x:40,y:100,endX:130,color:"#192b3b",paintIndex:7,wordAdvances:[{offset:5,em:.28},{offset:11,em:.42}]};
 const exactItem={str:"Alpha beta. Gamma",fontName:"f",transform:[10,0,0,10,40,100],width:90};
 assert.deepEqual(exactPdfItemColorSpans(exactItem,[seg]),[{
  start:0,end:17,color:"#192b3b",x:40,endX:130,paintIndex:7,wordAdvances:[{offset:5,em:.28},{offset:11,em:.42}],
 }]);
 const splitLeft={str:"Alpha beta.",fontName:"f",transform:[10,0,0,10,40,100],width:55};
 assert.deepEqual(exactPdfItemColorSpans(splitLeft,[seg]),[{
  start:0,end:11,color:"#192b3b",x:40,endX:95,paintIndex:7,
 }]);
});

