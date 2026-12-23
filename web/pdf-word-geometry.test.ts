import {test} from "node:test";import assert from "node:assert/strict";
import {readExactPdfLinkSegments} from "./pdf-link-segments.ts";
import {readPdfSourceWordGeometry} from "./pdf-word-geometry.ts";
import type {PdfObservedText} from "./pdf-visual-evidence.ts";
const ops={beginText:1,endText:2,setFont:3,setTextMatrix:4,showText:5,setFillRGBColor:6};
const text="Example real word";
const glyphs=[...text].map(unicode=>({unicode,width:unicode===" "?260:500,isInFont:true}));
const segments=readExactPdfLinkSegments({fnArray:[1,3,4,6,5,2],argsArray:[[],["f",10],[[1,0,0,1,40,700]],["#000000"],[glyphs],[]]},ops,()=>({fontMatrix:[.001,0,0,.001,0,0]}));
const s=segments[0],fonts=new Map([["f","NotoSans-Regular"]]),convert=(x:number,y:number)=>[x,800-y];
const spans:PdfObservedText[]=[{text,bbox:[40,90,s.endX,100],start:0,end:text.length,faceName:"NotoSans-Regular",sizePt:10,paintIndex:4}];
test("word widths are exact operator advances with full lexical/source edge coverage",()=>{
 const proof=readPdfSourceWordGeometry(text,spans,segments,fonts,convert);
 assert.deepEqual(proof?.map(w=>[w.text,w.widthPt]),[["Example",35],["real",20],["word",20]]);
 assert.equal(readPdfSourceWordGeometry(text,[{...spans[0],paintIndex:5}],segments,fonts,convert),undefined);
 assert.equal(readPdfSourceWordGeometry(text,spans,segments,new Map([["f","Other-Regular"]]),convert),undefined);
 assert.equal(readPdfSourceWordGeometry(text,[{...spans[0],bbox:[41,90,s.endX,100]}],segments,fonts,convert),undefined);
});
