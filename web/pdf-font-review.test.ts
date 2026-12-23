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
