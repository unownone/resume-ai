import test from "node:test";
import assert from "node:assert/strict";
import { readPdfVisualPage } from "./pdf-visual-evidence.ts";
import { readExactPdfLinkSegments } from "./pdf-link-segments.ts";
import { appendPdfPage, emptyPdfEvidence, mergeVerifiedVisualEvidence } from "./pdf-import-evidence.ts";
const OPS={save:10,restore:11,transform:12,setLineWidth:2,setStrokeRGBColor:58,setFillRGBColor:59,stroke:20,fill:22,constructPath:91,paintImageXObject:85,clip:29,
 beginText:31,endText:32,setFont:37,setTextMatrix:42,showText:44};
const list=commands=>({fnArray:commands.map(r=>OPS[r[0]]),argsArray:commands.map(r=>r[1])});
const convert=(x,y)=>[x,842-y];
const commands=[
 ["save"],["transform",[1,0,0,1,40,765]],["setStrokeRGBColor",["#ff0000"]],["setLineWidth",[.5]],
 ["constructPath",[OPS.stroke,[new Float32Array([0,0,0,1,200,0])],new Float32Array([0,0,200,0])]],["restore"],
 ["setStrokeRGBColor",["#000000"]],
 ["constructPath",[OPS.stroke,[new Float32Array([0,40,500,1,100,500,1,100,550,1,40,550,4,4])],new Float32Array([40,500,100,550])]],
 ["save"],["transform",[28,0,0,28,42,688.89]],["paintImageXObject",["img0",8,8]],["restore"],
 ["setFillRGBColor",["#b21a1a"]],["beginText"],["setFont",["face",10]],["setTextMatrix",[[1,0,0,1,230,730]]],
 ["showText",[Array.from("Label",unicode=>({unicode,width:500,isInFont:true}))]],["endText"],
];
const font=()=>({fontMatrix:[.001,0,0,.001,0,0],vertical:false,isType3Font:false});
const item={str:"Label",transform:[10,0,0,10,230,730],width:25,height:10,fontName:"face",hasEOL:true};
const page=(fields={})=>({number:1,width:595,height:842,rotation:0,items:[item],annotations:[{subtype:"Link",url:"https://example.test/label",rect:[230,728,255,742]}],fonts:new Map(),convert,...fields});
test("exact local stroke, rectangular border, image paint and color proof coexist",()=>{
  const ops=list(commands),visual=readPdfVisualPage(1,ops,OPS,convert,595,842);
  assert.equal(visual.complete,true);
  assert.deepEqual(visual.elements.map(e=>e.kind),["rule","border","image"]);
  assert.deepEqual(visual.elements[0],{kind:"rule",bbox:[40,77,240,77],color:"#ff0000",strokeWidthPt:.5});
  assert.deepEqual(visual.elements[2],{kind:"image",bbox:[42,125.11,70,153.11],pixelWidth:8,pixelHeight:8});
  const segments=readExactPdfLinkSegments(ops,OPS,font);
  assert.equal(segments[0].color,"#b21a1a");
  const base=emptyPdfEvidence(),metadata=emptyPdfEvidence();
  appendPdfPage(base,page());
  appendPdfPage(metadata,page({fonts:new Map([["face","ABCDEF+NotoSans-Regular"]]),segments,visualPage:visual}));
  const result=mergeVerifiedVisualEvidence(base,metadata);
  assert.deepEqual(result.evidence,base.evidence,"visual evidence doesn't change canonical rows");
  assert.deepEqual(result.visualEvidence.rows["pdf-row-1"][0],{text:"Label",bbox:[230,102,255,112],start:0,end:5,sizePt:10,faceName:"NotoSans-Regular",color:"#b21a1a",paintIndex:commands.findIndex(r=>r[0]==="showText")});
  assert.ok(result.warnings.some(w=>w.code==="source_visual_elements_require_review"));
  const changed=structuredClone(metadata);changed.evidence.rows[0].runs[0].text="Other";
  assert.equal(mergeVerifiedVisualEvidence(base,changed).visualEvidence,undefined);
});
test("unsupported or clipped geometry and oversized images never claim exact decorations",()=>{
  const unsafe=readPdfVisualPage(1,list([["clip"],...commands]),OPS,convert,595,842);
  assert.equal(unsafe.complete,false);assert.ok(unsafe.elements.every(e=>e.kind==="unsupported-path"));
  const huge=readPdfVisualPage(1,list([["transform",[28,0,0,28,42,600]],["paintImageXObject",["img0",1000,1000]]]),OPS,convert,595,842);
  assert.equal(huge.complete,false);assert.deepEqual(huge.elements,[]);
  assert.equal(readPdfVisualPage(1,list([]),OPS,convert,595,842).complete,false);
});

test("bounded literal spaces in embedded glyph streams still require exact whole-item color proof",()=>{
  const spaced={...item,str:"A B",width:15};
  const changed=commands.slice(0,-2).concat([
    ["showText",[[{unicode:"A",width:500,isInFont:true},{unicode:" ",width:500,isInFont:false},{unicode:"B",width:500,isInFont:true}]]],
    ["endText"],
  ]);
  const segments=readExactPdfLinkSegments(list(changed),OPS,font);
  assert.equal(segments[0].text,"A B");
  const invalid=structuredClone(changed);invalid.at(-2)[1][0][1].unicode="X";
  assert.deepEqual(readExactPdfLinkSegments(list(invalid),OPS,font),[]);
  const evidence=emptyPdfEvidence();appendPdfPage(evidence,page({items:[spaced],segments,visualPage:{page:1,elements:[],complete:true}}));
  assert.equal(evidence.visualEvidence.rows["pdf-row-1"][0].color,"#b21a1a");
  const malformedPath=list([["constructPath",[OPS.stroke,[new Float32Array(1000)],new Float32Array([0,0,100,100])]]]);
  const visual=readPdfVisualPage(1,malformedPath,OPS,convert,595,842);
  assert.equal(visual.complete,false);assert.equal(visual.elements[0].kind,"unsupported-path");
});

test("exact opaque closed rectangle is distinct from line and records paint order; clipped fill remains unsupported",()=>{
 const shape=["constructPath",[OPS.fill,[new Float32Array([0,40,500,1,160,500,1,160,700,1,40,700,4])],new Float32Array([40,500,160,700])]];
 const commands=[["setFillRGBColor",["#e7f0f5"]],shape];
 const visual=readPdfVisualPage(1,list(commands),OPS,convert,595,842);
 assert(visual.complete);assert.deepEqual(visual.elements,[{kind:"filled-rect",bbox:[40,142,160,342],color:"#e7f0f5",paintIndex:1}]);
 assert.equal(readPdfVisualPage(1,list([["clip"],...commands]),OPS,convert,595,842).elements[0].kind,"unsupported-path");
});

test('a complete same-resource source row recovers operator ink across justified PDF text-item splits without altering canonical evidence',()=>{
 const make=(changed=false)=>{
  const e=emptyPdfEvidence();
  const items=[{str:'• Coached',transform:[10,0,0,10,40,100],width:45,height:10,fontName:'f',hasEOL:false},
    {str:'three',transform:[10,0,0,10,91,changed?100.1:100],width:26,height:10,fontName:'f',hasEOL:false},
    {str:'analysts',transform:[10,0,0,10,123,100],width:42,height:10,fontName:'f',hasEOL:true}];
  const segments=[{text:'•',fontId:'f',size:10,x:40,y:100,endX:44,color:'#000000',paintIndex:1},
    {text:'Coached three analysts',fontId:'f',size:10,x:49,y:100,endX:165,color:'#000000',paintIndex:2}];
  const page={number:1,width:612,height:792,rotation:0,items,annotations:[],fonts:new Map([['f','NotoSans-Regular']]),convert:(x,y)=>[x,792-y]};
  const base=emptyPdfEvidence();appendPdfPage(base,page);appendPdfPage(e,{...page,segments,visualPage:{page:1,complete:true,elements:[]}});
  assert.deepEqual(e.evidence,base.evidence);assert.deepEqual(e.pages,base.pages);return e;
 };
 const observed=make();assert.deepEqual(observed.visualEvidence.rows['pdf-row-1'].map(x=>[x.text,x.color,x.start,x.end]),[['•','#000000',0,1],['Coached three analysts','#000000',2,24]]);
 const changed=make(true);assert.equal(changed.visualEvidence.rows['pdf-row-1'].some(x=>x.color),false);
});
