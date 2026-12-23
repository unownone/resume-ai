import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { portableLineBox } from "./font-linebox.ts";
import { loadPortableFonts } from "./portable-fonts.ts";
import { latexZip } from "./index.ts";
import { readTexZip } from "./project-import.ts";
import { prepareTexImport } from "../../web/tex-import-evidence.ts";
import type { ResumeDraft } from "../domain/types.ts";

const draft={
  design:{font:"Noto Sans",size:10,gap:7,margin:11,color:"#9c243a",align:"left",paper:"A4"} as const,
  children:[
    {id:"name",type:"header",text:"Alex Sample"},
    {id:"contact",type:"contact",text:"Portfolio",richText:[{text:"Portfolio",href:"https://example.test/portfolio"}]},
    {id:"section",type:"section",text:"Skills",typography:{font:"Space Grotesk"},children:[
      {id:"bullet",type:"bullet",text:"Go & 50% — José",richText:[{text:"Go & 50%",bold:true},{text:" — José"}]},
    ]},
  ],
} satisfies Pick<ResumeDraft,"children"|"design">;
const fetcher=async(path:string)=>new Response(readFileSync(new URL("../../public"+path,import.meta.url)));

test("linebox derives exact known static metrics; invalid or unavailable input never guesses",async()=>{
  const fonts=await loadPortableFonts(draft,fetcher);
  const noto=fonts.files.find(([path])=>path==="fonts/notosans-normal-800.ttf")?.[1];
  const space=fonts.files.find(([path])=>path==="fonts/spacegrotesk-normal-700.ttf")?.[1];
  assert.ok(noto&&space);
  const box=portableLineBox(noto,24.5,24.5*1.12);
  assert.ok(box&&Math.abs(box.height-23.226)<.00001&&Math.abs(box.depth-4.214)<.00001);
  const spaceBox=portableLineBox(space,12.9,12.9*1.18);
  assert.ok(spaceBox&&Math.abs(spaceBox.height+spaceBox.depth-12.9*1.18)<.00001);
  assert.equal(portableLineBox(undefined,10,13.6),undefined);
  assert.equal(portableLineBox(noto.subarray(0,30),10,13.6),undefined);
  const invalidOffset=noto.slice();
  new DataView(invalidOffset.buffer).setUint32(20,invalidOffset.byteLength+1);
  assert.equal(portableLineBox(invalidOffset,10,13.6),undefined);
  assert.equal(portableLineBox(noto,10,.1),undefined);
});

test("only packaged pinned rows add line edges, which reimport without introducing numeric content",async()=>{
  const fonts=await loadPortableFonts(draft,fetcher);
  const bytes=latexZip(draft,fonts);
  const fallback=latexZip(draft);
  const read=async(bytes:Uint8Array)=>new TextDecoder().decode((await readTexZip(bytes)).get("main.tex"));
  const source=await read(bytes),fallbackSource=await read(fallback);
  assert.match(source,/\\nointerlineskip/u);
  assert.match(source,/\\rule\[-4\.214bp\]\{0bp\}\{27\.44bp\}/u);
  assert.match(source,/\\hrule height 0\.75bp/u);
  assert.doesNotMatch(fallbackSource,/\\nointerlineskip|\\rule\[-[0-9.]+bp\]\{0bp\}/u);
  const stage=await prepareTexImport({name:"portable.zip",size:bytes.length,arrayBuffer:async()=>bytes.buffer});
  assert.ok(stage.evidence,JSON.stringify(stage.issues.filter(x=>x.kind==="missing-content")));
  assert.deepEqual(stage.evidence.rows.map(r=>r.runs.map(run=>run.text).join("")),["Alex Sample","Portfolio","Skills","Go & 50% — José"]);
  assert.equal(stage.evidence.rows[1].runs[0].link?.href,"https://example.test/portfolio");
  assert.ok(stage.evidence.rows[3].runs.some(run=>run.bold&&run.text==="Go & 50%"));
});

test("layout, independent date family and unavailable synthetic italics use ordinary TeX flow",async()=>{
  const mixed={
    design:{...draft.design,typography:{date:{font:"Space Grotesk"}}},
    children:[
      {id:"role",type:"role",text:"Engineer",dates:"2020–2024"},
      {id:"italic",type:"paragraph",text:"Synthetic slant",typography:{font:"Space Grotesk",italic:true}},
    ],
  } satisfies Pick<ResumeDraft,"children"|"design">;
  const fonts=await loadPortableFonts(mixed,fetcher);
  const text=async(bytes:Uint8Array)=>new TextDecoder().decode((await readTexZip(bytes)).get("main.tex"));
  const source=await text(latexZip(mixed,fonts));
  assert.doesNotMatch(source,/\\nointerlineskip/u);
  const template={...draft,design:{...draft.design,layout:"singlePhoto"}};
  assert.doesNotMatch(await text(latexZip(template,await loadPortableFonts(template,fetcher))),/\\nointerlineskip/u);
});
