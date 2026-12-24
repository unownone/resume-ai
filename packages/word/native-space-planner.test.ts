import {test} from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {verifyNativeSpaceFace,planReviewedNativeBlank,planExplicitNativeSeparator,planInklessReviewedNativeBlank} from "./native-space-planner.ts";
const req={family:"Noto Sans",weight:400 as const,italic:false};
const style={...req,sizePt:9.9626};
const bytes=await readFile(new URL("../../public/fonts/pinned/notosans-normal-400-1329cf63606f.woff",import.meta.url));
const face=await verifyNativeSpaceFace(req,Uint8Array.from(bytes));
assert.ok(face);
const base={previousWord:"Introduced",nextWord:"a",spacePt:1.853057861328125,previous:style,blank:style,next:style};
test("reviewed compressed lexical blank plans only an exact shaped terminal-pair signed twip change",()=>{
 const plan=planReviewedNativeBlank(base,face!);
 assert.equal(plan?.kind,"terminal-pair");
 assert.equal(plan?.spacingTwips,-15);
 if(plan?.kind==="terminal-pair"){assert.equal(plan.prefix,"Introduce");assert.equal(plan.pair,"d ");}
 assert.equal(plan?.face.sha256,"1329cf63606f10daddd4baa0c3ef9ae15c6d86a670c272fa23daaeaa1829c9ea");
 assert.equal(plan?.face.postscriptName,"NotoSans-Regular");
});
test("source-proven expanded blank stays native literal space",()=>{
 const plan=planReviewedNativeBlank({...base,spacePt:9.9626},face!);
 assert.equal(plan?.kind,"space");
 assert.equal(plan?.spacingTwips,147);
});
test("kerning, ligatures, mixed styles, marked links and unsupported Unicode fail closed",()=>{
 assert.equal(planReviewedNativeBlank({...base,previousWord:"AV"},face!),undefined);
 assert.equal(planReviewedNativeBlank({...base,previousWord:"fi"},face!),undefined);
 assert.equal(planReviewedNativeBlank({...base,previousWord:"é"},face!),undefined);
 assert.equal(planReviewedNativeBlank({...base,next:{...style,weight:700}},face!),undefined);
 assert.equal(planReviewedNativeBlank({...base,blank:{...style,href:"https://example.test"}},face!),undefined);
 assert.equal(planReviewedNativeBlank({...base,blank:{...style,trackingPt:.2}},face!),undefined);
 assert.equal(planReviewedNativeBlank({...base,blank:{...style,underline:true}},face!),undefined);
 assert.equal(planReviewedNativeBlank({...base,spacePt:.1},face!),undefined);
});
test("font face provenance must match exact pinned bytes and style",async()=>{
 const bad=Uint8Array.from(bytes);bad[20]^=1;
 assert.equal(await verifyNativeSpaceFace(req,bad),undefined);
 assert.equal(await verifyNativeSpaceFace({...req,weight:700},Uint8Array.from(bytes)),undefined);
});

test("source-selected historical alias requires its exact licensed face, not newer same-name bytes",async()=>{
 const historical={...req,family:"Noto Sans (2.004)"};
 const old=await readFile(new URL("../../public/fonts/historical/notosans-2004-normal-400-89c3c497f618.ttf",import.meta.url));
 const verified=await verifyNativeSpaceFace(historical,Uint8Array.from(old));
 assert.ok(verified);
 const hstyle={...style,family:historical.family};
 const plan=planReviewedNativeBlank({...base,previous:hstyle,blank:hstyle,next:hstyle},verified);
 assert.equal(plan?.kind,"terminal-pair");
 assert.match(plan!.face.version!,/2\.004/);
 assert.equal(await verifyNativeSpaceFace(historical,Uint8Array.from(bytes)),undefined);
});

test("explicit positive unlinked separator preserves adjacent links and existing paint",()=>{
 const positive={...base,spacePt:9.9626,previous:{...style,href:"https://example.test/one",underline:true},next:{...style,href:"https://example.test/two",underline:true}};
 const plan=planExplicitNativeSeparator(positive,face!);
 assert.equal(plan?.kind,"space");assert.equal(plan?.spacingTwips,147);
 assert.equal(planExplicitNativeSeparator({...positive,blank:{...style,href:"https://example.test/one"}},face!),undefined);
 assert.equal(planExplicitNativeSeparator({...positive,spacePt:2},face!),undefined);
 assert.equal(planExplicitNativeSeparator({...positive,next:{...style,weight:700}},face!),undefined);
 assert.equal(planExplicitNativeSeparator({...positive,previous:{...style,strike:true}},face!),undefined);
});

test("reviewed inkless fixed blank never moves negative spacing into a different link or extends an underline",()=>{
 const link="https://example.test/source";
 const selected={...base,spacePt:2.3312,previousWord:"mentoring",nextWord:"notebook",previous:{...style,href:link},blank:{...style,href:link},next:{...style,href:link}};
 const p=planInklessReviewedNativeBlank(selected,face!);
 assert.equal(p?.kind,"terminal-pair");
 assert.equal(planInklessReviewedNativeBlank({...selected,blank:style,next:style},face!),undefined);
 assert.equal(planInklessReviewedNativeBlank({...selected,previous:{...selected.previous,underline:true}},face!),undefined);
 const ordinary={...selected,previous:style,blank:style,next:{...style,href:link,underline:true}};
 assert.equal(planInklessReviewedNativeBlank(ordinary,face!)?.kind,"terminal-pair");
 assert.equal(planInklessReviewedNativeBlank({...selected,spacePt:3.3674,blank:style,next:style},face!)?.kind,"space");
});
