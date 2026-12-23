// Exercise the production local parser and stage API. No browser/export or native
// execution occurs here. This is text-completeness evidence, not a parity pass.
import assert from "node:assert/strict";
import { readFileSync,writeFileSync } from "node:fs";
import { resolve,relative,isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { prepareTexImport } from "../web/tex-import-evidence.ts";
import { stageImport,importEvidence } from "../server/import-evidence.ts";
const repo=fileURLToPath(new URL("../",import.meta.url));
const out=resolve(process.argv[2]??"");
const rel=relative(repo,out);
if(!rel||!(rel.startsWith("..")||isAbsolute(rel)))throw Error("Use an output directory outside the repo");
for(const id of ["fictional-platform-5y","fictional-finops-10y"]){
  for(const name of ["resume.tex","resume.zip"]){
    const path=resolve(out,id,name), bytes=readFileSync(path);
    const result=await prepareTexImport({name,size:bytes.length,arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)});
    const evidence=z.strictObject(importEvidence).parse(result.evidence);
    const stage=stageImport(evidence);
    assert.ok(result.declaredPaper=== (id.endsWith("5y")?"Letter":"A4"));
    writeFileSync(path+".evidence.json",JSON.stringify({evidence,stage,issues:result.issues,declaredPaper:result.declaredPaper},null,2));
    console.log(id,name,evidence.rows.length,"rows;",result.issues.length,"findings;");
  }
}
