import {test} from "node:test";
import assert from "node:assert/strict";
import {appendPdfPage,emptyPdfEvidence} from "./pdf-import-evidence.ts";
import {proposePdfRoleDates,attachPdfRoleDate,detachPdfRoleDate} from "./pdf-role-date-review.ts";
function fixture({dy=0,dx=450,extra=false}={}){
 const source=emptyPdfEvidence();const item=(str,x,y,w)=>({str,transform:[10,0,0,10,x,y],fontName:"sans",width:w,height:10,hasEOL:true});
 appendPdfPage(source,{number:1,width:612,height:792,rotation:0,items:[item("Engineer",40,720,70),item("2021–2024",dx,720+dy,65),...(extra?[item("Competing",300,720,55)]:[])],annotations:[],fonts:new Map(),convert:(x,y)=>[x,792-y]});
 const review=structuredClone(source.evidence);review.rows[0].kind="role";return {source,review};
}
test("role date attachment requires adjacent exact source pair, with reversible row provenance",()=>{
 const {source,review}=fixture();
 const [pair]=proposePdfRoleDates(source,review);
 assert.deepEqual(pair,{roleSourceId:"pdf-row-1",dateSourceId:"pdf-row-2",page:1,text:"2021–2024"});
 const merged=attachPdfRoleDate(source,review,pair);
 assert.equal(merged.rows.length,1);
 assert.deepEqual(merged.rows[0].date,{text:"2021–2024",basis:"separate-right-aligned-cell"});
 assert.equal(source.evidence.rows.length,2);
 assert.deepEqual(detachPdfRoleDate(source,merged,pair),review);
 assert.throws(()=>attachPdfRoleDate(source,review,{...pair,text:"2022–2024"}),/verified/);
 for(const config of [{dy:12},{dx:150},{extra:true}]){const f=fixture(config);assert.deepEqual(proposePdfRoleDates(f.source,f.review),[]);}
 assert.deepEqual(proposePdfRoleDates(source,{...review,rows:[...review.rows].reverse()}),[]);
 const unclassified=structuredClone(review);unclassified.rows[0].kind="paragraph";
 assert.deepEqual(proposePdfRoleDates(source,unclassified),[]);
 const changed=structuredClone(review);changed.rows[1].runs[0].text="2022–2024";
 assert.deepEqual(proposePdfRoleDates(source,changed),[]);
});

test("nearby offset row does not block valid role date pair while same-baseline row does",()=>{
 const make=offsetY=>{
  const source=emptyPdfEvidence();const item=(str,x,y,w)=>({str,transform:[10,0,0,10,x,y],fontName:"sans",width:w,height:10,hasEOL:true});
  appendPdfPage(source,{number:1,width:612,height:792,rotation:0,items:[item("Vendor risk",45,720-offsetY,54),item("Senior Lead",200,720,80),item("2022–2026",504,720,50)],annotations:[],fonts:new Map(),convert:(x,y)=>[x,792-y]});
  const review=structuredClone(source.evidence);review.rows[1].kind="role";return {source,review};
 };
 const offset=make(0.94);
 assert.deepEqual(proposePdfRoleDates(offset.source,offset.review),[{roleSourceId:"pdf-row-2",dateSourceId:"pdf-row-3",page:1,text:"2022–2026"}]);
 const same=make(0);
 assert.deepEqual(proposePdfRoleDates(same.source,same.review),[]);
});

