import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {historicalPortableFamilies} from "../fonts/historical.ts";
import {historicalZipFontProof} from "./historical-import-proof.ts";
import {loadPortableFonts} from "./portable-fonts.ts";
import {latexZip} from "./index.ts";
import {parseTexProject,readTexZip} from "./project-import.ts";
import type {ResumeDraft} from "../domain/types.ts";

const historical="Noto Sans (2.004)",spec=historicalPortableFamilies[historical];
const fetcher=async(path:string)=>new Response(readFileSync(new URL("../../public"+path,import.meta.url)));
const fontPath="fonts/"+spec.stem+"-normal-400.ttf",licensePath="fonts/"+spec.stem+"-OFL.txt";
test("exact locally packaged historical faces and license are advisory, never automatic source font selection",async()=>{
 const draft:Pick<ResumeDraft,"children"|"design">={design:{font:historical,size:10,gap:3,margin:15,paper:"A4",color:"#123456",align:"left"},children:[
  {id:"one",type:"paragraph",text:"Editable sample"},
 ]};
 const bundle=await loadPortableFonts(draft,fetcher),entries=await readTexZip(latexZip(draft,bundle));
 assert.equal(historicalZipFontProof(entries)(fontPath),historical);
 const parsed=parseTexProject(entries);
 assert(parsed.issues.some(i=>i.path===fontPath&&i.fontMatch===historical&&i.message.includes("exact licensed historical")));
 assert(parsed.nodes.every(n=>n.typography?.font!==historical),"Version suggestion is not an applied font");
 assert.equal(parsed.nodes[0].text,"Editable sample");
 const missingLicense=new Map(entries);missingLicense.delete(licensePath);
 assert.equal(historicalZipFontProof(missingLicense)(fontPath),undefined);
 const unlicensed=parseTexProject(missingLicense);
 assert(unlicensed.issues.some(i=>i.path===fontPath&&!i.fontMatch&&i.proposedFallback==="Instrument Sans"));
 assert.deepEqual(unlicensed.nodes,parsed.nodes);
 const changedFont=new Map(entries),tampered=entries.get(fontPath)!.slice();tampered[100]^=1;changedFont.set(fontPath,tampered);
 assert.equal(historicalZipFontProof(changedFont)(fontPath),undefined);
 const invalid=parseTexProject(changedFont);
 assert(invalid.issues.some(i=>i.path===fontPath&&!i.fontMatch&&i.proposedFallback==="Instrument Sans"));
 assert.deepEqual(invalid.nodes,parsed.nodes);
 const changedLicense=new Map(entries);changedLicense.set(licensePath,new TextEncoder().encode("Unverified license"));
 assert.equal(historicalZipFontProof(changedLicense)(fontPath),undefined);
 const fake=new Map(entries);fake.set(fontPath,new Uint8Array(2_000_001));
 assert.equal(historicalZipFontProof(fake)(fontPath),undefined);
});
