import {test} from "node:test";
import assert from "node:assert/strict";
import {stageImport,importEvidence} from "../server/import-evidence.ts";
import {z} from "zod";
import {appendPdfPage,emptyPdfEvidence} from "./pdf-import-evidence.ts";
import {applyPdfSpacing,proposePdfSpacing,type ParagraphMetric} from "./pdf-spacing-review.ts";
function sample(){
 const source=emptyPdfEvidence();
 appendPdfPage(source,{number:1,width:612,height:792,rotation:0,
 items:[{str:"First independent text row",transform:[10,0,0,10,44,700],width:440,height:10,fontName:"font1",hasEOL:true},
 {str:"Second independent text row",transform:[10,0,0,10,44,686],width:125,height:10,fontName:"font1",hasEOL:true}],
 annotations:[],convert:(x,y)=>[x,792-y],fonts:new Map([["font1","Inter"]])});
 const review=z.strictObject(importEvidence).parse(source.evidence),{provenance,children}=stageImport(review);
 children.forEach(n=>n.typography={size:10});
 const metrics:ParagraphMetric[]=children.map((n,i)=>({id:n.id,text:n.text,top:44+i*20.32,left:44,height:13.6,lineHeight:13.6,size:10,marginTop:6.72,face:"same-bundled-face",region:1}));
 return {source,review,provenance,children,metrics};
}
test("measured physical pitch yields bounded reviewed gap and leaves source/content unchanged",()=>{
 const {source,review,provenance,children,metrics}=sample();
 const proposals=proposePdfSpacing(source,review,provenance,children,metrics);
 assert.deepEqual(proposals,[{sourceId:"pdf-row-2",blockId:"import-row-2",page:1,sourcePitch:14,candidatePitch:20.32,spaceBefore:.4}]);
 const result=applyPdfSpacing(children,proposals);
 assert.equal(result[1].typography?.spaceBefore,.4);
 assert.equal(children[1].typography?.spaceBefore,undefined);
 assert.deepEqual(result[1].richText,children[1].richText);
});
test("rejects negative spacing, wrapped or unequal face/height, altered IDs, column peers, unresolved narrow layout",()=>{
 for(const reject of [
  (s:ReturnType<typeof sample>)=>{s.source.pages[0].rows[1].bbox[3]=104},
  (s:ReturnType<typeof sample>)=>{s.metrics[0].height=27.2},
  (s:ReturnType<typeof sample>)=>{s.metrics[1].face="other"},
  (s:ReturnType<typeof sample>)=>{s.source.evidence.rows[1].observedFont="Other"},
  (s:ReturnType<typeof sample>)=>{s.metrics[0].id="bad"},
  (s:ReturnType<typeof sample>)=>{s.source.pages[0].rows.push({sourceId:"peer",bbox:[540,96,580,106],measuredSizePt:10})},
  (s:ReturnType<typeof sample>)=>{s.source.warnings.push({page:1,code:"multi_column_reading_order_requires_review"});s.source.pages[0].rows[0].bbox[2]=150},
  (s:ReturnType<typeof sample>)=>{s.review.rows[1].runs[0].text+=" changed"},
 ]){
  const s=sample();reject(s);assert.deepEqual(proposePdfSpacing(s.source,s.review,s.provenance,s.children,s.metrics),[]);
 }
});
