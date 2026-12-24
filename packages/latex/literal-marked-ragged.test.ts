import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {prepareTexImport} from "../../web/tex-import-evidence.ts";
import {unzipSync,zipSync,strFromU8,strToU8} from "fflate";
import {proveLiteralMarkedRagged} from "./literal-marked-ragged.ts";
const base=new URL("../../test/fixtures/fictional-transfer-corpus/fictional-finops-10y/",import.meta.url);
test("literal ragged marked source proof from exact standard TeX and nested ZIP leaves no alternate underline or glue model",async()=>{
 const raw=readFileSync(new URL("resume.tex",base),"utf8");
 const loose=await prepareTexImport(new File([raw],"source.tex"));
 const marked=(parsed:Awaited<ReturnType<typeof prepareTexImport>>)=>Object.entries(parsed.sourceTypography??{}).filter(([,p])=>p.literalRaggedMarked).map(([id])=>id);
 assert.deepEqual(marked(loose),["tex-60"]);
 // This complete nested archive returns from a literal input file with an
 // unterminated final paragraph. Native LuaTeX independently wraps that
 // source terminal to three lines, unlike the explicit loose paragraph.
 const bytes=readFileSync(new URL("resume.zip",base)),archive=unzipSync(bytes),implicit=await prepareTexImport(new File([bytes],"source.zip"));
 assert.deepEqual(marked(implicit),[]);
 assert.equal(implicit.sourceTypography?.["tex-60"]?.literalMarkedNaturalPrefix,true);
 assert.equal(loose.sourceTypography?.["tex-60"]?.literalMarkedNaturalPrefix,undefined);
 const actual=strFromU8(archive["parts/page-two.tex"]);
 assert(actual.endsWith("\n")&&!actual.endsWith("\n\n"));
 for(const end of ["\\par\n","\n\n"]){
  const copy=zipSync({...archive,"parts/page-two.tex":strToU8(actual.trimEnd()+end)});
  const explicit=await prepareTexImport(new File([Uint8Array.from(copy)],"source.zip"));assert.deepEqual(marked(explicit),["tex-60"]);assert.equal(explicit.sourceTypography?.["tex-60"]?.literalMarkedNaturalPrefix,undefined);
  assert.deepEqual(explicit.evidence?.rows,implicit.evidence?.rows);
 }
 for(const body of [actual.replace("Organized six fictional","Organized\\- six fictional"),actual.replace("\\underline{illustrative}","\\uline{illustrative}"),actual.replace("Organized six fictional","\\spaceskip=3pt Organized six fictional")]){
 const altered=await prepareTexImport(new File([Uint8Array.from(zipSync({...archive,"parts/page-two.tex":strToU8(body)}))],"source.zip"));assert(!Object.values(altered.sourceTypography??{}).some(p=>p.literalMarkedNaturalPrefix));}
 // Existing baseline/paragraph context remains the same: only the special
 // source-model authorization changes, not extracted content or typography.
 assert.equal(implicit.sourceTypography?.["tex-60"]?.baselinePitch?.basis,"literal-section-exit");
 for(const source of [
  raw.replace("\\underline{illustrative}","\\uline{illustrative}"),
  raw.replace("\\underline{illustrative}","\\underline{illustr}\\underline{ative}"),
  raw.replace("\\raggedright","\\centering"),
  raw.replace("Organized six fictional","\\spaceskip=3pt Organized six fictional"),
  raw.replace("Organized six fictional","Organized\\- six fictional"),
 ]){
  const parsed=await prepareTexImport(new File([source],"source.tex"));assert(!Object.values(parsed.sourceTypography??{}).some(p=>p.literalRaggedMarked));
 }
});
test("literal source marked membership exact, escaped or nested unknown groups disallowed",()=>{
 const raw="One linked \\href{https://example.test/a}{two words} and \\underline{marked} text.";
 const runs=[{text:"One linked "},{text:"two words",href:"https://example.test/a"},{text:" and "},{text:"marked",underline:true},{text:" text."}];
 assert(proveLiteralMarkedRagged(raw,runs));
 assert(!proveLiteralMarkedRagged(raw,runs.map(r=>({...r,href:undefined}))));
 assert(!proveLiteralMarkedRagged(raw.replace("marked","multi word"),runs));
 assert(!proveLiteralMarkedRagged(raw.replace("\\underline","\\uline"),runs));
});
