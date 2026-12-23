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
