import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
import {loadPortableFonts,portableFontCommand,requestedPortableFamilies} from "./portable-fonts.ts";
const sample={design:{font:"Noto Sans"},children:[{id:"a",type:"paragraph",text:"A"},{id:"b",type:"paragraph",text:"B",hidden:true,typography:{font:"Space Grotesk"}}]};
const fetcher=async path=>new Response(readFileSync(new URL("../../public"+path.replace(/^\/fonts/,"/fonts"),import.meta.url)));
test("only requested pinned and licensed fonts are bundled, with real TrueType tables",async()=>{
 assert.deepEqual(requestedPortableFamilies(sample),["Noto Sans"]);
 const bundle=await loadPortableFonts(sample,fetcher);
 assert.equal(bundle.files.length,5);
 assert.ok(bundle.files.some(([p])=>p.endsWith("-OFL.txt")));
 const bytes=bundle.files.find(([p])=>p==="fonts/notosans-normal-400.ttf")[1];
 assert.equal(new DataView(bytes.buffer).getUint32(0),0x10000);
 assert.match(portableFontCommand("fontspec","Noto Sans",bundle),/Path=fonts\/.*BoldFont=\{notosans-normal-700\.ttf\}/);
 assert.equal(portableFontCommand("setmainfont","Unverified",bundle),"\\setmainfont{Latin Modern Roman}");
});
test("rejects corrupted source font and never packages unrequested or unknown faces",async()=>{
 await assert.rejects(loadPortableFonts(sample,async()=>new Response(new Uint8Array([1,2,3]))),/integrity/);
 assert.deepEqual(await loadPortableFonts({design:{font:"Inter"},children:[]},async()=>{throw Error("unexpected fetch")}),{families:[],files:[]});
});
