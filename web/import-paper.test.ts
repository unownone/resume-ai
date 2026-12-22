import assert from "node:assert/strict";
import test from "node:test";
import {literalTexPaper,uniformPdfPaper} from "./import-paper.ts";
test("verified paper only",()=>{
 const letter={widthPt:612,heightPt:792,rotation:0};
 assert.equal(uniformPdfPaper([letter,letter]),"Letter");
 assert.equal(uniformPdfPaper([letter,{...letter,rotation:90}]),undefined);
 assert.equal(uniformPdfPaper([letter,{...letter,widthPt:595,heightPt:842}]),undefined);
 const d=(p:string)=>p+"\\begin{document}Hello\\end{document}";
 assert.equal(literalTexPaper(d("\\documentclass[letterpaper]{article}\\usepackage[letterpaper,margin=.62in]{geometry}")),"Letter");
 assert.equal(literalTexPaper(d("\\documentclass[letterpaper]{article}\\usepackage[a4paper]{geometry}")),undefined);
 assert.equal(literalTexPaper(d("\\documentclass[letterpaper]{article}\\input{other}")),undefined);
 assert.equal(literalTexPaper(d("\\documentclass{article}")),undefined);
});
