import {test} from "node:test";
import assert from "node:assert/strict";
import {nativeBodyRelativeLeading,nativeHeadingRelativeLeading,nativeInlineHeadingRelativeLeading,nativeBorderAdjacentBefore,nativeDisplayGeometry,nativeDisplayRow,reviewedNativeDisplayLeading} from "./native-leading.ts";
import type {NativeDisplayRow} from "./native-leading.ts";

const first:NativeDisplayRow={text:"JORDAN EXAMPLE",family:"Raleway",weight:700,italic:false,sizePt:24.787050247192383};
const next:NativeDisplayRow={text:"Senior Financial Operations Lead",family:"Noto Sans",weight:400,italic:false,sizePt:14.346199989318848};
const proof={baseTopInsetMm:14,sourceFirstBaselinePt:57.40802001953125,sourceNextBaselinePt:71.35601806640625};

test("native editable relative leading is derived from exact pinned face and source baselines",()=>{
 assert.equal(nativeDisplayGeometry(first)?.ascent,23.5);
 assert.ok(Math.abs(nativeDisplayGeometry(first)!.descent-5.85)<1e-9);
 assert.ok(Math.abs(nativeDisplayGeometry(next)!.ascent-15.5005)<1e-9);
 assert.deepEqual(reviewedNativeDisplayLeading(proof,first,next,510,0),{first:181,next:148});
});

test("unknown face, unsupported glyphs and near wrapping fail closed",()=>{
 assert.equal(reviewedNativeDisplayLeading(proof,{...first,family:"Unknown family"},next,510,0),undefined);
 assert.equal(reviewedNativeDisplayLeading(proof,{...first,text:"JORDAN\nEXAMPLE"},next,510,0),undefined);
 assert.equal(reviewedNativeDisplayLeading(proof,{...first,text:"JORDAN ÉXAMPLE"},next,510,0),undefined);
 assert.equal(reviewedNativeDisplayLeading(proof,first,next,230,0),undefined);
});

test("unsafe glyph overlap and row geometry do not produce compact relative spacing",()=>{
 assert.equal(reviewedNativeDisplayLeading({...proof,sourceNextBaselinePt:66},first,next,510,0),undefined);
 assert.equal(reviewedNativeDisplayLeading({...proof,sourceFirstBaselinePt:42},first,next,510,0),undefined);
 assert.equal(reviewedNativeDisplayLeading(proof,first,{...next,sizePt:23},510,0),undefined);
 assert.equal(reviewedNativeDisplayLeading(proof,first,next,510,NaN),undefined);
});

test("known spacing is included in native prediction instead of silently erased",()=>{
 const spaced=reviewedNativeDisplayLeading({...proof,sourceNextBaselinePt:proof.sourceNextBaselinePt+2},first,next,510,2);
 assert.deepEqual(spaced,{first:181,next:148});
});

test("native row projection accepts only explicit uniform single-face leaves",()=>{
 const node={id:"one",type:"paragraph" as const,text:first.text,typography:{font:first.family,size:first.sizePt,weight:first.weight,lineHeight:1}};
 assert.deepEqual(nativeDisplayRow(node,{}),{...first,trackingPt:undefined});
 assert.equal(nativeDisplayRow({...node,richText:[{text:first.text,href:"https://example.test"}]},{}),undefined);
 assert.equal(nativeDisplayRow({...node,richText:[{text:first.text,sizePt:20}]},{}),undefined);
 assert.equal(nativeDisplayRow({...node,richText:[{text:first.text,bold:true}]},{typography:{emphasisFont:"Inter"}}),undefined);
 assert.equal(nativeDisplayRow({...node,typography:{...node.typography,underline:true}},{}),undefined);
});

test("native reviewed body pitch honors explicit physical leading on homogeneous safe glyphs",()=>{
 const row:NativeDisplayRow={family:"Noto Sans",weight:400,italic:false,sizePt:9.9626,text:"Introduced a budget variance library with clear definitions, source lineage and exception routing for every reported metric. •"};
 assert.equal(nativeBodyRelativeLeading(row,1.2),211);
 assert.equal(nativeBodyRelativeLeading({...row,text:"文字"},1.2),undefined);
 assert.equal(nativeBodyRelativeLeading({...row,family:"Unsupported font"},1.2),undefined);
 assert.equal(nativeBodyRelativeLeading({...row,text:"Týpography"},1.2),undefined);
 assert.equal(nativeBodyRelativeLeading(row,1.4),undefined);
 assert.equal(nativeBodyRelativeLeading(row,1.0),undefined);
});

test("reviewed single-line section heading translates physical leading without fitting or clipping",()=>{
 const row:NativeDisplayRow={family:"Noto Sans (2.004)",text:"Expertise",weight:700,italic:false,sizePt:11.9552,trackingPt:0};
 assert.equal(nativeHeadingRelativeLeading(row,1.18,125),207);
 for(const bad of [{...row,weight:400 as const},{...row,italic:true},{...row,family:"Unknown"},{...row,text:"Expertise\nOther"},{...row,text:"漢字"}])assert.equal(nativeHeadingRelativeLeading(bad,1.18,125),undefined);
 assert.equal(nativeHeadingRelativeLeading(row,1.18,60),undefined);
 assert.equal(nativeHeadingRelativeLeading(row,1,125),undefined);
 assert.equal(nativeHeadingRelativeLeading({...row,sizePt:20},1.18,125),undefined);
});

import {nativeMixedAdjacentLeading} from "./native-leading.ts";
import type {ResumeNode} from "../domain/types.ts";
test("mixed historical native source pitch uses both actual adjacent ink envelopes and exact prior auto leading",()=>{
 const font="Noto Sans (2.004)";
 const previous:ResumeNode={id:"a",type:"paragraph",text:"process leadership, coaching and governance. These results are fictional",typography:{font,size:9.9626,weight:400,italic:false,lineHeight:1.2}};
 const mixed:ResumeNode={id:"b",type:"paragraph",text:"illustrations, not claims about a real employer. Experience",typography:{font,size:9.9626,weight:400,italic:false,lineHeight:1,spaceBefore:0},richText:[{text:"illustrations, not claims about a real employer.",sizePt:9.9626,color:"#000000"},{text:" "},{text:"Experience",sizePt:11.9552,bold:true,color:"#192b3b"}]};
 const following:ResumeNode={id:"c",type:"role",text:"Juniper Example Partners — Senior Lead ",dates:"2022–2026",typography:{font,size:9.9626,weight:700,italic:false,spaceBefore:15.19}};
 const design={typography:{date:{font,size:9.9626,italic:true}}};
 const proof={sourcePreviousPitchPt:11.955017,sourceNextPitchPt:27.894958};
 assert.equal(nativeMixedAdjacentLeading(previous,mixed,following,proof,design),175);
 assert.equal(nativeMixedAdjacentLeading(previous,mixed,following,{...proof,sourcePreviousPitchPt:11.5},design),undefined);
 assert.equal(nativeMixedAdjacentLeading(previous,mixed,{...following,typography:{...following.typography,spaceBefore:1}},proof,design),undefined);
 assert.equal(nativeMixedAdjacentLeading(previous,{...mixed,richText:[{text:mixed.text,sizePt:9.9626}]},following,proof,design),undefined);
 assert.equal(nativeMixedAdjacentLeading(previous,{...mixed,typography:{...mixed.typography,font:"Noto Sans"}},following,proof,design),undefined);
});

import {reviewedNativeThirdLeading} from "./native-leading.ts";
test("independently verified native third baseline uses ordinary positive gap beyond native 100% ascender",()=>{
 const previous:NativeDisplayRow={text:"Platform Engineer",family:"Inter",sizePt:11.9552,weight:400,italic:false};
 const third:ResumeNode={id:"c",type:"paragraph",text:"mira@example.test Project portfolio Example City",typography:{font:"Inter",size:9.9626,weight:400,italic:false,spaceBefore:1.76},richText:[{text:"mira@example.test",href:"mailto:mira@example.test"},{text:" "},{text:"Project portfolio",href:"https://example.test/mira"},{text:" Example City"}]};
 const next:ResumeNode={id:"d",type:"paragraph",text:"Summary",typography:{font:"Inter",size:11.9552,weight:700,italic:false,spaceBefore:3.14}};
 const proof={sourceNextBaselinePt:69.422,third:{sourceBaselinePt:83.369,sourceFollowingBaselinePt:102.298}},design={typography:{underlineLinks:false}};
 assert.deepEqual(reviewedNativeThirdLeading(proof,previous,third,next,design,180,520),{line:240,beforePt:2.1});
 assert.equal(reviewedNativeThirdLeading(proof,previous,third,next,design,264,520),undefined);
 assert.equal(reviewedNativeThirdLeading({...proof,third:{...proof.third,sourceFollowingBaselinePt:85}},previous,third,next,design,180,520),undefined);
 assert.equal(reviewedNativeThirdLeading(proof,previous,third,next,{typography:{underlineLinks:true}},180,520),undefined);
 assert.equal(reviewedNativeThirdLeading(proof,previous,third,next,design,180,130),undefined);
});


test("verified mixed inline body proportional pitch preserves safe owned glyph envelopes",()=>{
 const body:NativeDisplayRow={text:"Ordinary body words with reviewed pitch.",family:"Noto Sans (2.004)",sizePt:9.9626,weight:400,italic:false,trackingPt:0};
 const heading:NativeDisplayRow={text:"Experience",family:body.family,sizePt:11.9552,weight:700,italic:false,trackingPt:0};
 assert.equal(nativeInlineHeadingRelativeLeading(body,heading,1.2,352),211);
 assert.equal(nativeInlineHeadingRelativeLeading(body,{...heading,text:"W".repeat(80)},1.2,352),undefined);
 assert.equal(nativeInlineHeadingRelativeLeading(body,{...heading,family:"Unverified font"},1.2,352),undefined);
 assert.equal(nativeInlineHeadingRelativeLeading(body,{...heading,sizePt:18,text:"gy"},1.1,352),undefined);
 assert.equal(nativeInlineHeadingRelativeLeading({...body,italic:true},heading,1.2,352),undefined);
});


test("native border adjacent before spacing preserves only positive reviewed combined interval",()=>{
 assert.equal(nativeBorderAdjacentBefore(8.56,4.46),4);
 assert.equal(nativeBorderAdjacentBefore(8.56,5.96),5.5);
 assert.equal(nativeBorderAdjacentBefore(6.567,3.97),3.55);
 assert.equal(nativeBorderAdjacentBefore(8.4,4.46),4.85);
 assert.equal(nativeBorderAdjacentBefore(9,4.46),undefined);
 assert.equal(nativeBorderAdjacentBefore(8.51,.3),undefined);
 assert.equal(nativeBorderAdjacentBefore(-.3,4),undefined);
 assert.equal(nativeBorderAdjacentBefore(8.56,0),undefined);
 assert.equal(nativeBorderAdjacentBefore(8.4,80),undefined);
});

import {nativeMixedEntryBefore} from "./native-leading.ts";
test("source-reviewed heading first body entry solves exact pinned line metrics and legal positive twips",()=>{
 const font="Noto Sans (2.004)";
 const body:ResumeNode={id:"a",type:"paragraph",text:"Ten years improving reporting reliability, risk controls and cross-functional financial operations. Combines hands-on analytical work with pragmatic process leadership, coaching and governance. These results are fictional",typography:{font,size:9.9626,weight:400,lineHeight:1.2,spaceBefore:11.07,italic:false}};
 const heading:ResumeNode={id:"h",type:"section",text:"Profile",typography:{font,size:11.9552,weight:700,letterSpacing:0,italic:false},children:[body]};
 assert.equal(nativeMixedEntryBefore(heading,body,22.915,{},352,211),10.5);
 assert.equal(nativeMixedEntryBefore(heading,body,22.915,{},352,210),undefined);
 assert.equal(nativeMixedEntryBefore(heading,body,20,{},352,211),undefined);
 assert.equal(nativeMixedEntryBefore({...heading,dividerAfter:{style:"solid",color:"#000000",widthPt:1,gapPt:2} as ResumeNode["dividerAfter"]},body,22.915,{},352,211),undefined);
 assert.equal(nativeMixedEntryBefore({...heading,children:[]},body,22.915,{},352,211),undefined);
 assert.equal(nativeMixedEntryBefore(heading,body,22.915,{},10,211),undefined);
});

import {nativeMixedExitBefore} from "./native-leading.ts";
test("source mixed exit derives legal role gap from largest pinned auto descent and actual role minimum line",()=>{
 const font="Noto Sans (2.004)";
 const mixed:ResumeNode={id:"b",type:"paragraph",text:"illustrations, not claims about a real employer. Experience",typography:{font,size:9.9626,weight:400,italic:false,lineHeight:1,spaceBefore:0},richText:[{text:"illustrations, not claims about a real employer.",sizePt:9.9626,color:"#000000"},{text:" "},{text:"Experience",sizePt:11.9552,bold:true,color:"#192b3b"}]};
 const role:ResumeNode={id:"c",type:"role",text:"Juniper Example Partners — Senior Lead ",dates:"2022–2026",typography:{font,size:9.9626,weight:700,italic:false,spaceBefore:15.19}};
 const design={typography:{date:{font,size:9.9626,italic:true}}};
 assert.equal(nativeMixedExitBefore(mixed,role,27.895,design,175,undefined,13.55,352,15.19),14.65);
 assert.equal(nativeMixedExitBefore(mixed,role,27.895,design,175,undefined,14.5,352,15.19),undefined);
 assert.equal(nativeMixedExitBefore(mixed,role,20,design,175,undefined,13.55,352,15.19),undefined);
 assert.equal(nativeMixedExitBefore(mixed,{...role,dates:undefined},27.895,design,175,undefined,13.55,352,15.19),undefined);
 assert.equal(nativeMixedExitBefore(mixed,role,27.895,design,175,undefined,13.55,200,15.19),undefined);
 assert.equal(nativeMixedExitBefore({...mixed,richText:[{text:mixed.text}]},role,27.895,design,175,undefined,13.55,352,15.19),undefined);
});
