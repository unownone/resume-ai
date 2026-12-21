import assert from "node:assert/strict";
import test from "node:test";
import {paginate} from "./paginate.ts";
import {paginateWithSourceContinuation} from "./source-continuation.ts";
const anchor={revision:1,beforeId:"note-37",afterId:"note-38"};
const row=(id:string,height=10)=>({id,type:"paragraph",height,before:0,keep:false});
const witness=[row("note-37"),row("note-38"),row("note-39")];
const names=(pages:ReturnType<typeof plan>)=>pages.map(p=>p.map(r=>r.id));
const plan=(rows:ReturnType<typeof row>[])=>paginate(rows,30);
test("valid first-page adjacent pair moves only its continuation to page two",()=>{
  assert.deepEqual(names(paginateWithSourceContinuation(witness,30,plan,anchor)),[["note-37"],["note-38","note-39"]]);
});
test("both rows already on natural page two must not add page three",()=>{
  const rows=[row("header",30),...witness];
  assert.deepEqual(names(paginateWithSourceContinuation(rows,30,plan,anchor)),names(plan(rows)));
  assert.equal(plan(rows).length,2);
});
test("natural page crossing already satisfies the transition",()=>{
  const rows=[row("header",20),...witness];
  assert.deepEqual(names(paginateWithSourceContinuation(rows,30,plan,anchor)),names(plan(rows)));
});
