import test from "node:test";
import assert from "node:assert/strict";
import {inlineHeadingPair} from "./inline-heading.ts";
import type {ResumeNode} from "./types.ts";
const paragraph:ResumeNode={id:"p",type:"paragraph",text:"A preceding paragraph."};
const section:ResumeNode={id:"s",type:"section",text:"Heading",inlineAfter:"p",typography:{spaceBefore:0},children:[{id:"c",type:"paragraph",text:"Section child."}]};
test("verified inline heading relation preserves distinct section and predecessor",()=>{
 assert(inlineHeadingPair(paragraph,section));
 assert(!inlineHeadingPair(undefined,section));
 assert(!inlineHeadingPair({...paragraph,id:"other"},section));
 assert(!inlineHeadingPair({...paragraph,hidden:true},section));
 assert(!inlineHeadingPair({...paragraph,dividerAfter:{color:"#000000",widthPt:.5,gapPt:2}},section));
 assert(!inlineHeadingPair(paragraph,{...section,typography:{spaceBefore:3}}));
 assert(!inlineHeadingPair(paragraph,{...section,pageBreakBefore:true}));
 assert(!inlineHeadingPair({...paragraph,text:"Line\nnext"},section));
});
