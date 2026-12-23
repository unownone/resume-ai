import test from "node:test";
import assert from "node:assert/strict";
import {appendPdfPage,emptyPdfEvidence} from "./pdf-import-evidence.ts";
import {attachPdfRoleDate,proposePdfRoleDates} from "./pdf-role-date-review.ts";
import {proposePdfDateTypography} from "./pdf-date-typography-review.ts";
import {stageImport,type ImportEvidence} from "../server/import-evidence.ts";
import type {PdfFontEvidence} from "./pdf-font-review.ts";
function fixture(){
 const source:PdfFontEvidence=emptyPdfEvidence();const item=(str:string,x:number,y:number,w:number,size:number)=>({str,transform:[size,0,0,size,x,y],fontName:"sans",width:w,height:size,hasEOL:true});
 appendPdfPage(source,{number:1,width:612,height:792,rotation:0,items:[item("Engineer",40,720,70,12),item("2021–2024",450,720,65,10),item("Developer",40,680,70,12),item("2019–2021",450,680,65,10)],annotations:[],fonts:new Map(),convert:(x,y)=>[x,792-y]});
 source.observedFaceNames={"pdf-row-2":"Inter-Italic","pdf-row-4":"Inter-Italic"};
 let review:ImportEvidence=structuredClone(source.evidence);review.rows[0].kind="role";review.rows[2].kind="role";
 const pairs=proposePdfRoleDates(source,review);for(const p of pairs)review=attachPdfRoleDate(source,review,p);
 const staged=stageImport(review);return {source,review,pairs,staged};
}
test("only complete independently verified source dates can opt into a common editable face and size",()=>{
 const {source,review,pairs,staged}=fixture();assert.equal(pairs.length,2);
 const propose=()=>proposePdfDateTypography(source,review,pairs,staged.provenance,staged.children);
 assert.deepEqual(propose(),{font:"Inter",size:10,italic:true});
 assert.equal(proposePdfDateTypography(source,review,pairs.slice(0,1),staged.provenance,staged.children),undefined);
 source.observedFaceNames!["pdf-row-4"]="Inter-Bold";assert.equal(propose(),undefined);
 source.observedFaceNames!["pdf-row-4"]="Inter-Regular";assert.equal(propose(),undefined);
 source.observedFaceNames!["pdf-row-4"]="Inter-Italic";review.rows[1].runs[0].text="Changed";assert.equal(propose(),undefined);
});
test("date ink is independent, exact uniform color proof only",()=>{
 const {source,review,pairs,staged}=fixture();
 source.visualEvidence={pages:[],rows:Object.fromEntries(source.evidence.rows.map(row=>{const text=row.runs.map(r=>r.text).join("");return [row.sourceId,[{text,start:0,end:text.length,color:row.sourceId==="pdf-row-2"||row.sourceId==="pdf-row-4"?"#000000":"#192b3b",bbox:[10,10,20,20]}]]}))};
 const p=()=>proposePdfDateTypography(source,review,pairs,staged.provenance,staged.children);
 assert.deepEqual(p(),{font:"Inter",size:10,italic:true,color:"#000000"});
 source.visualEvidence.rows["pdf-row-4"][0].color="#123456";
 assert.deepEqual(p(),{font:"Inter",size:10,italic:true});
 source.visualEvidence.rows["pdf-row-4"][0].color=undefined;
 assert.deepEqual(p(),{font:"Inter",size:10,italic:true});
});
