import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync,mkdtempSync,writeFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {execFileSync} from "node:child_process";
import {latexZip} from "./index.ts";
import {loadPortableFonts} from "./portable-fonts.ts";
import {portableEditorLineBox} from "./font-linebox.ts";
import {parseTexProject,readTexZip} from "./project-import.ts";
import {portableLeadBaselineGapCommand,validPortableLeadBaselineGap} from "./lead-baseline-gap.ts";
import {firstDisplayGeometrySha256,firstDisplayNodeSha256,applicableFirstDisplayBox,applicableThirdLeadBaseline,type EditableFlowSegment} from "../domain/flow-layout.ts";
import type {ResumeDraft,ResumeNode} from "../domain/types.ts";

type Draft=Pick<ResumeDraft,"children"|"design">;
const fetcher=async(path:string)=>new Response(readFileSync(new URL("../../public"+path,import.meta.url)));
function fixture(long=false):Draft{
 const nextText=long?"contact details and route "+("independent editable contact information ".repeat(12)).trim():"contact details and route";
 const nodes:ResumeNode[]=[
  {id:"title",type:"header",text:"FICTIONAL TITLE",typography:{font:"Raleway",size:25,lineHeight:1,weight:700,letterSpacing:0}},
  {id:"subtitle",type:"paragraph",text:"Independent role",typography:{font:"Noto Sans",size:14,lineHeight:1,weight:400,spaceBefore:0}},
  {id:"contact",type:"paragraph",text:nextText,typography:{font:"Noto Sans",size:10,lineHeight:1.2,weight:400,spaceBefore:1.5},
   richText:[{text:"contact details",href:"https://example.test/contact"},{text:nextText.slice("contact details".length)}]},
  {id:"left",type:"paragraph",text:"LEFT DETAILS"},{id:"right",type:"paragraph",text:"RIGHT EXPERIENCE"},
 ];
 return {children:nodes,design:{font:"Noto Sans",size:11,gap:4,margin:15,paper:"A4",align:"left",color:"#17456a",flowPlan:[{mode:"columns",lead:["title","subtitle","contact"],left:["left"],right:["right"],leftFraction:.3,gutterPt:22,readingOrder:"left-first",newPage:false,topInsetMm:14}]}};
}
async function withProof(draft:Draft,pitch=14){
 const fonts=await loadPortableFonts(draft,fetcher);
 const bytes=(path:string)=>fonts.files.find(([name])=>name===path)?.[1];
 const a=portableEditorLineBox(bytes("fonts/raleway-normal-700.ttf"),25,25);
 const b=portableEditorLineBox(bytes("fonts/notosans-normal-400.ttf"),14,14);
 assert(a&&b&&a.depth>2);
 const [first,previous,next]=draft.children;
 const segment=draft.design.flowPlan![0] as Extract<EditableFlowSegment,{mode:"columns"}>;
 const geometrySha256=firstDisplayGeometrySha256(draft.design,segment);
 const sourceFirst=14*72/25.4+a.height,sourcePrevious=sourceFirst+a.depth+b.height-2;
 segment.firstDisplayBox={firstId:first.id,nextId:previous.id,firstSha256:firstDisplayNodeSha256(first),nextSha256:firstDisplayNodeSha256(previous),
  geometrySha256,normalHeightPt:25,heightPt:21,baseTopInsetMm:14,compensatedTopInsetMm:14+2*25.4/72,sourceFirstBaselinePt:sourceFirst,sourceNextBaselinePt:sourcePrevious};
 segment.thirdLeadBaseline={previousId:previous.id,nextId:next.id,previousSha256:firstDisplayNodeSha256(previous),nextSha256:firstDisplayNodeSha256(next),
  geometrySha256,sourcePreviousBaselinePt:sourcePrevious,sourceNextBaselinePt:sourcePrevious+pitch,ordinaryGapPt:1.5};
 assert(applicableFirstDisplayBox(draft.design,segment,first,previous));
 assert(applicableThirdLeadBaseline(draft.design,segment,previous,next));
 return {fonts,segment};
}
const decode=(bytes:Uint8Array)=>new TextDecoder().decode(bytes);
test("native third lead token wraps only its two reviewed rows; preserves exact literal links and rejects stale or forged proof",async()=>{
 const draft=fixture(),{fonts,segment}=await withProof(draft);
 const archive=await readTexZip(latexZip(draft,fonts)),source=decode(archive.get("main.tex")!);
 assert.match(source,/\\ResumeAILeadGapPair\{14bp\}\{1\.5bp\}\{0bp\}/);
 assert(source.includes(portableLeadBaselineGapCommand));
 assert.equal(source.match(/Independent role/g)?.length,1);assert.equal(source.match(/https:\/\/example\.test\/contact/g)?.length,1);
 const plain=structuredClone(draft);delete (plain.design.flowPlan![0] as typeof segment).thirdLeadBaseline;
 const old=await readTexZip(latexZip(plain,fonts));
 const parsed=parseTexProject(archive);
 assert(!parsed.issues.some(i=>i.kind==="missing-content"),JSON.stringify(parsed.issues));
 assert.deepEqual(parsed.nodes,parseTexProject(old).nodes);
 const noFirst=structuredClone(draft);delete (noFirst.design.flowPlan![0] as typeof segment).firstDisplayBox;
 assert(!decode((await readTexZip(latexZip(noFirst,fonts))).get("main.tex")!).includes(portableLeadBaselineGapCommand));
 const stale=structuredClone(draft);stale.children[2].text+=" altered";
 assert(!decode((await readTexZip(latexZip(stale,fonts))).get("main.tex")!).includes(portableLeadBaselineGapCommand));
 const modified=source.replace(portableLeadBaselineGapCommand,portableLeadBaselineGapCommand.replace("3bp","4bp"));
 const bad=new Map(archive);bad.set("main.tex",new TextEncoder().encode(modified));
 assert(parseTexProject(bad).issues.some(i=>i.kind==="missing-content"&&i.message.includes("native lead gap")));
 const helper=source.replace("\\begin{document}",String.raw`\def\ResumeAILeadGapValidtrue{injected}`+"\n\\begin{document}");
 bad.set("main.tex",new TextEncoder().encode(helper));
 assert(parseTexProject(bad).issues.some(i=>i.kind==="missing-content"&&i.message.includes("native lead gap")));
 bad.set("main.tex",new TextEncoder().encode(source.replace("\\ResumeAILeadGapPair{14bp}","\\ResumeAILeadGapPair{-1bp}")));
 assert.throws(()=>parseTexProject(bad),/Invalid reviewed native lead gap/);
 assert.equal(validPortableLeadBaselineGap("13.947021bp","1.11bp","0bp"),true);
 assert.equal(validPortableLeadBaselineGap("13bp","-1bp","0bp"),false);
});
test("actual native measured gap honors positive source pitch, long/negative cases retain ordinary text and links",async()=>{
 if(process.env.RESUME_NATIVE_LATEX!=="1")return;
 for(const [name,long,pitch] of [["positive",false,14],["negative",false,10],["width",true,14]] as const){
  const draft=fixture(long),{fonts}=await withProof(draft,pitch);
  const zip=latexZip(draft,fonts),cwd=mkdtempSync(join(tmpdir(),"resume-ai-lead-gap-"));
  try{
   writeFileSync(join(cwd,"project.zip"),zip);execFileSync("unzip",["-q","project.zip"],{cwd});
   const log=execFileSync("lualatex",["-no-shell-escape","-interaction=nonstopmode","-halt-on-error","main.tex"],{cwd,encoding:"utf8",timeout:60000});
   assert.doesNotMatch(log,/Overfull|Missing character:/iu);
   const text=execFileSync("pdftotext",["-raw","main.pdf","-"],{cwd,encoding:"utf8"}).replace(/-\s*\n/g,"").replace(/\s+/g," ");
   for(const node of draft.children)assert.equal(text.split(node.text).length,2,name+" visible text once");
   const proof=execFileSync("python",["-c",`import fitz,json
d=fitz.open("main.pdf");rows=[]
for p in d:
 for b in p.get_text("dict")["blocks"]:
  for l in b.get("lines",[]):
   spans=l["spans"];text="".join(s["text"] for s in spans)
   if text.startswith(("Independent role","contact details")):rows.append([text,spans[0]["origin"][1]])
links=[v.get("uri") for p in d for v in p.get_links()]
print(json.dumps({"rows":rows,"links":links}))`],{cwd,encoding:"utf8"});
   const result=JSON.parse(proof);
   assert.equal(result.links.filter((url:string)=>url==="https://example.test/contact").length,1);
   if(name==="positive"){assert.doesNotMatch(log,/Reviewed lead gap did not fit/);assert(Math.abs(result.rows[1][1]-result.rows[0][1]-pitch)<.05,proof);}
   else assert.match(log,/Reviewed lead gap did not fit/);
  }finally{rmSync(cwd,{recursive:true,force:true});}
 }
});
