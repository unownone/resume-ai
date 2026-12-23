import test from "node:test";
import assert from "node:assert/strict";
import {stageImport,type ImportEvidence} from "../server/import-evidence.ts";
import type {PdfEvidence} from "./pdf-import-evidence.ts";
import {proposePdfPlainUnderlines,applyPdfPlainUnderlines} from "./pdf-plain-underline-review.ts";
test("exact non-link lexical span underlined without changing other text, links or canonical order",()=>{
 const review={format:"pdf",rows:[{sourceId:"p",page:1,kind:"paragraph",runs:[{text:"Other "},{text:"link",link:{href:"https://example.test/one",evidence:"exact-annotation-span"}},{text:" illustrative example"}]}]} satisfies ImportEvidence;
 const text=review.rows[0].runs.map(r=>r.text).join(""),start=text.indexOf("illustrative"),end=start+12;
 const source:PdfEvidence={evidence:review,pages:[],warnings:[],visualEvidence:{pages:[],rows:{},plainUnderlines:{p:[{start,end,text:"illustrative",stroke:[0,0,20,0],color:"#000000"}]}}};
 const stage=stageImport(review),proof=proposePdfPlainUnderlines(source,review,stage.provenance,stage.children);
 assert.equal(proof.length,1);
 const [out]=applyPdfPlainUnderlines(stage.children,proof);
 assert.equal(out.text,text);assert.equal(out.richText?.filter(r=>r.underline).map(r=>r.text).join(""),"illustrative");
 assert.deepEqual(out.richText?.filter(r=>r.href).map(r=>r.href),["https://example.test/one"]);
 const edited=structuredClone(stage.children);edited[0].text="Different";
 assert.deepEqual(proposePdfPlainUnderlines(source,review,stage.provenance,edited),[]);
 const link=structuredClone(source);link.visualEvidence!.plainUnderlines!.p=[{start:6,end:10,text:"link",stroke:[0,0,20,0],color:"#000000"}];
 assert.deepEqual(proposePdfPlainUnderlines(link,review,stage.provenance,stage.children),[]);
});
