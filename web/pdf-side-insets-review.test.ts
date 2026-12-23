import test from "node:test";
import assert from "node:assert/strict";
import {appendPdfPage,emptyPdfEvidence} from "./pdf-import-evidence.ts";
import {attachPdfRoleDate,proposePdfRoleDates} from "./pdf-role-date-review.ts";
import type {ImportEvidence} from "../server/import-evidence.ts";
import {proposePdfSideInsets} from "./pdf-side-insets-review.ts";
test("repeated left edge and reviewed right-aligned dates independently prove both margins",()=>{
 const source=emptyPdfEvidence(),item=(str:string,x:number,y:number,w:number)=>({str,transform:[10,0,0,10,x,y],width:w,height:10,fontName:"f",hasEOL:true});
 appendPdfPage(source,{number:1,width:612,height:792,rotation:0,items:[item("Header",45,740,100),item("Engineer",45,700,100),item("2021–2024",500,700,67),item("Developer",45,660,100),item("2019–2021",500,660,67)],annotations:[],fonts:new Map(),convert:(x,y)=>[x,792-y]});
 let review:ImportEvidence=structuredClone(source.evidence);review.rows[1].kind="role";review.rows[3].kind="role";const pairs=proposePdfRoleDates(source,review);assert.equal(pairs.length,2);for(const p of pairs)review=attachPdfRoleDate(source,review,p);
 assert.deepEqual(proposePdfSideInsets(source,review,pairs,"Letter"),{leftMm:15.875,rightMm:15.875});
 assert.equal(proposePdfSideInsets(source,review,pairs,"A4"),undefined);assert.equal(proposePdfSideInsets(source,review,pairs.slice(0,1),"Letter"),undefined);
 source.pages[0].rows[4].bbox[2]-=4;assert.equal(proposePdfSideInsets(source,review,pairs,"Letter"),undefined);
});
