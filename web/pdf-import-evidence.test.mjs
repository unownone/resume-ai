import test from "node:test";
import assert from "node:assert/strict";
import {appendPdfPage,emptyPdfEvidence,finishPdfEvidence,proposePdfGeometry,proposePdfLeftInset,PDF_LIMITS} from "./pdf-import-evidence.ts";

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
  assert.throws(()=>appendPdfPage(emptyPdfEvidence(),page({items:Array.from({length:PDF_LIMITS.rows+1},(_,index)=>item("Row",40,760-index,15,true))})),new RegExp(PDF_LIMITS.rows+"-row"));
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

test("PDF size evidence is advisory and excludes non-uniform or mixed matrices",()=>{
  const result=emptyPdfEvidence();
  const stretched={...item("Stretched",210,710,60,true),transform:[20,0,0,10,210,710]};
  const mixed={...item("Large",42,687,22,true),transform:[14,0,0,14,42,687]};
  appendPdfPage(result,page({items:[item("Text",20,740,25,true),stretched,item("Small",15,687,24),mixed]}));
  finishPdfEvidence(result);
  const mappings = result.evidence.rows.map(row=>({sourceId:row.sourceId,blockId:row.sourceId+"-draft",page:row.page}));
  assert.deepEqual(proposePdfGeometry(result,mappings),{
    paper:"A4",typography:[{sourceId:"pdf-row-1",blockId:"pdf-row-1-draft",sizePt:10}],
  });
  assert.deepEqual(proposePdfGeometry(result,[mappings[0],mappings[0]]),{paper:"A4",typography:[]});
  assert.deepEqual(proposePdfGeometry({...result,pages:[{...result.pages[0],rotation:90}]},mappings),{typography:[]});
  assert.deepEqual(proposePdfGeometry({...result,pages:[{...result.pages[0],widthPt:612,heightPt:792}]},[]),{paper:"Letter",typography:[]});
  assert.deepEqual(Object.keys(result.evidence).sort(),["format","rows"]);
});

test("left text inset requires uniform multiple pages and a dominant horizontal alignment",()=>{
  const result=emptyPdfEvidence(),x=12.25*72/25.4;
  for(const number of [1,2]) appendPdfPage(result,page({number,width:612,height:792,convert:(x,y)=>[x,792-y],items:[
    ...Array.from({length:5},(_,i)=>item("Long aligned fictional sentence "+i,x+(i%2?.1:0),740-i*22,350,true)),
    item("Indented note",x+15,600,350,true),
  ]}));
  assert.equal(proposePdfLeftInset(result),12.25); // median of observed starts, not minimum
  assert.equal(proposePdfLeftInset({...result,pages:result.pages.slice(0,1)}),undefined);
  assert.equal(proposePdfLeftInset({...result,pages:[result.pages[0],{...result.pages[1],rotation:90}]}),undefined);
  assert.equal(proposePdfLeftInset({...result,pages:[result.pages[0],{...result.pages[1],widthPt:595.28,heightPt:841.89}]}),undefined);
  assert.equal(proposePdfLeftInset({...result,warnings:[{page:1,code:"multi_column_reading_order_requires_review"}]}),undefined);
  const moved=(page,dx)=>({...page,rows:page.rows.map(r=>({...r,bbox:[r.bbox[0]+dx,r.bbox[1],r.bbox[2]+dx,r.bbox[3]]}))});
  assert.equal(proposePdfLeftInset({...result,pages:[result.pages[0],moved(result.pages[1],5)]}),undefined);
  const outlier={...result.pages[1],rows:result.pages[1].rows.map((r,i)=>i===0?{...r,bbox:[r.bbox[0]-10,r.bbox[1],r.bbox[2],r.bbox[3]]}:r)};
  assert.equal(proposePdfLeftInset({...result,pages:[result.pages[0],outlier]}),undefined);
});

test("dense sources keep all rows at the shared limit",()=>{
  const result=emptyPdfEvidence();
  appendPdfPage(result,page({items:Array.from({length:PDF_LIMITS.rows},(_,i)=>item("Row "+i,40,760-i,20,true))}));
  assert.equal(finishPdfEvidence(result).evidence.rows.length,PDF_LIMITS.rows);
  assert.equal(result.evidence.rows.at(-1).runs[0].text,"Row "+(PDF_LIMITS.rows-1));
});

test("source physical font size preserves four decimal precision and distinguishes previously rounded mixed sizes",()=>{
 const result=emptyPdfEvidence();
 const precise=(str,x,y,width,size,hasEOL)=>({...item(str,x,y,width,hasEOL),transform:[size,0,0,size,x,y],height:size});
 appendPdfPage(result,page({items:[
  precise("Exact source",40,740,60,9.96264,true),
  precise("Same",40,720,22,9.96264,false),precise("face",65,720,20,9.96263,true),
  precise("Mixed",40,700,24,9.96264,false),precise("sizes",67,700,22,9.9617,true)
 ],annotations:[{subtype:"Link",url:"https://example.com/exact",rect:[39,738,101,751]}]}));
 assert.equal(result.pages[0].rows[0].measuredSizePt,9.9626);
 assert.equal(result.pages[0].rows[1].measuredSizePt,9.9626);
 assert.equal(result.pages[0].rows[2].measuredSizePt,undefined);
 assert.equal(result.evidence.rows[0].runs[0].link.href,"https://example.com/exact");
 assert.equal(result.evidence.rows[2].runs.map(r=>r.text).join(""),"Mixed sizes");
});

test("split single-color showText row sharing a paintIndex recovers unified wordAdvances",()=>{
 const result=emptyPdfEvidence();
 const segments=[{text:"Alpha beta. Gamma delta",fontId:"real",size:10,x:40,y:740,endX:160,color:"#112233",paintIndex:3,wordAdvances:[{offset:5,em:.28},{offset:11,em:.42},{offset:17,em:.28}]}];
 appendPdfPage(result,page({
  items:[item("Alpha beta.",40,740,56,false),item("Gamma delta",101,740,59,true)],
  segments,visualPage:{page:1,elements:[],complete:true},
 }));
 assert.equal(result.evidence.rows.length,1);
 assert.equal(result.evidence.rows[0].runs.map(r=>r.text).join(""),"Alpha beta. Gamma delta");
 const observations=result.visualEvidence.rows["pdf-row-1"];
 assert.equal(observations.length,1);
 assert.equal(observations[0].color,"#112233");
 assert.equal(observations[0].paintIndex,3);
 assert.deepEqual(observations[0].wordAdvances,[{offset:5,em:.28},{offset:11,em:.42},{offset:17,em:.28}]);
});

