import test from "node:test";
import assert from "node:assert/strict";
import { correctImport,importCounts,reviewFinding,replacementAllowed,clearImportRejection } from "./import-review.ts";
import type { ImportEvidence } from "../server/import-evidence.ts";
import type { ResumeDraft } from "../packages/domain/types.ts";

const source:ImportEvidence={format:"pdf",rows:[
 {sourceId:"role",page:2,kind:"role",runs:[{text:"Engineer",bold:true,link:{href:"https://example.test",evidence:"ambiguous"}}],date:{text:"2021–2024",basis:"ambiguous"},observedFont:"Source Font"},
 {sourceId:"bullet",page:2,kind:"bullet",runs:[{text:"Evidence"}]}
]};
test("review keeps original unchanged and reports before/proposed/impact",()=>{
 const omitted=correctImport(source,{kind:"link",sourceId:"role",runIndex:0,value:null});
 assert.equal(omitted.rows[0].runs[0].text,"Engineer");
 assert.equal(omitted.rows[0].runs[0].link,undefined);
 assert.equal(source.rows[0].runs[0].link?.evidence,"ambiguous");
 const f=reviewFinding({sourceId:"role",page:2,blockId:"import-row-1",code:"link_unconfirmed",runIndex:0},source,omitted,"Inter");
 assert.match(f.location,/Page 2.*role.*text run 1/);
 assert.equal(f.before,"https://example.test");
 assert.match(f.after,/No hyperlink/);
 assert.match(f.impact,/source-confirmed/);
});
test("source correction cannot invent a URL or detach a title date",()=>{
 for(const value of ["javascript:alert(1)","https://a:b@example.test","about:blank","https://example.test/?a=bad value"])
   assert.throws(()=>correctImport(source,{kind:"link",sourceId:"role",runIndex:0,value}));
 const linked=correctImport(source,{kind:"link",sourceId:"role",runIndex:0,value:"https://example.test/?a=1&b=2"});
 assert.equal(linked.rows[0].runs[0].link?.href,"https://example.test/?a=1&b=2");
 const dated=correctImport(source,{kind:"date",sourceId:"role",value:"separate"});
 assert.equal(dated.rows[0].date?.text,"2021–2024");assert.equal(dated.rows[0].date?.basis,"explicit-field");
 const inline=structuredClone(source);inline.rows[0].runs[0].text+=" 2021–2024";
 assert.throws(()=>correctImport(inline,{kind:"date",sourceId:"role",value:"separate"}));
 const noDate=correctImport(source,{kind:"date",sourceId:"role",value:"omit"});
 assert.equal(noDate.rows[0].date,undefined);
 assert.equal(noDate.rows[0].runs[0].text,"Engineer");
});
test("explicit omission and counts",()=>{
 const one=correctImport(source,{kind:"omit-row",sourceId:"bullet"});
 assert.equal(one.rows.length,1);assert.throws(()=>correctImport(one,{kind:"omit-row",sourceId:"role"}));
 assert.deepEqual(importCounts([{id:"s",type:"section",text:"Work",children:[{id:"p",type:"paragraph",text:"hi"}]}]),{sections:1,blocks:2});
});
test("replacement is locked to clean, explicit same-revision anchor",()=>{
 const anchor:ResumeDraft={id:"a",name:"Synthetic",folderId:"f",revision:1,children:[],design:{}};
 assert.equal(replacementAllowed(anchor,anchor,false),true);
 assert.equal(replacementAllowed(anchor,{...anchor,revision:2},false),false);
 assert.equal(replacementAllowed(anchor,{...anchor,lockMode:"template"},false),false);
 assert.equal(replacementAllowed(anchor,{...anchor,lockMode:"resume"},false),false);
 assert.equal(replacementAllowed(anchor,anchor,true),false);
});

test("reading-order corrections retain source IDs and describe incomplete extraction",()=>{
 const moved=correctImport(source,{kind:"move-row",sourceId:"bullet",direction:-1});
 assert.deepEqual(moved.rows.map(r=>r.sourceId),["bullet","role"]);assert.deepEqual(source.rows.map(r=>r.sourceId),["role","bullet"]);
 assert.throws(()=>correctImport(moved,{kind:"move-row",sourceId:"bullet",direction:-1}));
});

test("only explicit rejections permit retry after a remote import write",()=>{
  for(const status of [400,401,403,404,409,412,422,429])assert(clearImportRejection({status}));
  for(const error of [{status:500},{status:200},{status:408},new TypeError("network"),null])assert(!clearImportRejection(error));
});
