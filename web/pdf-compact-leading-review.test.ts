import test from "node:test";
import assert from "node:assert/strict";
import {appendPdfPage,emptyPdfEvidence} from "./pdf-import-evidence.ts";
import {stageImport} from "../server/import-evidence.ts";
import type {PdfFontEvidence} from "./pdf-font-review.ts";
import {applyCompactSourceLeading,proposeCompactSourceLeading,validateCompactSourceLeading} from "./pdf-compact-leading-review.ts";
test("compact display candidate requires exact first rows and measured nonoverlapping ink",()=>{
 const source:PdfFontEvidence=emptyPdfEvidence();const item=(str:string,y:number,size:number)=>({str,transform:[size,0,0,size,44,y],width:200,height:size,fontName:"f",hasEOL:true});
 appendPdfPage(source,{number:1,width:612,height:792,rotation:0,items:[item("NAME EXAMPLE",700,25),item("Engineer",686,12)],annotations:[],fonts:new Map(),convert:(x,y)=>[x,792-y]});
 source.observedFaceNames={"pdf-row-1":"Inter-Bold","pdf-row-2":"Inter-Regular"};const review=source.evidence,stage=stageImport(review);
 stage.children[0].typography={font:"Inter",size:25,weight:700,italic:false};stage.children[1].typography={font:"Inter",size:12,weight:400,italic:false};
 const metric=[{id:stage.children[0].id,top:40,height:34,marginBefore:0,baseline:65,sizePt:25,lineHeightPt:34,singleLine:true,inkAscentPt:18,inkDescentPt:3},{id:stage.children[1].id,top:80.72,height:16.32,marginBefore:6.72,baseline:93,sizePt:12,lineHeightPt:16.32,singleLine:true,inkAscentPt:8,inkDescentPt:3}];
 const propose=()=>proposeCompactSourceLeading(source,review,stage.provenance,stage.children,metric,[],{paper:"Letter"});const p=propose();assert.ok(p);assert.equal(p.firstLineHeight,1);assert.equal(p.secondLineHeight,1);
 const changed=applyCompactSourceLeading(stage.children,p);assert.equal(changed[0].typography?.size,25);assert.equal(changed[1].typography?.spaceBefore,0);assert.equal(stage.children[1].typography?.spaceBefore,undefined);
 const after=metric.map((m,i)=>({...m,baseline:i?78:62}));assert.ok(validateCompactSourceLeading(p,after));assert.equal(validateCompactSourceLeading(p,[after[0],{...after[1],inkAscentPt:20}]),false);
 metric[1].singleLine=false;assert.equal(propose(),undefined);
});
