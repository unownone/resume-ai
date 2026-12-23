import test from "node:test";
import assert from "node:assert/strict";
import {parseTexProject,readTexZip} from "./project-import.ts";
import {readFileSync} from "node:fs";
const folder=new URL("../../test/fixtures/fictional-transfer-corpus/fictional-finops-10y/",import.meta.url);
const source=readFileSync(new URL("resume.tex",folder),"utf8");
const parse=(s:string)=>parseTexProject(new Map([["main.tex",new TextEncoder().encode(s)]]),"main.tex");
const expected={previousSourceId:"tex-24",distancePt:22.9142,basis:"literal-section-exit"};
test("literal horizontal predecessor retains only its independently proved section-exit first-baseline pitch",async()=>{
 const loose=parse(source),zip=parseTexProject(await readTexZip(readFileSync(new URL("resume.zip",folder))));
 for(const p of [loose,zip]){
  assert.deepEqual(p.sourceTypography?.["tex-25"]?.baselinePitch,expected);
  assert.equal(p.sourceTypography?.["tex-26"]?.inlineAfterSourceId,"tex-25");
  assert.equal(p.sourceTypography?.["tex-26"]?.baselinePitch,undefined);
 }
 const interrupted=parse(source.replace("\\fixtureSection{Profile}\n","\\fixtureSection{Profile}\n\\vspace{1pt}\n"));
 assert.equal(interrupted.sourceTypography?.["tex-25"]?.baselinePitch,undefined);
 assert.equal(interrupted.sourceTypography?.["tex-26"]?.inlineAfterSourceId,"tex-25");
 const ordinary=parse(source.replace("real employer.\n\\fixtureSection{Experience}","real employer.\\par\n\\fixtureSection{Experience}"));
 assert.deepEqual(ordinary.sourceTypography?.["tex-25"]?.baselinePitch,expected);
 assert.equal(ordinary.sourceTypography?.["tex-26"]?.inlineAfterSourceId,undefined);
});
