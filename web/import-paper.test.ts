import assert from "node:assert/strict";
import test from "node:test";
import {uniformPdfPaper} from "./import-paper.ts";
test("verified paper only",()=>{
 const letter={widthPt:612,heightPt:792,rotation:0};
 assert.equal(uniformPdfPaper([letter,letter]),"Letter");
 assert.equal(uniformPdfPaper([letter,{...letter,rotation:90}]),undefined);
 assert.equal(uniformPdfPaper([letter,{...letter,widthPt:595,heightPt:842}]),undefined);
});
