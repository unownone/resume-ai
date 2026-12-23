import test from "node:test";
import assert from "node:assert/strict";
import type { PdfFontEvidence } from "./pdf-font-review.ts";
import type { ImportEvidence } from "../server/import-evidence.ts";
import {stageImport} from "../server/import-evidence.ts";
import {proposePdfSourceTracking,applyPdfSourceTracking,type SourceTrackingMetric} from "./pdf-source-tracking-review.ts";
const value="Sample Display";
function sample(kind:"header"|"heading"="header"){
 const size=kind==="header"?24:12,width=kind==="header"?180:90,track=kind==="header"?-.035*size:-.02*size;
 const source:PdfFontEvidence={evidence:{format:"pdf",rows:[{sourceId:"a",page:1,kind:"paragraph",runs:[{text:value}],observedFont:"Inter-Bold"}]},
  pages:[{page:1,widthPt:595,heightPt:842,rotation:0,rows:[{sourceId:"a",bbox:[42,30,42+width,30+size],measuredSizePt:size}]}],warnings:[],
  observedFaceNames:{a:"Inter-Bold"},visualEvidence:{pages:[],rows:{a:[{text:value,bbox:[42,30,42+width,30+size],start:0,end:value.length,sizePt:size,faceName:"Inter-Bold"}]}}};
 const review:ImportEvidence={format:"pdf",rows:[{...source.evidence.rows[0],kind}]};
 const staged=stageImport(review);staged.children[0].typography={font:"Inter",weight:700,size,italic:false};
 const metric:SourceTrackingMetric={id:staged.children[0].id,text:value,font:"Inter",weight:700,sizePt:size,italic:false,loadedFace:true,singleLine:true,
 naturalWidthPt:width+.02,renderedWidthPt:width+.02+track*value.length,trackingPt:track};
 return {source,review,staged,metric};
}
const proposed=(s:ReturnType<typeof sample>)=>proposePdfSourceTracking(s.source,s.review,s.staged.provenance,s.staged.children,[s.metric]);
test("independent natural glyph width proves removal of default negative tracking on exact reviewed headings",()=>{
 for(const kind of ["header","heading"] as const){
  const s=sample(kind),p=proposed(s);assert.equal(p.length,1);assert.equal(p[0].letterSpacing,0);
  const result=applyPdfSourceTracking(s.staged.children,p);assert.equal(result[0].typography?.letterSpacing,0);
  assert.equal(s.staged.children[0].typography?.letterSpacing,undefined);assert.equal(result[0].text,value);
 }
});
test("font substitution, edited source or candidate, unexplained width, explicit tracking and unverified metrics reject",()=>{
 for(const mutate of [
  (s:ReturnType<typeof sample>)=>{s.metric.naturalWidthPt+=.5},
  (s:ReturnType<typeof sample>)=>{s.metric.renderedWidthPt-=2},
  (s:ReturnType<typeof sample>)=>{s.metric.font="Noto Sans"},
  (s:ReturnType<typeof sample>)=>{s.metric.loadedFace=false},
  (s:ReturnType<typeof sample>)=>{s.metric.singleLine=false},
  (s:ReturnType<typeof sample>)=>{s.metric.trackingPt=0},
  (s:ReturnType<typeof sample>)=>{s.review.rows[0].runs=[{text:"Edited"}]},
  (s:ReturnType<typeof sample>)=>{s.staged.children[0].text="Edited"},
  (s:ReturnType<typeof sample>)=>{s.staged.children[0].typography!.letterSpacing=-1},
  (s:ReturnType<typeof sample>)=>{s.source.visualEvidence!.rows.a[0].faceName="Inter-Regular"},
 ]){
  const s=sample();mutate(s);assert.equal(proposed(s).length,0);
 }
 const s=sample();assert.equal(proposePdfSourceTracking(s.source,s.review,s.staged.provenance,s.staged.children,[s.metric],{layout:"single"}).length,0);
});
test("source heading tracking must not leak into another heading's unreviewed default spacing",()=>{
 const s=sample("heading");
 s.staged.children[0].children=[{id:"child",type:"section",text:"Unknown heading"}];
 assert.equal(proposed(s).length,0);
 s.staged.children[0].children[0].typography={letterSpacing:-.24};assert.equal(proposed(s).length,1);
 s.staged.children[0].children=[{id:"body",type:"paragraph",text:"Ordinary body uses normal tracking"}];
 assert.equal(proposed(s).length,1);
});
