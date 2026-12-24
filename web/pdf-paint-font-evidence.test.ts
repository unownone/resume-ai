import test from "node:test";
import assert from "node:assert/strict";
import registry from "../packages/fonts/source-font-versions.json" with {type:"json"};
import {appendPdfPage,emptyPdfEvidence,mergeVerifiedVisualEvidence} from "./pdf-import-evidence.ts";
import {resolvePdfReviewedSpanFace} from "./historical-font-review.ts";
import {bindPdfPaintFontResources,validatePdfPaintFontBindings} from "./pdf-paint-font-evidence.ts";
import type {PdfFontResourceEvidence} from "./pdf-font-version.ts";
function resource(name:string,id:string):PdfFontResourceEvidence{
 const f=registry.records.find(f=>f.version==="2.004"&&f.postScript===name)!;
 return {page:1,resourceId:id,faceName:name,version:{version:f.version,headRevisionFixed:f.headRevisionFixed,evidence:"converted-sfnt-name-head"},
   glyphWidths:[...new Set("ailmnrbcdh")].sort().map(unicode=>({unicode,widthEm:(f.widths as Record<string,number>)[String(unicode.codePointAt(0)!)]!/f.unitsPerEm}))};
}
const regular=resource("NotoSans-Regular","g_r"),bold=resource("NotoSans-Bold","g_b");
const page={number:1,width:612,height:792,rotation:0,annotations:[],convert:(x:number,y:number)=>[x,792-y],fonts:new Map([["g_r",regular.faceName],["g_b",bold.faceName]]),
 items:[{str:"ordinary ",transform:[10,0,0,10,20,700],width:40,height:10,fontName:"g_r",hasEOL:false},{str:"strong",transform:[12,0,0,12,60,700],width:35,height:12,fontName:"g_b",hasEOL:true}],
 segments:[{text:"ordinary ",fontId:"g_r",size:10,x:20,y:700,endX:60,paintIndex:4,color:"#111111"},{text:"strong",fontId:"g_b",size:12,x:60,y:700,endX:95,paintIndex:9,color:"#111111"}]};
function extraction(){
 const primary=emptyPdfEvidence(),verified=emptyPdfEvidence();
 appendPdfPage(primary,{...page,fonts:new Map()});
 appendPdfPage(verified,{...page,fontResources:new Map([["g_r",regular],["g_b",bold]]),visualPage:{page:1,complete:true,elements:[]}});
 return {primary,verified};
}
test("mixed physical source row binds each exact operator resource, no single-row resource or program bytes",()=>{
 const {primary,verified}=extraction(),visual=verified.visualEvidence!;
 assert.equal(verified.evidence.rows.length,1);assert.equal(visual.rowFontResources,undefined);
 assert.deepEqual({...visual.paintFontResources},{"1:4":{sourceId:"pdf-row-1",resourceKey:"1:g_r"},"1:9":{sourceId:"pdf-row-1",resourceKey:"1:g_b"}});
 assert(validatePdfPaintFontBindings(verified,visual));const merged=mergeVerifiedVisualEvidence(primary,verified);assert(merged.visualEvidence);
 const [a,b]=merged.visualEvidence!.rows["pdf-row-1"],alias="Noto Sans (2.004)";
 assert.equal(resolvePdfReviewedSpanFace(merged,"pdf-row-1",a,alias)?.font,alias);
 assert.equal(resolvePdfReviewedSpanFace(merged,"pdf-row-1",b,alias)?.weight,700);
 assert.equal(resolvePdfReviewedSpanFace(merged,"pdf-row-1",b,"Noto Sans")?.font,"Noto Sans");
 const wrong=structuredClone(merged);wrong.visualEvidence!.paintFontResources!["1:9"].resourceKey="1:g_r";
 assert.equal(resolvePdfReviewedSpanFace(wrong,"pdf-row-1",b,alias),undefined);
 assert(!validatePdfPaintFontBindings(wrong,wrong.visualEvidence!));
 const noVersion=structuredClone(merged);delete noVersion.visualEvidence!.fontResources!["1:g_b"].version;
 noVersion.visualEvidence!.fontResources!["1:g_b"].glyphWidths=[];assert.equal(resolvePdfReviewedSpanFace(noVersion,"pdf-row-1",b,alias),undefined);
 const stale={...b,text:"wrong!"};assert.equal(resolvePdfReviewedSpanFace(merged,"pdf-row-1",stale,alias),undefined);
});
test("operator ambiguity, changed source face/text/geometry or missing resource never provides paint binding",()=>{
 const {verified}=extraction(),visual=verified.visualEvidence!,g=verified.pages[0].rows;
 const calculate=(segments=page.segments,v=visual)=>bindPdfPaintFontResources(1,g,v,segments,page.convert);
 assert(!calculate([...page.segments,page.segments[1]])["1:9"]);
 for(const change of [{...page.segments[1],text:"changed"},{...page.segments[1],fontId:"g_r"},{...page.segments[1],x:61},{...page.segments[1],size:11},{...page.segments[1],y:701},{...page.segments[1],endX:96}]){
   assert(!calculate([page.segments[0],change])["1:9"]);
 }
 const copy=structuredClone(visual);copy.rows["pdf-row-1"].push({...copy.rows["pdf-row-1"][1]});assert(!calculate(page.segments,copy)["1:9"]);
 const absent=structuredClone(visual);delete absent.fontResources!["1:g_b"];assert(!calculate(page.segments,absent)["1:9"]);
});
