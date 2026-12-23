import test from "node:test";
import assert from "node:assert/strict";
import { appendPdfPage,emptyPdfEvidence } from "./pdf-import-evidence.ts";
import { exactBundledPdfFace,mergePdfFontNames,proposePdfFonts,applyPdfFonts } from "./pdf-font-review.ts";
import { stageImport } from "../server/import-evidence.ts";
import type { PdfEvidence } from "./pdf-import-evidence.ts";
import type { ImportEvidence } from "../server/import-evidence.ts";
const item=(str:string,fontName:string,x:number,y:number,hasEOL=true)=>({str,fontName,transform:[10,0,0,10,x,y],width:40,height:10,hasEOL});
function source(fonts:Map<string,string>):PdfEvidence{
  const out=emptyPdfEvidence();
  appendPdfPage(out,{number:1,width:612,height:792,rotation:0,convert:(x,y)=>[x,792-y],annotations:[],fonts,items:[
    item("Fictional bold","b",40,700),item("Fictional normal","n",40,680),item("Fictional italic","i",40,660),
    item("Mixed","b",40,640,false),item("unknown","x",85,640),
    item("Unknown","x",40,620),
  ]});
  return out;
}
test("exact bundled PostScript face names strip only legal subset prefix; no guessed weights or families",()=>{
  assert.deepEqual(exactBundledPdfFace("ABCDEF+Inter-Bold"),{font:"Inter",weight:700,italic:false});
  assert.deepEqual(exactBundledPdfFace("Inter-Italic"),{font:"Inter",weight:400,italic:true});
  assert.deepEqual(exactBundledPdfFace("InstrumentSans-SemiBoldItalic"),{font:"Instrument Sans",weight:600,italic:true});
  assert.deepEqual(exactBundledPdfFace("SourceSerif4-ExtraLight"),{font:"Source Serif 4",weight:200,italic:false});
  for(const name of ["Inter","Inter-DisplayBold","Inter-Boldish","Inter-BoldItalic-Subset","Inter-BoldOblique","Helvetica-Bold","InstrumentSans-Black","AbCdEf+Inter-Bold","Unknown-Inter-Bold"])
    assert.equal(exactBundledPdfFace(name),undefined,name);
});
test("metadata only annotates exactly equal local rows; mixed and unknown faces remain unresolved",()=>{
  const base=source(new Map());
  const metadata=source(new Map([["b","ABCDEF+Inter-Bold"],["n","Inter-Regular"],["i","Inter-Italic"],["x","Custom-Oblique"]]));
  const original=structuredClone(base);
  const merged=mergePdfFontNames(base,metadata);
  assert.deepEqual(base,original);
  assert.deepEqual(merged.evidence,base.evidence);
  assert.deepEqual(Object.entries(merged.observedFaceNames??{}),[["pdf-row-1","Inter-Bold"],["pdf-row-2","Inter-Regular"],["pdf-row-3","Inter-Italic"],["pdf-row-5","Custom-Oblique"]]);
  const review=merged.evidence as ImportEvidence, stage=stageImport(review);
  const proposals=proposePdfFonts(merged,review,stage.provenance,stage.children);
  assert.equal(proposals.length,3);
  assert(stage.children.every(n=>!n.typography));
  const updated=applyPdfFonts(stage.children,proposals);
  assert.deepEqual(updated[0].typography,{font:"Inter",weight:700,italic:false});
  assert.equal(updated[3].typography,undefined);
  assert.equal(updated[4].typography,undefined);
  assert.deepEqual(mergePdfFontNames(base,{...metadata,pages:[]}),base);
  const tampered=structuredClone(metadata);tampered.evidence.rows[0].runs[0].text="different";
  assert.equal(mergePdfFontNames(base,tampered),base);
});
test("changed rows, section inheritance and duplicate mappings never receive advisory original face",()=>{
  const base=source(new Map()), metadata=source(new Map([["b","Inter-Bold"],["n","Inter-Regular"],["i","Inter-Italic"]]));
  const merged=mergePdfFontNames(base,metadata);
  const review=structuredClone(merged.evidence) as ImportEvidence;
  review.rows[0].kind="heading";
  review.rows[1].runs[0].text+=" changed";
  const stage=stageImport(review);
  assert.deepEqual(proposePdfFonts(merged,review,stage.provenance,stage.children).map(p=>p.sourceId),["pdf-row-3"]);
  assert.equal(proposePdfFonts(merged,review,[...stage.provenance,stage.provenance[2]],stage.children).length,0);
});

import { attachPdfContinuation, detachPdfContinuation, proposePdfContinuations } from "./pdf-continuation-review.ts";
test("approved unchanged continuation retains the exact shared bundled face, without broadening mixed or corrected rows",()=>{
  const evidence=emptyPdfEvidence();
  appendPdfPage(evidence,{number:1,width:612,height:792,rotation:0,convert:(x,y)=>[x,792-y],fonts:new Map(),items:[
    {...item("A long fictional line with a verified source link","a",44,700),width:492},
    {...item("continued text","b",44,688),width:75},
  ],annotations:[{subtype:"Link",url:"https://example.test/one",rect:[44,700,536,710]}, {subtype:"Link",url:"https://example.test/two",rect:[44,688,119,698]}]});
  const source={...evidence,observedFaceNames:{"pdf-row-1":"Inter-Regular","pdf-row-2":"ABCDEF+Inter-Regular"}};
  const review=evidence.evidence as ImportEvidence;
  const [pair]=proposePdfContinuations(source,review);
  assert(pair);
  const joined=attachPdfContinuation(source,review,pair);
  const stage=stageImport(joined);
  const proposals=(s=source,r=joined,claims=[pair],provenance=stage.provenance)=>proposePdfFonts(s,r,provenance,stage.children,claims);
  assert.deepEqual(proposals().map(p=>p.face),[{font:"Inter",weight:400,italic:false}]);
  assert.equal(proposals(source,joined,[]).length,0,"Explicit join state is required");
  assert.equal(proposals(source,joined,[pair,pair]).length,0,"Duplicate claim is invalid");
  assert.equal(proposals(source,joined,[pair],[...stage.provenance,{sourceId:pair.nextSourceId,page:pair.page,blockId:"unexpected"}]).length,0);
  for(const name of ["Inter-Bold","Inter-Italic","Inter","Unknown-Regular",""]){
    assert.equal(proposals({...source,observedFaceNames:{"pdf-row-1":"Inter-Regular","pdf-row-2":name}}).length,0,name);
  }
  const wrongSize=structuredClone(source);wrongSize.pages[0].rows[1].measuredSizePt=11;
  assert.equal(proposals(wrongSize).length,0);
  const corrected=structuredClone(joined);corrected.rows[0].runs[0].link!.href="https://example.test/replaced";
  assert.equal(proposals(source,corrected).length,0);
  const restored=detachPdfContinuation(source,joined,pair);
  const fresh=stageImport(restored);
  assert.equal(proposePdfFonts(source,restored,fresh.provenance,fresh.children).length,2);
});

import { applyPdfGroup,proposePdfGroups } from "./pdf-group-review.ts";
import { attachPdfRoleDate,proposePdfRoleDates } from "./pdf-role-date-review.ts";
test("exact independent role date attachment retains a verified title face without inheriting to children",()=>{
 const e=emptyPdfEvidence();
 appendPdfPage(e,{number:1,width:612,height:792,rotation:0,convert:(x,y)=>[x,792-y],fonts:new Map(),annotations:[],items:[
  {...item("Platform engineer","a",44,700),width:110},
  {...item("2021–2024","b",460,700),width:65},
  {...item("Unknown child text","c",44,680),width:90},
 ]});
 const source={...e,observedFaceNames:{"pdf-row-1":"Inter-Bold","pdf-row-2":"Inter-Regular"}};
 const review:ImportEvidence=structuredClone(e.evidence);review.rows[0].kind="role";
 const [pair]=proposePdfRoleDates(source,review);
 assert(pair);
 const attached=attachPdfRoleDate(source,review,pair),stage=stageImport(attached);
 const proposals=()=>proposePdfFonts(source,attached,stage.provenance,stage.children,[],[pair]);
 assert.deepEqual(proposals().map(p=>p.face),[{font:"Inter",weight:700,italic:false}]);
 const updated=applyPdfFonts(stage.children,proposals());
 assert.equal(updated[0].dates,pair.text);
 assert.equal(updated[0].children?.[0].typography,undefined);
 assert.equal(proposePdfFonts(source,attached,stage.provenance,stage.children).length,0);
 assert.equal(proposePdfFonts(source,attached,stage.provenance,stage.children,[],[pair,pair]).length,0);
 assert.equal(proposePdfFonts(source,attached,[...stage.provenance,{sourceId:pair.dateSourceId,page:1,blockId:"extra"}],stage.children,[],[pair]).length,0);
 const edited=structuredClone(attached);edited.rows[0].runs[0].bold=true;
 assert.equal(proposePdfFonts(source,edited,stage.provenance,stage.children,[],[pair]).length,0);
 updated[0].dates="2020–2024";
 assert.equal(proposePdfFonts(source,attached,stage.provenance,updated,[],[pair]).length,0);
});

test("grouped standard literal bullet retains exact bundled face and reversible continuation; no lexical deletion",()=>{
 const e=emptyPdfEvidence();
 appendPdfPage(e,{number:1,width:612,height:792,rotation:0,convert:(x,y)=>[x,792-y],fonts:new Map(),annotations:[],items:[
  {...item("• Long fictional source text running close to the right edge","a",44,700),width:492},
  {...item("continued text","b",54,688),width:75},
 ]});
 const source={...e,observedFaceNames:{"pdf-row-1":"Inter-Medium","pdf-row-2":"Inter-Medium"}};
 const review=e.evidence;
 const group=proposePdfGroups(source,review).find(g=>g.kind==="bullet");
 assert(group);
 const grouped=applyPdfGroup(source,review,group);
 const staged=stageImport(grouped);
 assert.deepEqual(proposePdfFonts(source,grouped,staged.provenance,staged.children).map(p=>p.face),[
  {font:"Inter",weight:500,italic:false},{font:"Inter",weight:500,italic:false}]);
 const [pair]=proposePdfContinuations(source,grouped);
 assert(pair);
 const joined=attachPdfContinuation(source,grouped,pair),stage=stageImport(joined);
 assert.equal(joined.rows[0].kind,"bullet");
 assert.equal(joined.rows[0].runs.map(r=>r.text).join(""),"Long fictional source text running close to the right edge continued text");
 assert.deepEqual(proposePdfFonts(source,joined,stage.provenance,stage.children,[pair]).map(p=>p.face),[{font:"Inter",weight:500,italic:false}]);
 assert.deepEqual(detachPdfContinuation(source,joined,pair),grouped);
 assert.equal(proposePdfFonts(source,joined,stage.provenance,stage.children).length,0);
 const tampered=structuredClone(grouped);tampered.rows[0].runs[0].text=tampered.rows[0].runs[0].text.slice(5);
 assert.deepEqual(proposePdfContinuations(source,tampered),[]);
 assert.equal(proposePdfFonts(source,tampered,staged.provenance,staged.children).some(p=>p.sourceId===group.sourceId),false);
 const linked=structuredClone(source);linked.evidence.rows[0].runs[0].link={href:"https://example.test/a",evidence:"exact-annotation-span"};
 assert.deepEqual(proposePdfContinuations(linked,grouped),[]);
 assert.equal(proposePdfFonts(linked,grouped,staged.provenance,staged.children).some(p=>p.sourceId===group.sourceId),false);
});

import {exactPdfFaceCoversText} from './pdf-font-review.ts';
test('SHA-pinned Raleway Latin faces use exact PostScript and full names with subset glyph coverage',()=>{
 const f=exactBundledPdfFace('ABCDEF+Raleway-Bold')!;assert.deepEqual(f,{font:'Raleway',weight:700,italic:false});
 assert.deepEqual(exactBundledPdfFace('Raleway Bold Italic'),{font:'Raleway',weight:700,italic:true});
 assert.equal(exactBundledPdfFace('Raleway-Boldish'),undefined);
 assert.equal(exactPdfFaceCoversText(f,'JORDAN EXAMPLE — résumé'),true);assert.equal(exactPdfFaceCoversText(f,'Résumé 😀'),false);
});
test('source heading face can be selected only when all visible descendants independently prove their own face',()=>{
 const e=emptyPdfEvidence();appendPdfPage(e,{number:1,width:612,height:792,rotation:0,convert:(x,y)=>[x,792-y],fonts:new Map([['h','Raleway-Bold'],['n','NotoSans-Regular']]),annotations:[],items:[item('Expertise','h',40,700),item('Verified child','n',40,680)]});
 const source={...e,observedFaceNames:{'pdf-row-1':'Raleway-Bold','pdf-row-2':'NotoSans-Regular'}};
 const review:ImportEvidence=structuredClone(source.evidence);review.rows[0].kind='heading';const staged=stageImport(review);
 const p=()=>proposePdfFonts(source,review,staged.provenance,staged.children);assert.deepEqual(p().map(x=>x.face.font),['Raleway','Noto Sans']);
 const applied=applyPdfFonts(staged.children,p());assert.equal(applied[0].typography?.font,'Raleway');assert.equal(applied[0].children?.[0].typography?.font,'Noto Sans');
 source.observedFaceNames['pdf-row-2']='Unknown';assert.deepEqual(p(),[]);
});
test('accepted exact mixed same-family descendant emphasis isolates it from a recovered heading face',()=>{
 const e=emptyPdfEvidence();appendPdfPage(e,{number:1,width:612,height:792,rotation:0,convert:(x,y)=>[x,792-y],fonts:new Map([['h','Raleway-Bold'],['n','NotoSans-Regular'],['b','NotoSans-Bold']]),annotations:[],items:[item('Expertise','h',40,700),item('Regular','n',40,680,false),item('Bold','b',85,680)]});
 const source={...e,observedFaceNames:{'pdf-row-1':'Raleway-Bold'},visualEvidence:{pages:[],rows:{'pdf-row-2':[{text:'Regular',start:0,end:7,bbox:[40,102,80,112] as [number,number,number,number],faceName:'NotoSans-Regular'},{text:'Bold',start:8,end:12,bbox:[85,102,125,112] as [number,number,number,number],faceName:'NotoSans-Bold'}]}}};
 const review:ImportEvidence=structuredClone(source.evidence);review.rows[0].kind='heading';const st=stageImport(review);
 assert.deepEqual(proposePdfFonts(source,review,st.provenance,st.children),[]);
 assert.deepEqual(proposePdfFonts(source,review,st.provenance,st.children,[],[],true).map(p=>p.face.font),['Raleway']);
 source.visualEvidence.rows['pdf-row-2'][1].faceName='Unknown';assert.deepEqual(proposePdfFonts(source,review,st.provenance,st.children,[],[],true),[]);
});
