import {test} from "node:test";
import assert from "node:assert/strict";
import {joinInlineHeadingRows,supportsInlineHeadingAlignment} from "./inline-heading-flow.ts";
import type {ResumeNode} from "../packages/domain/types.ts";
type Row={id:string;text:string;ink:string;inlineHeading?:Row};
const p:ResumeNode={id:"p",type:"paragraph",text:"Preceding content."};
const h:ResumeNode={id:"h",type:"section",text:"Heading",inlineAfter:"p",typography:{spaceBefore:0},children:[{id:"child",type:"paragraph",text:"Body"}]};
const c=h.children![0];
const rows=(nodes:ResumeNode[])=>nodes.map(node=>({node,row:{id:node.id,text:node.text,ink:node.type==="section"?"#192b3b":"#000000"} as Row}));
test("joined heading preserves its own semantic ID and style, body and children each once",()=>{
 const original=rows([p,h,c]);const output=joinInlineHeadingRows(original,()=>true);
 assert.equal(output.length,2);assert.deepEqual(output[0].inlineHeading,original[1].row);
 assert.equal(output[0].text,p.text);assert.equal(output[1].id,c.id);
 assert.equal(original[0].row.inlineHeading,undefined);
});
test("stale, reordered, separately selected, hidden, unsupported and barrier pairs remain ordinary rows",()=>{
 for(const nodes of [[h,p],[h],[p,{...h,inlineAfter:"wrong"}],[{...p,hidden:true},h],[p,c,h],[p,{...h,typography:{spaceBefore:2}}]])assert.equal(joinInlineHeadingRows(rows(nodes),()=>true).length,nodes.length);
 assert.equal(joinInlineHeadingRows(rows([p,h]),()=>false).length,2);
 const barrier=rows([p,h]).map((row,index)=>({...row,barrierBefore:index===1}));
 assert.equal(joinInlineHeadingRows(barrier,()=>true).length,2);
 // Different physical regions are passed separately by the caller.
 assert.equal(joinInlineHeadingRows(rows([p]),()=>true).length,1);
 assert.equal(joinInlineHeadingRows(rows([h,c]),()=>true).length,2);
});

test("ordinary justified prior paragraph supports a ragged final line; centered, right and forced heading alignments do not",()=>{
 assert(supportsInlineHeadingAlignment("justify","left"));
 assert(supportsInlineHeadingAlignment("left","left"));
 for(const a of ["center","right","start","end",undefined])assert(!supportsInlineHeadingAlignment(a,"left"));
 for(const a of ["justify","center","right",undefined])assert(!supportsInlineHeadingAlignment("justify",a));
 const original=rows([p,h,c]);
 const output=joinInlineHeadingRows(original,()=>supportsInlineHeadingAlignment("justify","left"));
 assert.equal(output[0].inlineHeading?.id,h.id);assert.equal(output[1].id,c.id);
});
