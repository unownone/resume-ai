import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {latexZip} from "./index.ts";
import {loadPortableFonts} from "./portable-fonts.ts";
import {portableEditorLineBox} from "./font-linebox.ts";
import {parseTexProject,readTexZip} from "./project-import.ts";
import {firstDisplayGeometrySha256,firstDisplayNodeSha256,applicableFirstDisplayBox,type EditableFlowSegment} from "../domain/flow-layout.ts";
import type {ResumeDraft,ResumeNode} from "../domain/types.ts";

test("verified source display pair projects only its native strut, preserving portable editability; stale geometry is ordinary flow",async()=>{
 const first:ResumeNode={id:"title",type:"header",text:"FICTIONAL TITLE",typography:{font:"Raleway",size:25,lineHeight:1,weight:700,letterSpacing:0,color:"#123456"}};
 const next:ResumeNode={id:"subtitle",type:"paragraph",text:"Independent role",typography:{font:"Noto Sans",size:14,lineHeight:1,weight:400,spaceBefore:0}};
 const segment:Extract<EditableFlowSegment,{mode:"columns"}>={mode:"columns",lead:[first.id,next.id],left:["left"],right:["right"],leftFraction:.3,gutterPt:22,readingOrder:"left-first",newPage:false,topInsetMm:14};
 const draft:Pick<ResumeDraft,"children"|"design">={children:[first,next,{id:"left",type:"paragraph",text:"Details"},{id:"right",type:"paragraph",text:"Experience"}],
  design:{font:"Noto Sans",size:11,gap:4,margin:15,paper:"A4",align:"left",color:"#17456a",flowPlan:[segment]}};
 const fonts=await loadPortableFonts(draft,async path=>new Response(readFileSync(new URL("../../public"+path,import.meta.url))));
 const bytes=(path:string)=>fonts.files.find(([name])=>name===path)?.[1];
 const a=portableEditorLineBox(bytes("fonts/raleway-normal-700.ttf"),25,25);
 const b=portableEditorLineBox(bytes("fonts/notosans-normal-400.ttf"),14,14);
 assert(a&&b&&a.depth>2);
 const plain=await readTexZip(latexZip(draft,fonts));
 const old=new TextDecoder().decode(plain.get("main.tex")!);
 const sourceFirst=14*72/25.4+a.height,sourceNext=sourceFirst+a.depth+b.height-2;
 segment.firstDisplayBox={firstId:first.id,nextId:next.id,firstSha256:firstDisplayNodeSha256(first),nextSha256:firstDisplayNodeSha256(next),
  geometrySha256:firstDisplayGeometrySha256(draft.design,segment),normalHeightPt:25,heightPt:21,baseTopInsetMm:14,compensatedTopInsetMm:14+2*25.4/72,
  sourceFirstBaselinePt:sourceFirst,sourceNextBaselinePt:sourceNext};
 assert(applicableFirstDisplayBox(draft.design,segment,first,next));
 const projected=await readTexZip(latexZip(draft,fonts)),modified=new TextDecoder().decode(projected.get("main.tex")!);
 const rule=(height:number,depth:number)=>String.raw`\rule[-${Number(depth.toFixed(3))}bp]{0bp}{${Number((height+depth).toFixed(3))}bp}`;
 assert.notEqual(old,modified);
 assert.equal(modified.replaceAll(rule(a.height,a.depth-2),rule(a.height,a.depth)),old);
 assert.deepEqual(parseTexProject(projected).nodes,parseTexProject(plain).nodes);
 assert.equal(modified.match(/FICTIONAL TITLE/g)?.length,1);
 const stale=structuredClone(draft);stale.children[0].text+=" edited";
 const staleText=new TextDecoder().decode((await readTexZip(latexZip(stale,fonts))).get("main.tex")!);
 assert.equal(staleText,old.replace("FICTIONAL TITLE","FICTIONAL TITLE edited"));
 const moved=structuredClone(draft);moved.design.marginRight=12;
 const movedPlain=structuredClone(moved);delete (movedPlain.design.flowPlan![0] as typeof segment).firstDisplayBox;
 assert.deepEqual(latexZip(moved,fonts),latexZip(movedPlain,fonts));
 const noFonts=structuredClone(draft);delete (noFonts.design.flowPlan![0] as typeof segment).firstDisplayBox;
 assert.deepEqual(latexZip(draft),latexZip(noFonts),"Unknown/fallback native faces cannot receive the projection");
});
