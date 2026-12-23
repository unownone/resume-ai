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
 assert.deepEqual(await loadPortableFonts({design:{font:"Unknown font"},children:[]},async()=>{throw Error("unexpected fetch")}),{families:[],files:[]});
});


test("portable font choices inherit visible typography, exclude unused assets and explain synthetic italic",async()=>{
 const draft={design:{font:"Inter",typography:{date:{font:"Noto Sans"}}},children:[
  {id:"g",type:"section",text:"",typography:{font:"Space Grotesk"},children:[
    {id:"v",type:"bullet",text:"Visible"}, {id:"h",type:"bullet",text:"Hidden",hidden:true,typography:{font:"Noto Sans"}}]},
  {id:"empty",type:"paragraph",text:" ",style:{font:"Noto Sans"}}]};
 assert.deepEqual(portableReferencedFamilies(draft),["Inter","Space Grotesk"]);
 const fonts=await loadPortableFonts(draft,fetcher);
 assert.equal(fonts.files.length,9);
 assert.match(portableFontCommand("fontspec","Space Grotesk",fonts),/AutoFakeSlant=0.2/u);
 assert.throws(()=>portableFontCommand("fontspec","Space Grotesk",{families:[{...fonts.families.find(f=>f.family==="Space Grotesk"),regular:"notosans-normal-400.ttf"}],files:[]}),/Invalid portable font path/);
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

test("official pinned Inter and Raleway static faces are licensed and portable with exact asset integrity",async()=>{
 const {createHash}=await import("node:crypto");
 const {default:manifest}=await import("../fonts/portable-bundled.json",{with:{type:"json"}});
 const {pinnedGoogleFaces}=await import("../fonts/pinned.ts");
 const {isPortableFontAsset}=await import("./portable-fonts.ts");
 const hash=bytes=>createHash("sha256").update(bytes).digest("hex");
 for(const [family,spec] of Object.entries(manifest)){
   assert.equal(spec.faces.length,18);
   assert.equal(new Set(spec.faces.map(f=>f.weight+":"+f.style)).size,18);
   assert.match(spec.integrity,/^sha512-/);
   const license=readFileSync(new URL("../../public"+spec.license.asset,import.meta.url));
   assert.equal(hash(license),spec.license.sha256);
   assert.match(license.toString(),/SIL OPEN FONT LICENSE/);
   assert.ok(isPortableFontAsset(spec.license.asset));
   for(const face of spec.faces){
     const raw=readFileSync(new URL("../../public"+face.asset,import.meta.url));
     assert.equal(hash(raw),face.sha256);
     assert.ok(isPortableFontAsset(face.asset));
     assert.ok(pinnedGoogleFaces(family).some(f=>f.src===face.asset&&f.style===face.style&&f.weight===face.weight));
     if(family==="Inter")assert.deepEqual(raw,readFileSync(new URL("../../node_modules/@fontsource/inter/"+face.source,import.meta.url)));
   }
 }
 const draft={design:{font:"Inter"},children:[{id:"h",type:"header",text:"Heading",typography:{font:"Raleway",weight:800}}]};
 assert.deepEqual(requestedPortableFamilies(draft),["Inter","Raleway"]);
 const bundle=await loadPortableFonts(draft,fetcher);
 assert.match(portableFontCommand("fontspec","Raleway",bundle,800),/raleway-normal-800\.ttf/);
 assert.ok(bundle.files.some(([name])=>name==="fonts/raleway-italic-400.ttf"));
 assert.ok(bundle.files.some(([name])=>name==="fonts/inter-OFL.txt"));
 const {latexZip}=await import("./index.ts");
 const {readTexZip}=await import("./project-import.ts");
 const generated=latexZip({...draft,design:{paper:"Letter",gap:14,margin:16,color:"#006b58",align:"left",size:11,...draft.design}},bundle);
 // The final ZIP must carry both declared licenses, not only load their bytes.
 assert.ok(generated.length>0);
 const entries=await readTexZip(generated);
 assert.ok(entries.has("fonts/inter-OFL.txt"));assert.ok(entries.has("fonts/raleway-OFL.txt"));
 assert.equal(isPortableFontAsset("/fonts/portable/unknown.woff"),false);
 await assert.rejects(loadPortableFonts(draft,async path=>path.endsWith("raleway-OFL.txt")?new Response("not the original license"):fetcher(path)),/Pinned license integrity mismatch/);
});
