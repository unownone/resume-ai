import test from "node:test";
import assert from "node:assert/strict";
import {appendPdfPage,emptyPdfEvidence,finishPdfEvidence} from "./pdf-import-evidence.ts";

function item(str,x,y,width,hasEOL=false){
  return {str,transform:[10,0,0,10,x,y],fontName:"real",width,height:10,hasEOL};
}
const page=(fields={})=>({number:1,width:595,height:842,rotation:0,items:[],annotations:[],fonts:new Map([["real","ABCDEF+Inter"]]),convert:(x,y)=>[x,842-y],...fields});

test("separate columns, exact link, and subset-name stripping",()=>{
  const result=emptyPdfEvidence();
  appendPdfPage(result,page({
    items:[item("Essay",40,760,30),item("One",77,760,18,true),item("Sidebar",380,760,36,true)],
    annotations:[{subtype:"Link",url:"https://example.com/one",rect:[39,758,71,773]}],
  }));
  assert.deepEqual(finishPdfEvidence(result).evidence.rows[0],{
    sourceId:"pdf-row-1",page:1,kind:"paragraph",observedFont:"Inter",runs:[{
      text:"Essay",link:{href:"https://example.com/one",evidence:"exact-annotation-span"},
    },{text:" One"}],
  });
  assert.equal(result.evidence.rows[1].runs[0].text,"Sidebar");
  assert.ok(result.warnings.some(w=>w.code==="multi_column_reading_order_requires_review"));
});

test("partial/conflicting annotations and unsupported operations never fabricate a link",()=>{
  const result=emptyPdfEvidence();
  appendPdfPage(result,page({
    items:[item("Conservative",40,760,60,true)],
    annotations:[
      {subtype:"Link",url:"https://example.com/a",rect:[40,758,100,771]},
      {subtype:"Link",url:"https://example.com/b",rect:[40,758,73,771]},
      {subtype:"Link",unsafeUrl:"javascript:void(0)",url:"https://example.com/fake",rect:[40,758,100,771]},
      {subtype:"Widget",url:"https://example.com/ignored",rect:[40,758,100,771]},
    ],
  }));
  assert.deepEqual(result.evidence.rows[0].runs,[{text:"Conservative"}]);
  assert.deepEqual(result.warnings.map(w=>w.code).sort(),["link_range_requires_review","unsupported_link_annotation"]);
});

test("blank or over-budget extraction errors instead of staging partial success",()=>{
  assert.throws(()=>finishPdfEvidence(emptyPdfEvidence()),/OCR/);
  assert.throws(()=>appendPdfPage(emptyPdfEvidence(),page({items:Array.from({length:61},(_,index)=>item("Row",40,760-index,15,true))})),/60-row/);
  assert.throws(()=>appendPdfPage(emptyPdfEvidence(),page({items:[item("Unsupported",40,760,Infinity,true)]})),/malformed/);
});

test("off-center gutter retains stream order, font boundaries, and linked label",()=>{
  const result=emptyPdfEvidence();
  appendPdfPage(result,page({
    items:[
      {...item("Body",230,760,28),fontName:"regular"},
      {...item("Bold",263,760,24,true),fontName:"bold"},
      {...item("Sidebar",20,758,36,true),fontName:"regular"},
      {...item("Portfolio",230,732,48,true),fontName:"regular"},
    ],fonts:new Map(),
    annotations:[{subtype:"Link",url:"https://example.com/portfolio",rect:[230,730,278,744]}],
  }));
  assert.deepEqual(result.evidence.rows.map(row=>row.runs.map(run=>run.text).join("")),["Body Bold","Sidebar","Portfolio"]);
  assert.deepEqual(result.evidence.rows[0].runs.map(run=>run.text),["Body"," ","Bold"]);
  assert.equal(result.evidence.rows[2].runs[0].link.href,"https://example.com/portfolio");
  assert(result.evidence.rows.every(row=>row.observedFont===undefined));
  assert.deepEqual(result.warnings.map(w=>w.code).sort(), ["multi_column_reading_order_requires_review","original_font_unverified"]);
});
