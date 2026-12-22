import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { importTemplate, latex, latexZip } from "./index.ts";
import { readTexZip, parseTexProject } from "./project-import.ts";
import { portableJpeg } from "./portable-portrait.ts";
import { selectResumeExport } from "../domain/export-selection.ts";
import type { ResumeDraft } from "../domain/types.ts";

const draft = {
  design: { font: "Inter", size: 10, gap: 7, margin: 10, color: "#982020", align: "left", paper: "A4" },
  children: [{
    id: "section", type: "section", text: "Experience", children: [{
      id: "bullet", type: "bullet", text: "José reviewed Link A & Link B: 50%.",
      richText: [
        { text: "José", bold: true }, { text: " reviewed ", italic: true },
        { text: "Link A", href: "https://example.com/a?q=1&x=2" }, { text: " & " },
        { text: "Link B", href: "https://example.org/b" }, { text: ": 50%." },
      ],
    }],
  }],
} as Pick<ResumeDraft, "children" | "design">;

test("editable LaTeX preserves runs, safely escapes text, and keeps the design header", () => {
  const output = latex(draft);
  assert.deepEqual(importTemplate(output), draft.design);
  for (const fragment of [
    "\\textbf{José}", "\\textit{ reviewed }",
    "\\href{https://example.com/a?q=1\\&x=2}{Link A}", "\\href{https://example.org/b}{Link B}",
    "\\&", "50\\%", "\\textbullet{}", "a4paper",
  ]) assert.ok(output.includes(fragment), fragment);
});

test("portable LaTeX ZIP is deterministic and only includes declared relative paths", () => {
  const zip = latexZip(draft);
  assert.deepEqual(zip, latexZip(draft));
  const view = new DataView(zip.buffer);
  const decoder = new TextDecoder();
  const files = new Map<string, string>();
  let offset = 0;
  while (view.getUint32(offset, true) === 0x04034b50) {
    const length = view.getUint32(offset + 18, true);
    const nameLength = view.getUint16(offset + 26, true);
    const start = offset + 30 + nameLength;
    files.set(decoder.decode(zip.subarray(offset + 30, start)),
      decoder.decode(zip.subarray(start, start + length)));
    offset = start + length;
  }
  assert.equal(view.getUint32(offset, true), 0x02014b50);
  assert.deepEqual([...files.keys()], ["main.tex", "fonts.json", "README.txt"]);
  const portable = files.get("main.tex")!;
  assert.ok(portable.includes("\\setmainfont{Latin Modern Roman}"));
  assert.deepEqual(importTemplate(portable), draft.design);
  assert.deepEqual(JSON.parse(files.get("fonts.json")!).bundledAssets, []);
  if (process.env.RESUME_NATIVE_LATEX === "1") {
    const directory = mkdtempSync(join(tmpdir(), "resume-ai-latex-"));
    try {
      writeFileSync(join(directory, "project.zip"), zip);
      execFileSync("unzip", ["-q", "project.zip"], { cwd: directory });
      const log = execFileSync("lualatex", ["--no-shell-escape", "-halt-on-error", "-interaction=nonstopmode", "main.tex"],
        { cwd: directory, encoding: "utf8", timeout: 40_000 });
      assert.doesNotMatch(log, /Missing character:/i);
      const text = execFileSync("pdftotext", ["main.pdf", "-"], { cwd: directory, encoding: "utf8" });
      assert.match(text, /José reviewed Link A & Link B: 50%\./);
      const links = execFileSync("pdfinfo", ["-url", "main.pdf"], { cwd: directory, encoding: "utf8" });
      assert.ok(links.includes("https://example.com/a?q=1&x=2"), links);
      assert.ok(links.includes("https://example.org/b"), links);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  }
});


// Authored fixture: 4×6px solid RGB swatch; no person or external asset.
const jpeg = "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAUDBAQEAwUEBAQFBQUGBwwIBwcHBw8LCwkMEQ8SEhEPERETFhwXExQaFRERGCEYGh0dHx8fExciJCIeJBweHx7/2wBDAQUFBQcGBw4ICA4eFBEUHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh7/wAARCAAGAAQDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAX/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAABgf/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCCACqQ/9k=";
const dataPrefix = "data:image/jpeg;base64,";
const withPhoto = { ...draft, design: { ...draft.design, layout: "singlePhoto" }, id: "fixture", folderId: "fixture", revision: 2, name: "Synthetic" } satisfies ResumeDraft;
const privateMarker = "Synthetic private APP metadata";
function photoWithMetadata() {
  const original = Buffer.from(jpeg, "base64");
  const marker = Buffer.from(privateMarker);
  const app = Buffer.concat([Buffer.from([0xff, 0xe1, 0, marker.length + 2]), marker]);
  return dataPrefix + Buffer.concat([original.subarray(0,2), app, original.subarray(2)]).toString("base64");
}

test("portable LaTeX includes only selected eligible JPEGs, strips metadata, and renders a relative asset", () => {
  const saved = {...withPhoto, photo: photoWithMetadata(), children: withPhoto.children.map((node) => ({...node, provenance:"Synthetic import provenance"}))};
  const options = {format:"latex", includeContact:false, includeLinks:false, includeImages:true} as const;
  const chosen = selectResumeExport(saved, options);
  const excluded = selectResumeExport(saved, {...options, includeImages:false});
  const bytes = latexZip(chosen.draft);
  assert.deepEqual(bytes, latexZip(chosen.draft));
  assert.deepEqual(bytes, latexZip({...chosen.draft, photo: dataPrefix + jpeg}));
  assert.equal(excluded.excluded.images,1);
  const styled = Buffer.from(bytes);
  assert.ok(styled.includes("\\includegraphics[width=22mm,height=26mm,keepaspectratio]{assets/portrait.jpg}"));
  assert.ok(styled.includes("\\usepackage{graphicx}"));
  assert.ok(!styled.includes(privateMarker));
  assert.ok(!styled.includes("Synthetic import provenance"));
  assert.ok(!styled.includes("JFIF"));
  assert.ok(!Buffer.from(latexZip(excluded.draft)).includes("assets/portrait.jpg"));
  assert.ok(!Buffer.from(latexZip({...saved, design:{...saved.design, layout:undefined}})).includes("assets/portrait.jpg"));
  assert.equal(latex(saved), latex(withPhoto), "Legacy source is unchanged and never references a portrait");
  assert.throws(() => portableJpeg("https://example.invalid/portrait.jpg"), /valid baseline JPEG/u);
  assert.throws(() => portableJpeg(dataPrefix + Buffer.concat([Buffer.from(jpeg,"base64"),Buffer.from("trailing")]).toString("base64")), /valid baseline JPEG/u);
  if (process.env.RESUME_NATIVE_LATEX === "1") {
    const cwd = mkdtempSync(join(tmpdir(), "resume-ai-latex-portrait-"));
    try {
      writeFileSync(join(cwd,"project.zip"), bytes);
      execFileSync("unzip", ["-tq","project.zip"], {cwd});
      execFileSync("unzip", ["-q","project.zip"], {cwd});
      execFileSync("lualatex", ["--no-shell-escape","-halt-on-error","-interaction=nonstopmode","main.tex"], {cwd, timeout:40_000});
      const out = execFileSync("pdfimages",["-list","main.pdf"], {cwd,encoding:"utf8"});
      assert.match(out, /^\s+1\s+0\s+image\s+4\s+6\s+rgb\b/mu);
      assert.match(execFileSync("pdftotext",["main.pdf","-"],{cwd,encoding:"utf8"}), /José reviewed Link A & Link B: 50%\./u);
    } finally {
      rmSync(cwd,{recursive:true,force:true});
    }
  }
});

test("a portable section/list uses editable native commands and follows source edits",async()=>{
  const tree={...draft,children:[{type:"section",id:"skills",text:"Skills",children:[
    {type:"list",id:"list",text:"",children:[{type:"bullet",id:"item",text:"Original item",richText:[{text:"Original item",bold:true,italic:true,href:"https://example.test/?a=1&b=2"}]}]}
  ]}]} satisfies Pick<ResumeDraft,"children"|"design">;
  const zip=latexZip(tree);
  const files=await readTexZip(zip);
  const original=new TextDecoder().decode(files.get("main.tex"));
  assert.match(original,/\\ResumeAISection\{Skills\}/u);
  const expected=(value:string)=>[{id:"tex-dialect-0",type:"section",text:"Skills",richText:[{text:"Skills"}],children:[
    {id:"tex-dialect-1-list",type:"list",text:"",children:[{id:"tex-dialect-1",type:"bullet",text:value,richText:[{text:value,bold:true,italic:true,href:"https://example.test/?a=1&b=2"}]}]}
  ]}];
  assert.deepEqual(parseTexProject(files).nodes,expected("Original item"));
  const edited=original.replace("Original item","Edited item");
  files.set("main.tex",new TextEncoder().encode(edited));
  assert.deepEqual(parseTexProject(files).nodes,expected("Edited item"));
  const unsupported=edited.replace("\\pagestyle{empty}","\\pagestyle{empty}\n\\newcommand{\\Unverified}{changed}");
  files.set("main.tex",new TextEncoder().encode(unsupported));
  assert.match(parseTexProject(files).issues[0].message,/no longer matches/u);
  if(process.env.RESUME_NATIVE_LATEX==="1"){
    const cwd=mkdtempSync(join(tmpdir(),"resume-ai-portable-dialect-"));
    try{
      for(const [name,source] of [["original",original],["edited",edited]]){
        writeFileSync(join(cwd,name+".tex"),source);
        const log=execFileSync("lualatex",["--no-shell-escape","-halt-on-error","-interaction=nonstopmode",name+".tex"],{cwd,timeout:40_000,encoding:"utf8"});
        assert.doesNotMatch(log,/Missing character:/iu);
        const text=execFileSync("pdftotext",[name+".pdf","-"],{cwd,encoding:"utf8"});
        assert.match(text,name==="original"?/Original item/u:/Edited item/u);
        assert.match(execFileSync("pdfinfo",["-url",name+".pdf"],{cwd,encoding:"utf8"}),/https:\/\/example\.test\/\?a=1&b=2/u);
      }
    }finally{rmSync(cwd,{recursive:true,force:true});}
  }
});


test("portable role dates stay editable and native macro expansion is visually identical",async()=>{
  const tree={...draft,children:[{type:"section",id:"work",text:"Experience",children:[
    {type:"role",id:"role",text:"Platform Engineer",dates:"2020–2024",children:[
      {type:"list",id:"list",text:"",children:[{type:"bullet",id:"item",text:"A native bullet"}]}
    ]}
  ]}]} satisfies Pick<ResumeDraft,"children"|"design">;
  const files=await readTexZip(latexZip(tree));
  const source=new TextDecoder().decode(files.get("main.tex"));
  assert.match(source,/\\ResumeAIRole\{Platform Engineer\}/u);
  assert.equal(parseTexProject(files).nodes[0].children?.[0].dates,"2020–2024");
  const edited=source.replace("2020–2024","2021–2025");
  files.set("main.tex",new TextEncoder().encode(edited));
  assert.equal(parseTexProject(files).nodes[0].children?.[0].dates,"2021–2025");
  files.set("main.tex",new TextEncoder().encode(edited.replace("\\pagestyle{empty}","\\pagestyle{plain}")));
  assert.match(parseTexProject(files).issues[0].message,/no longer matches/u);
  if(process.env.RESUME_NATIVE_LATEX==="1"){
    const cwd=mkdtempSync(join(tmpdir(),"resume-ai-latex-role-"));
    try{
      const literal=source.replace(/\\ResumeAIRole\{Platform Engineer\}\{(.*)\}\\par\}/u,"Platform Engineer\\hfill {$1}\\par}");
      assert.notEqual(literal,source);
      for(const [file,raw] of [["macro",source],["literal",literal],["edited",edited]]){
        writeFileSync(join(cwd,file+".tex"),raw);
        const log=execFileSync("lualatex",["--no-shell-escape","-halt-on-error","-interaction=nonstopmode",file+".tex"],{cwd,timeout:40_000,encoding:"utf8"});
        assert.doesNotMatch(log,/Missing character:/iu);
        const text=execFileSync("pdftotext",[file+".pdf","-"],{cwd,encoding:"utf8"});
        assert.match(text,/Platform Engineer/u);
        assert.match(text,file==="edited"?/2021–2025/u:/2020–2024/u);
      }
      const raster=(file:string)=>execFileSync("pdftoppm",["-r","72","-singlefile",file+".pdf"],{cwd,maxBuffer:4*1024*1024});
      assert.deepEqual(raster("macro"),raster("literal"),"Native role macro preserves exact title/date pixels");
    } finally{rmSync(cwd,{recursive:true,force:true});}
  }
});


test("compound portable source preserves header, sections, multiple roles, lists and marks",async()=>{
  const bullet=(id:string)=>({type:"bullet",id,text:"Proof",richText:[{text:"Proof",bold:true,href:"https://example.test/?a=1&b=2"}]});
  const role=(id:string)=>({type:"role",id,text:"Engineer "+id,dates:"2020–2024",children:[structuredClone(bullet(id+"-b"))]});
  const tree={...withPhoto,photo:dataPrefix+jpeg,children:[
    {type:"header",id:"header",text:"Fixture Name",richText:[{text:"Fixture Name",bold:true}]},
    {type:"section",id:"work",text:"Work",children:[role("A"),role("B")]},
    {type:"section",id:"skills",text:"Skills",children:[{type:"list",id:"list",text:"",children:[structuredClone(bullet("skills-b"))]}]}
  ]} as ResumeDraft;
  const files=await readTexZip(latexZip(tree));
  const original=new TextDecoder().decode(files.get("main.tex"));
  assert.match(original,/source-dialect-v1 compound/u);
  const imported=parseTexProject(files);
  assert.deepEqual(imported.nodes.map(n=>[n.type,n.text]),[["header","Fixture Name"],["section","Work"],["section","Skills"]]);
  assert.deepEqual(imported.nodes[1].children?.map(n=>[n.type,n.text,n.dates,n.children?.[0].type]),[
    ["role","Engineer A","2020–2024","list"],["role","Engineer B","2020–2024","list"]]);
  assert.equal(imported.nodes[2].children?.[0].children?.[0].richText?.[0].href,"https://example.test/?a=1&b=2");
  assert.equal(imported.issues[0].message,"Graphic found; photo not automatically applied");
  const edited=original.replace("Engineer B","Revised role");
  files.set("main.tex",new TextEncoder().encode(edited));
  assert.equal(parseTexProject(files).nodes[1].children?.[1].text,"Revised role");
  if(process.env.RESUME_NATIVE_LATEX==="1"){
    const cwd=mkdtempSync(join(tmpdir(),"resume-ai-latex-compound-"));
    try{
      writeFileSync(join(cwd,"bundle.zip"),latexZip(tree));
      execFileSync("unzip",["-q","bundle.zip"],{cwd});
      const log=execFileSync("lualatex",["--no-shell-escape","-halt-on-error","-interaction=nonstopmode","main.tex"],{cwd,timeout:40_000,encoding:"utf8"});
      assert.doesNotMatch(log,/Missing character:/iu);
      const rendered=execFileSync("pdftotext",["main.pdf","-"],{cwd,encoding:"utf8"});
      for(const expected of ["Fixture Name","Engineer A","Engineer B","Skills","2020–2024"]) assert(rendered.includes(expected),expected);
      assert.match(execFileSync("pdfimages",["-list","main.pdf"],{cwd,encoding:"utf8"}),/4\s+6\s+rgb/u);
    }finally{rmSync(cwd,{recursive:true,force:true});}
  }
});
