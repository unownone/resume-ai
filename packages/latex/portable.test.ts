import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { importTemplate, latex, latexZip } from "./index.ts";
import { portableJpeg } from "./portable-portrait.ts";
import { loadPortableFonts } from "./portable-fonts.ts";
import { readTexZip } from "./project-import.ts";
import { readFileSync } from "node:fs";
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


test("portable ZIP includes only referenced pinned family assets and reports fallback",async()=>{
  const styled = { ...draft, design: {...draft.design, typography:{date:{font:"Noto Sans"}}},
    children:[{id:"section",type:"section" as const,text:"Experience",typography:{font:"Space Grotesk"},
      children:[{id:"bullet",type:"bullet" as const,text:"José and 50%.",richText:[
        {text:"José",italic:true,bold:true},{text:" and 50%."}]}]}]};
  const fetcher=async (path:RequestInfo|URL)=>new Response(readFileSync(new URL("../../public"+String(path),import.meta.url)));
  const fonts=await loadPortableFonts(styled,fetcher);
  const ZIP=latexZip(styled,{...fonts,files:[...fonts.files,["fonts/private-unused.ttf",new Uint8Array([1,2,3])]]});
  assert.deepEqual(ZIP,latexZip(styled,fonts));
  const archive=await readTexZip(ZIP);
  assert.deepEqual([...archive.keys()],[
    "main.tex","fonts/spacegrotesk-normal-400.ttf","fonts/spacegrotesk-normal-700.ttf","fonts/spacegrotesk-OFL.txt","fonts.json","README.txt"]);
  const decoder=new TextDecoder();
  const main=decoder.decode(archive.get("main.tex"));
  assert.match(main,/AutoFakeSlant=0.2/u);
  assert.equal((main.match(/\\fontspec\[/gu)||[]).length,2,"section and inherited bullet both use bundled face");
  assert.match(main,/\\textit\{\\textbf\{José\}\}/u);
  const manifest=JSON.parse(decoder.decode(archive.get("fonts.json")));
  assert.deepEqual(manifest.requested,["Inter","Space Grotesk"]);
  assert.deepEqual(manifest.mappings,[
    {family:"Inter",resolved:"Latin Modern Roman"},
    {family:"Space Grotesk",resolved:"Space Grotesk",italic:"Synthetic slant (the pinned family has no italic face)"},
  ]);
  assert.throws(()=>latexZip(styled,{...fonts,files:fonts.files.filter(([name])=>!name.endsWith("-OFL.txt"))}),/Incomplete or duplicate portable font assets/u);
  if(process.env.RESUME_NATIVE_LATEX==="1"){
    const cwd=mkdtempSync(join(tmpdir(),"resume-ai-licensed-font-"));
    try{
      writeFileSync(join(cwd,"project.zip"),ZIP);
      execFileSync("unzip",["-tq","project.zip"],{cwd});
      execFileSync("unzip",["-q","project.zip"],{cwd});
      const log=execFileSync("lualatex",["--no-shell-escape","-halt-on-error","-interaction=nonstopmode","main.tex"],{cwd,encoding:"utf8",timeout:40_000});
      assert.doesNotMatch(log,/Missing character:|Font shape .* undefined/iu);
      const text=execFileSync("pdftotext",["main.pdf","-"],{cwd,encoding:"utf8"});
      assert.match(text,/José and 50%\./u);
      const pdfFonts=execFileSync("pdffonts",["main.pdf"],{cwd,encoding:"utf8"});
      assert.match(pdfFonts,/SpaceGrotesk/iu);
    } finally { rmSync(cwd,{recursive:true,force:true}); }
  }
});

test("semantic portable source keeps independent dates and a deliberate Letter page boundary",async()=>{
  const typed={design:{...draft.design,paper:"Letter",marginTop:12,marginRight:16,marginBottom:12,marginLeft:16},
    children:[{id:"head",type:"header",text:"Riley Sample"},
      {id:"experience",type:"section",kind:"experience",text:"Experience",children:[
        {id:"employer",type:"experience",text:"Sample Studio",children:[
          {id:"role",type:"role",text:"Engineer",dates:"2021–2026",children:[
            {id:"list",type:"list",text:"",children:[{id:"bullet",type:"bullet",text:"Built source adapters."}]}]},
        ]}]},
      {id:"education",type:"section",text:"Training",pageBreakBefore:true,children:[
        {id:"paragraph",type:"paragraph",text:"Course completed"}]}]} satisfies Pick<ResumeDraft,"children"|"design">;
  const ZIP=latexZip(typed);
  const archive=await readTexZip(ZIP);
  const source=new TextDecoder().decode(archive.get("main.tex"));
  assert.match(source,/\\ResumeAIHeader\{Riley Sample\}/u);
  assert.match(source,/\\ResumeAIExperienceSection\{Experience\}/u);
  assert.match(source,/\\ResumeAIEmployer\{Sample Studio\}\{\}/u);
  assert.match(source,/\\ResumeAIRole\{Engineer\}\{[^\n]+2021–2026\}/u);
  assert.match(source,/\\setlength\{\\hangindent\}\{1.15em\}/u);
  assert.match(source,/\\ResumeAIBullet\{\\hspace\{[^{}]+\}Built source adapters.\}/u);
  assert.match(source,/\\newpage\n[^]*?\\ResumeAISection\{Training\}/u);
  assert.match(source,/letterpaper,top=12mm,right=16mm,bottom=12mm,left=16mm/u);
  assert.deepEqual(importTemplate(source),typed.design);
  assert.doesNotMatch(latex(typed),/\\ResumeAI/u,"legacy source contract remains unchanged");
  if(process.env.RESUME_NATIVE_LATEX==="1"){
    const cwd=mkdtempSync(join(tmpdir(),"resume-ai-typed-boundary-"));
    try{
      writeFileSync(join(cwd,"project.zip"),ZIP);
      execFileSync("unzip",["-q","project.zip"],{cwd});
      const log=execFileSync("lualatex",["--no-shell-escape","-halt-on-error","-interaction=nonstopmode","main.tex"],{cwd,encoding:"utf8",timeout:40_000});
      assert.doesNotMatch(log,/Missing character:/iu);
      const info=execFileSync("pdfinfo",["main.pdf"],{cwd,encoding:"utf8"});
      assert.match(info,/Pages:\s+2/u);
      assert.match(info,/Page size:\s+612 x 792 pts/u);
      const xml=execFileSync("pdftotext",["-bbox","main.pdf","-"],{cwd,encoding:"utf8"});
      const word=(text:string)=>new RegExp('<word xMin="([0-9.]+)" yMin="([0-9.]+)" xMax="([0-9.]+)" yMax="([0-9.]+)">'+text+'</word>','u').exec(xml);
      const role=word("Engineer"),date=word("2021–2026"); assert.ok(role&&date);
      assert.ok(Number(date[1])-Number(role[3])>100,"date must be in right-hand column");
      assert.ok(Math.abs(Number(date[2])-Number(role[2]))<8,"date and title must be on same row");
      const pages=xml.split("<page ");
      assert.equal(pages.length,3);
      assert.doesNotMatch(pages[1],/>Training</u);
      assert.match(pages[2],/>Training</u);
      assert.match(pages[2],/>completed</u);
    } finally { rmSync(cwd,{recursive:true,force:true}); }
  }
});

test("default portable bullets use a shared physical hanging anchor without forcing custom list widths",async()=>{
  const long="Beginning of a long synthetic bullet demonstrates line wrapping across a standard wide page. The words carry a clear continuation marker and should align without adding extra private text or changing content.";
  const typed={design:draft.design,children:[{id:"section",type:"section",text:"Selected evidence",children:[
    {id:"default-list",type:"list",text:"",children:[{id:"long",type:"bullet",text:long}]},
    {id:"custom-list",type:"list",text:"",listStyle:{indent:2.4},children:[{id:"custom",type:"bullet",text:"Custom authored indent."}]},
  ]}]} satisfies Pick<ResumeDraft,"children"|"design">;
  const ZIP=latexZip(typed);
  const archive=await readTexZip(ZIP), source=new TextDecoder().decode(archive.get("main.tex"));
  assert.equal((source.match(/\\setlength\{\\hangindent\}\{1.15em\}/gu)||[]).length,1);
  assert.match(source,/\\ResumeAIBullet\{Custom authored indent.\}/u);
  if(process.env.RESUME_NATIVE_LATEX==="1"){
    const cwd=mkdtempSync(join(tmpdir(),"resume-ai-hanging-bullet-"));
    try{
      writeFileSync(join(cwd,"project.zip"),ZIP);
      execFileSync("unzip",["-q","project.zip"],{cwd});
      const log=execFileSync("lualatex",["--no-shell-escape","-halt-on-error","-interaction=nonstopmode","main.tex"],{cwd,encoding:"utf8",timeout:40_000});
      assert.doesNotMatch(log,/Missing character:/iu);
      const bbox=execFileSync("pdftotext",["-bbox-layout","main.pdf","-"],{cwd,encoding:"utf8"});
      const words=[...bbox.matchAll(/<line xMin="[^"]+"[^>]*>\s*([\s\S]+?)<\/line>/gu)].map(m=>[...m[1].matchAll(/<word xMin="([0-9.]+)"[^>]*>([^<]+)<\/word>/gu)]);
      const first=words.find(w=>w.some(x=>x[2]==="Beginning"));
      const index=words.indexOf(first!);assert.ok(first&&index>=0);
      const start=first.find(w=>w[2]==="Beginning");
      const continuation=words[index+1]?.[0];
      assert.ok(start&&continuation&&Math.abs(Number(start[1])-Number(continuation[1]))<.1,"first word and continuation must share anchor");
      const text=execFileSync("pdftotext",["main.pdf","-"],{cwd,encoding:"utf8"});
      assert.ok(text.replace(/\s+/g," ").includes(long));
    } finally {rmSync(cwd,{recursive:true,force:true});}
  }
});
