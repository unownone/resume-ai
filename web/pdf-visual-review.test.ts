import test from "node:test";
import assert from "node:assert/strict";
import type {PdfEvidence} from "./pdf-import-evidence.ts";
import type {ResumeNode} from "../packages/domain/types.ts";
import {applyPdfColors,proposePdfColors,pdfFontSuggestion} from "./pdf-visual-review.ts";
const source:PdfEvidence={evidence:{format:"pdf",rows:[{sourceId:"r1",kind:"paragraph",page:1,runs:[{text:"Red"}]}]},
 pages:[{page:1,widthPt:595.276,heightPt:841.89,rotation:0,rows:[{sourceId:"r1",bbox:[20,20,30,40],measuredSizePt:10}]}],warnings:[],
 visualEvidence:{pages:[{page:1,elements:[{kind:"rule",bbox:[20,45,500,46],color:"#ff0000"}],complete:true}],rows:{
 r1:[{text:"Red",bbox:[20,20,30,40],start:0,end:3,sizePt:10,color:"#FF0000"}]
 }}};
test("color applies only to unchanged text with exact coverage and a non-inheriting node",()=>{
 const node:ResumeNode={id:"a",type:"paragraph",text:"Red"};
 const p=[{sourceId:"r1",page:1,blockId:"a"}];
 const proposals=proposePdfColors(source,source.evidence,p,[node]);
 assert.deepEqual(proposals,[{sourceId:"r1",page:1,blockId:"a",color:"#ff0000"}]);
 assert.equal(applyPdfColors([node],proposals)[0].typography?.color,"#ff0000");
 assert.equal(node.typography,undefined);
 assert.deepEqual(proposePdfColors(source,{format:"pdf",rows:[{...source.evidence.rows[0],runs:[{text:"Changed"}]}]},p,[node]),[]);
 assert.deepEqual(proposePdfColors(source,source.evidence,p,[{...node,type:"section",children:[{id:"b",type:"paragraph",text:"Child"}]}]),[]);
 assert.deepEqual(proposePdfColors({...source,visualEvidence:{...source.visualEvidence!,rows:{r1:[{text:"Re",bbox:[20,20,30,40],start:0,end:2,color:"#ff0000"}]}}},source.evidence,p,[node]),[]);
});
test("font suggestions distinguish exact pinned names from approximate and unknown families",()=>{
 assert.equal(pdfFontSuggestion("ABCDEF+NotoSans-Bold")?.family,"Noto Sans");
 assert.equal(pdfFontSuggestion("Noto Sans Regular")?.family,"Noto Sans");
 assert.equal(pdfFontSuggestion("Space Grotesk SemiBold")?.family,"Space Grotesk");
 assert.match(pdfFontSuggestion("ArialMT")!.basis,/metrics unverified/);
 assert.equal(pdfFontSuggestion("UnknownFace"),undefined);
});

import {appendPdfPage,emptyPdfEvidence} from "./pdf-import-evidence.ts";
import {applyPdfGroup,proposePdfGroups} from "./pdf-group-review.ts";
import {attachPdfContinuation,proposePdfContinuations} from "./pdf-continuation-review.ts";
import {proposePdfRunColors,applyPdfRunColors} from "./pdf-run-color-review.ts";
import {stageImport} from "../server/import-evidence.ts";
test("verified black color survives reversible grouping and continuation but rejects changed source",()=>{
 const e=emptyPdfEvidence();
 appendPdfPage(e,{number:1,width:612,height:792,rotation:0,convert:(x,y)=>[x,792-y],fonts:new Map(),annotations:[],items:[
  {str:"• Long fictional source text running close to the right edge",fontName:"a",transform:[10,0,0,10,44,700],width:492,height:10,hasEOL:true},
  {str:"continued text",fontName:"a",transform:[10,0,0,10,54,688],width:75,height:10,hasEOL:true},
 ]});
 e.visualEvidence={pages:[],rows:Object.fromEntries(e.evidence.rows.map(row=>{const text=row.runs.map(r=>r.text).join("");return [row.sourceId,[{text,start:0,end:text.length,color:"#000000",bbox:[20,20,40,40]}]]}))};
 const grouped=applyPdfGroup(e,e.evidence,proposePdfGroups(e,e.evidence).find(g=>g.kind==="bullet")!);
 const [pair]=proposePdfContinuations(e,grouped);assert(pair);
 const joined=attachPdfContinuation(e,grouped,pair),stage=stageImport(joined);
 assert.deepEqual(proposePdfColors(e,joined,stage.provenance,stage.children,[pair]).map(p=>p.color),["#000000"]);
 assert.equal(proposePdfColors(e,joined,stage.provenance,stage.children,[]).length,0);
 e.visualEvidence.rows[pair.nextSourceId][0].color="#123456";
 assert.equal(proposePdfColors(e,joined,stage.provenance,stage.children,[pair]).length,0);
 const mixed=proposePdfRunColors(e,joined,stage.provenance,stage.children,[pair]);
 assert.deepEqual(mixed.map(p=>p.colors.map(c=>c.color)),[["#000000","#123456"]]);
 assert.equal(proposePdfRunColors(e,joined,stage.provenance,stage.children,[]).length,0);
 assert.deepEqual(applyPdfRunColors(stage.children,mixed)[0].richText?.map(r=>r.text),stage.children[0].richText?.map(r=>r.text));
});
test('heading source ink is safe only if every inheriting visible child has an independent proposed color',()=>{
 const s=structuredClone(source);s.evidence.rows.push({sourceId:'r2',kind:'paragraph',page:1,runs:[{text:'Black'}]});s.visualEvidence!.rows.r2=[{text:'Black',start:0,end:5,color:'#000000',bbox:[20,50,30,60]}];
 const review:import('../server/import-evidence.ts').ImportEvidence=structuredClone(s.evidence);review.rows[0].kind='heading';
 const st=stageImport(review);const p=()=>proposePdfColors(s,review,st.provenance,st.children);
 assert.deepEqual(p().map(p=>p.color),['#ff0000','#000000']);
 const updated=applyPdfColors(st.children,p());assert.equal(updated[0].typography?.color,'#ff0000');assert.equal(updated[0].children?.[0].typography?.color,'#000000');
 s.visualEvidence!.rows.r2[0].color=undefined;assert.deepEqual(p(),[]);
});
test('accepted independently verified mixed child ink safely permits exact heading color; unavailable without mixed consent',()=>{
 const s=structuredClone(source);s.evidence.rows.push({sourceId:'r2',kind:'paragraph',page:1,runs:[{text:'Black '},{text:'Link',link:{href:'https://example.test/link',evidence:'exact-annotation-span'}}]});s.visualEvidence!.rows.r2=[{text:'Black',start:0,end:5,color:'#000000',bbox:[20,50,30,60]},{text:'Link',start:6,end:10,color:'#175b83',bbox:[35,50,45,60]}];
 const review:import('../server/import-evidence.ts').ImportEvidence=structuredClone(s.evidence);review.rows[0].kind='heading';
 const st=stageImport(review);assert.deepEqual(proposePdfColors(s,review,st.provenance,st.children),[]);
 assert.deepEqual(proposePdfColors(s,review,st.provenance,st.children,[],[],true).map(p=>p.color),['#ff0000']);
 s.visualEvidence!.rows.r2[1].color=undefined;assert.deepEqual(proposePdfColors(s,review,st.provenance,st.children,[],[],true),[]);
});
