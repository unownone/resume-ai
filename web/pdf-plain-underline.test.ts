import {test} from "node:test";
import assert from "node:assert/strict";
import {readExactPdfLinkSegments,exactPdfSegmentWords} from "./pdf-link-segments.ts";
import {exactPdfPlainUnderlines} from "./pdf-plain-underline.ts";
import type {PdfObservedText,PdfVisualPage} from "./pdf-visual-evidence.ts";
const ops={beginText:1,endText:2,setFont:3,setTextMatrix:4,showText:5,setFillRGBColor:6};
const text="Example illustrative dataset";
const glyphs=[...text].map(unicode=>({unicode,width:unicode===" "?260:500,isInFont:true}));
const segments=readExactPdfLinkSegments({fnArray:[1,3,4,6,5,2],argsArray:[[],["f",10],[[1,0,0,1,40,700]],["#000000"],[glyphs],[]]},ops,()=>({fontMatrix:[.001,0,0,.001,0,0]}));
assert.equal(segments.length,1);
const segment=segments[0],word=exactPdfSegmentWords(segment)[1],convert=(x:number,y:number)=>[x,800-y];
const observed:PdfObservedText[]=[{text,bbox:[40,90,segment.endX,100],start:0,end:text.length,faceName:"NotoSans-Regular",sizePt:10,color:"#000000",paintIndex:4}];
function visual():PdfVisualPage{return {page:1,complete:true,elements:[{kind:"rule",bbox:[word.x,101.5,word.endX,101.5],strokeWidthPt:.4,color:"#000000"}]}}
test("unique exact word glyph span and thin matching source stroke produce only local proof",()=>{
 const v=visual();
 assert.deepEqual(exactPdfPlainUnderlines(text,observed,segments,v,convert,[]),[{start:8,end:20,text:"illustrative",stroke:[word.x,101.5,word.endX,101.5],color:"#000000"}]);
});
test("partial edge, annotation overlap, wrong color, ambiguous strokes and incomplete operator evidence fail closed",()=>{
 for(const edit of [(v:PdfVisualPage)=>v.elements[0].bbox[0]+=.3,(v:PdfVisualPage)=>v.elements[0].color="#ff0000",(v:PdfVisualPage)=>v.elements.push({...v.elements[0]}),(v:PdfVisualPage)=>v.complete=false]){
  const v=visual();edit(v);assert.deepEqual(exactPdfPlainUnderlines(text,observed,segments,v,convert,[]),[]);
 }
 assert.deepEqual(exactPdfPlainUnderlines(text,observed,segments,visual(),convert,[{rect:[word.x,90,word.endX,102]}]),[]);
 assert.deepEqual(exactPdfPlainUnderlines(text,observed,[{...segment}],visual(),convert,[]),[]);
});
