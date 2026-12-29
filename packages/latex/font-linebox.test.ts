import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { portableLineBox, portableEditorLineBox } from "./font-linebox.ts";
import { loadPortableFonts } from "./portable-fonts.ts";
import { latex, latexInstalledSource, latexZip } from "./index.ts";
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
  assert.match(source,/\\rule\[-4\.94bp\]\{0bp\}\{27\.44bp\}/u);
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

test("verified static editor metrics quantize glyph extents and leading, then unite compatible dated row extents",async()=>{
  const same={design:{...draft.design,typography:{date:{font:"Noto Sans",size:9.96,italic:true}}},children:[
    {id:"name",type:"header",text:"Name",typography:{size:24.5,weight:800,lineHeight:1.12}},
    {id:"role",type:"role",text:"Role",dates:"2020–2024",typography:{size:9.96,weight:700,lineHeight:1.36}},
    {id:"paragraph",type:"paragraph",text:"Body text",typography:{size:9.96,weight:400,lineHeight:1.2}},
  ]} satisfies Pick<ResumeDraft,"children"|"design">;
  const fonts=await loadPortableFonts(same,fetcher);
  const face=(name:string)=>fonts.files.find(([path])=>path==="fonts/"+name+".ttf")?.[1];
  for(const [name,size,leading,height] of [
    ["notosans-normal-800",24.5,27.44,22.5],
    ["notosans-normal-400",9.96,11.952,9],
    ["notosans-italic-400",9.96,13.944,10.5],
  ] as const){
    const box=portableEditorLineBox(face(name),size,leading);
    assert.ok(box,name);assert.equal(box.height,height,name);assert.ok(Math.abs(box.height+box.depth-leading)<1e-8);
  }
  assert.equal(portableEditorLineBox(undefined,10,12),undefined);
  const bytes=latexZip(same,fonts),source=new TextDecoder().decode((await readTexZip(bytes)).get("main.tex"));
  assert.match(source,/\\nointerlineskip\n\{[^\n]+\n[^\n]+\n\\rule\[-3\.444bp\]\{0bp\}\{13\.944bp\}\\ResumeAIRole\{Role\}/u);
  const stage=await prepareTexImport(new File([bytes],"review.zip"));
  assert(stage.evidence);assert.equal(stage.evidence.rows[1].date?.text,"2020–2024");
});

test("same-size exact independent italic detail shares ordinary baseline edges; mixed size/fallback stays native",async()=>{
 const shared={design:draft.design,children:[
  {id:"verified",type:"paragraph",text:"Certificate",typography:{font:"Noto Sans",size:9.96,weight:400,lineHeight:1.2},trailingDetail:{text:"2022",typography:{font:"Noto Sans",size:9.96,weight:400,italic:true}}},
  {id:"mixed",type:"paragraph",text:"Mixed size",typography:{font:"Noto Sans",size:9.96,weight:400,lineHeight:1.2},trailingDetail:{text:"2023",typography:{font:"Noto Sans",size:13,italic:true}}},
  {id:"unverified",type:"paragraph",text:"Fallback face",typography:{font:"Noto Sans",size:9.96,weight:400,lineHeight:1.2},trailingDetail:{text:"2024",typography:{font:"Space Grotesk",size:9.96,italic:true}}},
 ]} satisfies Pick<ResumeDraft,"children"|"design">;
 const fonts=await loadPortableFonts(shared,fetcher);
 const source=new TextDecoder().decode((await readTexZip(latexZip(shared,fonts))).get("main.tex"));
 assert.match(source,/\\nointerlineskip\n\{[^\n]+\n[^\n]+\n\\rule\[-2\.952bp\]\{0bp\}\{11\.952bp\}\\ResumeAIStyledTrailingDetail\{Certificate\}\{[^\n]*\\fontshape\{it\}/u);
 assert.equal((source.match(/\\nointerlineskip/g)||[]).length,1);
 assert.match(source,/\\ResumeAIStyledTrailingDetail\{Mixed size\}/u);
 assert.match(source,/\\ResumeAIStyledTrailingDetail\{Fallback face\}/u);
 const fallback=new TextDecoder().decode((await readTexZip(latexZip(shared))).get("main.tex"));
 assert.doesNotMatch(fallback,/\\nointerlineskip|\\rule\[-[0-9.]+bp\]\{0bp\}/u);
});

test("ordinary named simple single-column presets project only verified leading identity rows",async()=>{
  const shape={
    design:{font:"Inter",size:11,gap:14,margin:15,color:"#28394c",align:"left",paper:"A4",layout:"single"},
    children:[
      {id:"name",type:"header",text:"Taylor Example",typography:{weight:700,color:"#172c29"},children:[
        {id:"subtitle",type:"subtitle",text:"Software engineer",typography:{weight:700}},
        {id:"contact",type:"contact",text:"City · Portfolio",typography:{weight:400,color:"#455b57"},richText:[{text:"City · "},{text:"Portfolio",href:"https://example.test/portfolio"}]},
      ]},
      {id:"body",type:"section",text:"EXPERIENCE",children:[
        {id:"paragraph",type:"paragraph",text:"A complete ordinary body paragraph retains its native editable flow."},
        {id:"late-contact",type:"contact",text:"A later contact row must not restart the leading projection."},
      ]},
    ],
  } satisfies Pick<ResumeDraft,"children"|"design">;
  const read=async(bytes:Uint8Array)=>new TextDecoder().decode((await readTexZip(bytes)).get("main.tex"));
  const fonts=await loadPortableFonts(shape,fetcher);
  for(const layout of ["single","harvard"] as const){
    const typed={...shape,design:{...shape.design,layout}};
    const zip=latexZip(typed,fonts),source=await read(zip);
    assert.equal((source.match(/\\nointerlineskip/gu)||[]).length,3);
    assert.match(source,/\\rule\[-[^\]]+\]\{0bp\}\{[^}]+\}\\ResumeAIHeader\{Taylor Example\}/u);
    assert.match(source,/\\rule\[-[^\]]+\]\{0bp\}\{[^}]+\}Software engineer/u);
    assert.match(source,/\\rule\[-[^\]]+\]\{0bp\}\{[^}]+\}City · \\href\{https:\/\/example\.test\/portfolio\}\{Portfolio\}/u);
    assert.doesNotMatch(source,/\\rule\[-[^\]]+\]\{0bp\}\{[^}]+\}\\ResumeAISection\{EXPERIENCE\}/u);
    assert.doesNotMatch(source,/\\rule\[-[^\]]+\]\{0bp\}\{[^}]+\}A later contact row/u);
    assert.doesNotMatch(source,/\\hrule/u,"Named template keeps its ordinary contact-decoration contract");
    const staged=await prepareTexImport(new File([zip],"review.zip"));
    assert.ok(staged.evidence,JSON.stringify(staged.issues.filter(i=>i.kind==="missing-content")));
    assert.equal(staged.evidence.rows.find(r=>r.runs.some(x=>x.link?.href))?.runs.find(x=>x.link?.href)?.link?.href,"https://example.test/portfolio");
    assert.deepEqual(staged.evidence.rows.map(r=>r.runs.map(x=>x.text).join("")),[
      "Taylor Example","Software engineer","City · Portfolio","EXPERIENCE",
      "A complete ordinary body paragraph retains its native editable flow.","A later contact row must not restart the leading projection.",
    ]);
  }
  for(const layout of ["double","singlePhoto","classic"] as const){
    const typed={...shape,design:{...shape.design,layout}};
    assert.doesNotMatch(await read(latexZip(typed,fonts)),/\\nointerlineskip/u);
  }
  assert.doesNotMatch(await read(latexZip(shape)),/\\nointerlineskip/u,"No pinned fonts means ordinary native fallback");
});

test("standalone exact installed fonts use filename resolution, explicit hashes and portable layout without changing legacy source",async()=>{
 const source=await latexInstalledSource(draft,fetcher);
 const fonts=await loadPortableFonts(draft,fetcher);
 const bundled=new TextDecoder().decode((await readTexZip(latexZip(draft,fonts))).get("main.tex"));
 assert.match(source,/^% resume-ai\/design-v1 /u);
 assert.match(source,/% Required font: notosans-normal-400\.ttf SHA-256 [a-f0-9]{64}/u);
 assert.match(source,/\\setmainfont\[BoldFont=\{notosans-normal-700\.ttf\}/u);
 assert.doesNotMatch(source,/Path=fonts\//u);
 assert.match(source,/colorlinks=true,urlcolor=ResumeAILink/u);
 assert.match(source,/\\nointerlineskip/u);
 assert.equal(source.slice(source.indexOf("\\documentclass")),bundled.slice(bundled.indexOf("\\documentclass")).replaceAll("Path=fonts/,",""));
 assert.match(latex(draft),/\\usepackage\[hidelinks\]/u);
 assert.doesNotMatch(latex(draft),/% Required font:|\\nointerlineskip/u);
 const stage=await prepareTexImport(new File([source],"exact.tex"));
 assert.ok(stage.evidence,JSON.stringify(stage.issues));
 assert.deepEqual(stage.evidence.rows.map(r=>r.runs.map(run=>run.text).join("")),["Alex Sample","Portfolio","Skills","Go & 50% — José"]);
 assert.equal(stage.evidence.rows[1].runs[0].link?.href,"https://example.test/portfolio");
 await assert.rejects(latexInstalledSource({...draft,design:{...draft.design,font:"Arial"}},fetcher),/requires pinned local font files/);
 await assert.rejects(latexInstalledSource({...draft,design:{...draft.design,layout:"singlePhoto"},photo:"data:image/jpeg;base64,AA=="},fetcher),/portrait assets/);
});
