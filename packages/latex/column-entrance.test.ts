import test from "node:test";
import assert from "node:assert/strict";
import {parseTexProject,readTexZip} from "./project-import.ts";
import {readFileSync} from "node:fs";
const path=new URL("../../test/fixtures/fictional-transfer-corpus/fictional-finops-10y/",import.meta.url);
const raw=readFileSync(new URL("resume.tex",path),"utf8");
const parse=(s:string)=>parseTexProject(new Map([["main.tex",new TextEncoder().encode(s)]]),"main.tex");
test("physical minipage entrance is the same for a loose file and literal adjacent inputs",async()=>{
 const a=parse(raw),z=parseTexProject(await readTexZip(readFileSync(new URL("resume.zip",path))));
 const common={leadId:"tex-2",leftId:"tex-3",rightId:"tex-24",baselinePt:11.9552,paragraphGapPt:1.9925,outerSkipPt:4.9813,leftSkipPt:4.9813,rightSkipPt:4.9813,framePt:2.9888,innerSkipPt:4.9813};
 assert.deepEqual(a.sourceFlow?.columnEntrance,common);
 assert.deepEqual(z.sourceFlow?.columnEntrance,common);
 assert.deepEqual(parse(raw.replace("\\vspace{5pt}\n\n\n\\noindent","\\vspace{7bp}\n\n\n\\noindent")).sourceFlow?.columnEntrance,{...common,outerSkipPt:7});
});
test("unproved mode changes and nonliteral outer spacing fail closed without deleting text",()=>{
 const outer="Example City\\par\n\\vspace{5pt}";
 for(const src of [raw.replace(outer,"Example City\\par\n\\vspace*{5pt}"),
  raw.replace(outer,"Example City\\par\n\\vspace{5pt plus 1pt}"),
  raw.replace(outer,"Example City\\par\n\\vspace{5pt}\n\\vspace{2pt}"),
  raw.replace(outer,"Example City\\par\\vspace{5pt}"),
  raw.replace(outer,"Example City\\vspace{5pt}"),
  raw.replace(outer,"Example City\\par\n\\vspace{5pt}% not a complete literal line"),
  raw.replace("\\fixtureSection{Profile}","\\vspace{1pt}\n\\fixtureSection{Profile}"),
  raw.replace("\\fixtureSection{Expertise}","\\textbf{Expertise}\\par")]){
   assert.notEqual(src,raw);
   const candidate=parse(src);
   assert.equal(candidate.sourceFlow?.columnEntrance,undefined,src);
   assert.ok(candidate.nodes.length);
 }
});
