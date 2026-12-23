import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
import {loadPortableFonts,portableFontCommand,requestedPortableFamilies,portableReferencedFamilies,portableRowWeight} from "./portable-fonts.ts";
const sample={design:{font:"Noto Sans"},children:[{id:"a",type:"paragraph",text:"A"},{id:"b",type:"paragraph",text:"B",hidden:true,typography:{font:"Space Grotesk"}}]};
const fetcher=async path=>new Response(readFileSync(new URL("../../public"+path.replace(/^\/fonts/,"/fonts"),import.meta.url)));
test("only requested pinned and licensed fonts are bundled, with real TrueType tables",async()=>{
 assert.deepEqual(requestedPortableFamilies(sample),["Noto Sans"]);
 const bundle=await loadPortableFonts(sample,fetcher);
 assert.equal(bundle.files.length,7);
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


test("portable font choices inherit visible typography, exclude unused assets and explain synthetic italic",async()=>{
 const draft={design:{font:"Inter",typography:{date:{font:"Noto Sans"}}},children:[
  {id:"g",type:"section",text:"",typography:{font:"Space Grotesk"},children:[
    {id:"v",type:"bullet",text:"Visible"}, {id:"h",type:"bullet",text:"Hidden",hidden:true,typography:{font:"Noto Sans"}}]},
  {id:"empty",type:"paragraph",text:" ",style:{font:"Noto Sans"}}]};
 assert.deepEqual(portableReferencedFamilies(draft),["Inter","Space Grotesk"]);
 const fonts=await loadPortableFonts(draft,fetcher);
 assert.equal(fonts.files.length,4);
 assert.match(portableFontCommand("fontspec","Space Grotesk",fonts),/AutoFakeSlant=0.2/u);
 assert.throws(()=>portableFontCommand("fontspec","Space Grotesk",{families:[{...fonts.families[0],regular:"notosans-normal-400.ttf"}],files:[]}),/Invalid portable font path/);
 assert.deepEqual(portableReferencedFamilies({...draft,children:[...draft.children,{id:"r",type:"role",text:"Engineer",dates:"2023–2026"}]}),["Inter","Noto Sans","Space Grotesk"]);
 await assert.rejects(loadPortableFonts(draft,async path=>path.endsWith("OFL.txt")?new Response("SIL OPEN FONT LICENSE"):fetcher(path)),/Pinned license integrity mismatch/u);
});

test("loads only referenced additional static row weights for Noto Sans",async()=>{
 const draft={design:{font:"Noto Sans"},children:[{id:"h",type:"header",text:"Header",typography:{weight:800}},{id:"b",type:"paragraph",text:"Body",typography:{weight:500}},{id:"hidden",type:"paragraph",text:"Hidden",hidden:true,typography:{weight:900}}]};
 const fonts=await loadPortableFonts(draft,fetcher);
 assert.deepEqual(fonts.families[0].weights.map(w=>w.weight),[500,800]);
 assert.match(portableFontCommand("fontspec","Noto Sans",fonts,portableRowWeight("header",800)),/notosans-normal-800\.ttf/);
 assert.match(portableFontCommand("fontspec","Noto Sans",fonts,portableRowWeight("paragraph",500)),/notosans-normal-500\.ttf/);
 assert.equal(fonts.files.some(([path])=>path.includes("-900.")),false);
});
