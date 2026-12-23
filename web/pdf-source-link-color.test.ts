import test from "node:test";
import assert from "node:assert/strict";
import type {PdfEvidence} from "./pdf-import-evidence.ts";
import type {ResumeNode} from "../packages/domain/types.ts";
import {proposePdfLinkAccent,exactSourceTextColors,exactSpanColor} from "./pdf-source-link-color.ts";
const bbox:[number,number,number,number]=[10,10,20,20];
const runs=[{text:"A",link:{href:"https://example.test/a",evidence:"exact-annotation-span" as const}},{text:" "},{text:"B",link:{href:"https://example.test/b",evidence:"exact-annotation-span" as const}},{text:" Black"}];
const source:PdfEvidence={evidence:{format:"pdf",rows:[{sourceId:"r",page:1,kind:"paragraph",runs}]},pages:[],warnings:[],visualEvidence:{pages:[],rows:{r:[{text:"A",start:0,end:1,color:"#175b83",bbox},{text:"B",start:2,end:3,color:"#175B83",bbox},{text:"Black",start:4,end:9,color:"#000000",bbox}]}}};
const node:ResumeNode={id:"n",type:"paragraph",text:"A B Black",richText:runs.map(r=>({text:r.text,...(r.link?{href:r.link.href}:{})}))};
test("exact annotation glyph colors support global accent only for all visible unchanged links",()=>{
 assert.deepEqual(proposePdfLinkAccent(source,source.evidence,[node]),{color:"#175b83",count:2});
 assert.equal(exactSpanColor(node.text,exactSourceTextColors(source,"r")!,4,9),"#000000");
 assert.equal(proposePdfLinkAccent(source,source.evidence,[{...node,hidden:true}]),undefined);
 assert.equal(proposePdfLinkAccent(source,source.evidence,[{...node,richText:node.richText!.slice(0,1)}]),undefined);
 assert.equal(proposePdfLinkAccent({...source,warnings:[{page:1,code:"link_range_requires_review"}]},source.evidence,[node]),undefined);
 const changed=structuredClone(source);changed.visualEvidence!.rows.r[1].color="#ff0000";
 assert.equal(proposePdfLinkAccent(changed,source.evidence,[node]),undefined);
 changed.visualEvidence!.rows.r[1].color=undefined;
 assert.equal(proposePdfLinkAccent(changed,source.evidence,[node]),undefined);
 changed.visualEvidence!.rows.r[1].start=0;
 assert.equal(proposePdfLinkAccent(changed,source.evidence,[node]),undefined);
});

import {proposePdfRunColors,applyPdfRunColors} from "./pdf-run-color-review.ts";
test("mixed run colors preserve exact links and text with unchanged run boundaries",()=>{
 const p=[{sourceId:"r",page:1,blockId:"n"}];
 const proposals=proposePdfRunColors(source,source.evidence,p,[node]);
 assert.equal(proposals.length,1);
 assert.deepEqual(applyPdfRunColors([node],proposals)[0].richText,[{text:"A",href:"https://example.test/a",color:"#175b83"},{text:" "},{text:"B",href:"https://example.test/b",color:"#175b83"},{text:" Black",color:"#000000"}]);
 assert.deepEqual(proposePdfRunColors(source,source.evidence,p,[{...node,richText:node.richText!.slice(0,2)}]),[]);
 const inconsistent=structuredClone(source);inconsistent.visualEvidence!.rows.r[1].color=undefined;
 assert.deepEqual(proposePdfRunColors(inconsistent,source.evidence,p,[node]),[]);
});
