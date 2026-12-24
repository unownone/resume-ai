import {test} from "node:test";
import assert from "node:assert/strict";
import {applicableEditableFlowPlan,resolveEditableFlowPlan,validateEditableFlowPlan,type EditableFlowPlan} from "./flow-layout.ts";
import type {ResumeNode} from "./types.ts";
import {createDraft} from "./index.ts";
import {assertResumeEdit} from "./resume-lock.ts";
import {selectResumeExport} from "./export-selection.ts";
const children:ResumeNode[]=[
 {id:"head",type:"header",text:"Example"},
 {id:"s1",type:"section",text:"Skills",children:[{id:"nested",type:"paragraph",text:"Go"}]},
 {id:"s2",type:"section",text:"Experience"},
 {id:"s3",type:"section",text:"Education",pageBreakBefore:true},
 {id:"hidden",type:"paragraph",text:"Private",hidden:true},
];
const plan:EditableFlowPlan=[
 {mode:"columns",lead:["head"],left:["s1"],right:["s2"],leftFraction:.3,gutterPt:24,readingOrder:"left-first",newPage:false},
 {mode:"single",blocks:["s3"],newPage:true},
];
test("flow assigns every visible root once, preserves its nested content and canonical order",()=>{
 assert(validateEditableFlowPlan(children,plan));
 const r=resolveEditableFlowPlan(children,plan)!;
 assert.deepEqual(r.flatMap(x=>x.reading.map(n=>n.id)),["head","s1","s2","s3"]);
 assert(r[0].mode==="columns");assert.equal(r[0].left[0].children?.[0].id,"nested");
 assert(r[1].mode==="single");assert.equal(r[1].main[0].id,"s3");
 const right=structuredClone(plan);assert(right[0].mode==="columns");right[0].readingOrder="right-first";right[0].left=["s2"];right[0].right=["s1"];
 assert(validateEditableFlowPlan(children,right));
 const single:EditableFlowPlan=[{mode:"single",newPage:false,blocks:["head","s1","s2"]},{mode:"single",newPage:true,blocks:["s3"]}];
 assert(validateEditableFlowPlan(children,single));
 assert.deepEqual(resolveEditableFlowPlan(children,single)?.flatMap(x=>x.reading.map(n=>n.id)),["head","s1","s2","s3"]);
});
test("stale, reordered, forged, hidden, duplicate, nested, unsafe, ambiguous and out-of-bounds plans fall back entirely",()=>{
 for(const mutate of [
   (p:EditableFlowPlan)=>{if(p[0].mode==="columns")p[0].left=["nested"];},
   (p:EditableFlowPlan)=>{if(p[0].mode==="columns")p[0].left=["hidden"];},
   (p:EditableFlowPlan)=>{if(p[0].mode==="columns")p[0].left=["s2"];},
   (p:EditableFlowPlan)=>{if(p[0].mode==="columns")p[0].right=[];},
   (p:EditableFlowPlan)=>{if(p[0].mode==="columns")p[0].gutterPt=-1;},
   (p:EditableFlowPlan)=>{if(p[0].mode==="columns")p[0].leftFraction=Infinity;},
   (p:EditableFlowPlan)=>{if(p[0].mode==="columns")p[0].readingOrder="right-first";},
   (p:EditableFlowPlan)=>{p[0].newPage=true;},
   (p:EditableFlowPlan)=>{p[1].newPage=false;},
   (p:EditableFlowPlan)=>{p.pop();},
   (p:EditableFlowPlan)=>{Object.assign(p[0],{unknown:1});},
 ]){
   const malformed=structuredClone(plan);mutate(malformed);
   assert(!validateEditableFlowPlan(children,malformed));assert.equal(resolveEditableFlowPlan(children,malformed),undefined);
 }
 const changed=structuredClone(children);changed[1].pageBreakBefore=true;
 assert(!validateEditableFlowPlan(changed,plan));
 assert.equal(resolveEditableFlowPlan(children.filter(n=>n.id!=="s2"),plan),undefined);
 assert.equal(resolveEditableFlowPlan([...children,{id:"new",type:"paragraph",text:"New"}],plan),undefined);
 const duplicate=structuredClone(children);duplicate[1].children![0].id="s2";
 assert.equal(resolveEditableFlowPlan(duplicate,plan),undefined);
 assert.equal(applicableEditableFlowPlan({children,design:{flowPlan:plan,layout:"single"}}),undefined);
 assert.equal(applicableEditableFlowPlan({children,design:{flowPlan:plan},photo:"photo"}),undefined);
});
test("domain rejects invalid created plans and lock compares plan presentation, not editable text",()=>{
 const input={id:"draft",name:"Fictional",folderId:"folder",children,design:{flowPlan:plan}};
 const before=createDraft(input);before.lockMode="template";
 const renamed=structuredClone(before);renamed.children[0].text="Changed title";assert.doesNotThrow(()=>assertResumeEdit(before,renamed));
 const changed=structuredClone(before);const first=changed.design.flowPlan![0];assert(first.mode==="columns");first.gutterPt=30;
 assert.throws(()=>assertResumeEdit(before,changed),/Template locked/);
 const removed=structuredClone(before);delete (removed.design as Partial<typeof removed.design>).flowPlan;assert.throws(()=>assertResumeEdit(before,removed),/Template locked/);
 assert.throws(()=>createDraft({...input,children:children.filter(n=>n.id!=="s2")}),/source flow/);
 assert.throws(()=>createDraft({...input,design:{...input.design,layout:"single"}}),/source flow/);
 before.lockMode="resume";assert.throws(()=>assertResumeEdit(before,renamed),/Resume locked/);
});

test("opaque left panel is a bounded document-level region decoration with useful remaining width",()=>{
 const panel=structuredClone(plan);assert(panel[0].mode==="columns");
 panel[0].leftPanel={color:"#e7f0f5",paddingPt:[0,2.997,0,2.988],startPt:11.08};
 const resolved=resolveEditableFlowPlan(children,panel);
 assert(resolved?.[0].mode==="columns");assert.deepEqual(resolved[0].leftPanel,panel[0].leftPanel);
 assert.deepEqual(resolved[0].reading.map(n=>n.id),["head","s1","s2"]);
 for(const leftPanel of [{color:"rgba(1,2,3,.2)",paddingPt:[0,1,0,1]},{color:"#e7f0f5",paddingPt:[0,13,0,13]},
 {color:"#e7f0f5",paddingPt:[0,2,-1,2]},{color:"#e7f0f5",paddingPt:[0,2,0,2],startPt:-1},{color:"#e7f0f5",paddingPt:[0,2,0,2],startPt:80.1},{color:"#e7f0f5",paddingPt:[0,2,0]}, {color:"#e7f0f5",paddingPt:[0,2,0,2],bbox:[0,0,100,100]}]){
  const invalid=structuredClone(panel);Object.assign(invalid[0],{leftPanel});assert(!validateEditableFlowPlan(children,invalid));
 }
 const single=structuredClone(panel);Object.assign(single[1],{leftPanel:panel[0].leftPanel});assert(!validateEditableFlowPlan(children,single));
 const narrow=structuredClone(panel);assert(narrow[0].mode==="columns");narrow[0].leftFraction=.2;narrow[0].gutterPt=48;narrow[0].leftPanel!.paddingPt=[0,12,0,12];
 assert(validateEditableFlowPlan(children,narrow));assert.equal(applicableEditableFlowPlan({children,design:{flowPlan:narrow,paper:"A4",marginLeft:60,marginRight:60}}),undefined);
 const before=createDraft({id:"draft",folderId:"folder",name:"Panel",children,design:{flowPlan:panel}});before.lockMode="template";
 const after=structuredClone(before);const segment=after.design.flowPlan![0];assert(segment.mode==="columns");segment.leftPanel!.color="#000000";
 assert.throws(()=>assertResumeEdit(before,after),/Template locked/);
});

test("reviewed segment top is explicit physical page geometry on either layout and cannot be inherited by stale trees",()=>{
 const changed=structuredClone(plan);
 changed[0].topInsetMm=0;changed[1].topInsetMm=13.7;
 assert(validateEditableFlowPlan(children,changed));
 assert.deepEqual(resolveEditableFlowPlan(children,changed)?.map(s=>s.topInsetMm),[0,13.7]);
 for(const invalid of [-1,60.01,NaN,Infinity,"12"]){
  const b=structuredClone(changed);Object.assign(b[1],{topInsetMm:invalid});
  assert(!validateEditableFlowPlan(children,b));assert.equal(resolveEditableFlowPlan(children,b),undefined);
 }
 assert.equal(applicableEditableFlowPlan({children:children.filter(n=>n.id!=="s2"),design:{flowPlan:changed}}),undefined);
 const before=createDraft({id:"draft",folderId:"folder",name:"Source page inset",children,design:{flowPlan:changed}});before.lockMode="template";
 const next=structuredClone(before);next.design.flowPlan![1].topInsetMm=14;
 assert.throws(()=>assertResumeEdit(before,next),/Template locked/);
});

import {firstDisplayNodeSha256,firstDisplayGeometrySha256,applicableFirstDisplayBox,validateFirstDisplayBox} from "./flow-layout.ts";
test("first display box is revision-bound; text, face or geometry edits retain the unmodified normal flow",()=>{
 const nodes:ResumeNode[]=[
  {id:"title",type:"paragraph",text:"Fictional Professional",typography:{font:"Raleway",size:24.7871,weight:700,italic:false,lineHeight:1}},
  {id:"subtitle",type:"paragraph",text:"Specialist",typography:{font:"Raleway",size:14.346,weight:400,italic:false,lineHeight:1}},
  {id:"left",type:"paragraph",text:"Skills"},{id:"right",type:"paragraph",text:"Experience"}];
 const base={mode:"columns" as const,lead:["title","subtitle"],left:["left"],right:["right"],leftFraction:.3,gutterPt:24,readingOrder:"left-first" as const,newPage:false,topInsetMm:16};
 const design={flowPlan:[base],paper:"A4" as const,margin:16};
 const box={firstId:"title",nextId:"subtitle",firstSha256:firstDisplayNodeSha256(nodes[0]),nextSha256:firstDisplayNodeSha256(nodes[1]),geometrySha256:firstDisplayGeometrySha256(design,base),normalHeightPt:24.7871,heightPt:20.5404,baseTopInsetMm:16,compensatedTopInsetMm:16+(24.7871-20.5404)*25.4/144,sourceFirstBaselinePt:57.408,sourceNextBaselinePt:71.356};
 const seg={...base,firstDisplayBox:box},draft={children:nodes,design:{...design,flowPlan:[seg]}};
 assert(validateFirstDisplayBox(box));assert(validateEditableFlowPlan(nodes,[seg]));assert.deepEqual(applicableFirstDisplayBox(draft.design,seg,nodes[0],nodes[1]),box);
 assert.deepEqual(applicableEditableFlowPlan(draft)?.[0],seg);
 const normal=(changed:typeof draft)=>assert.deepEqual(applicableEditableFlowPlan(changed)?.[0],base);
 const textEdit=structuredClone(draft);textEdit.children[0].text+=" changed";normal(textEdit);
 const sizeEdit=structuredClone(draft);sizeEdit.children[0].typography!.size=25;normal(sizeEdit);
 const marginEdit={...draft,design:{...draft.design,margin:17}};normal(marginEdit);
 const linked=structuredClone(draft);linked.children[0].richText=[{text:nodes[0].text,href:"https://example.test"}];normal(linked);
 for(const invalid of [{...box,heightPt:12},{...box,compensatedTopInsetMm:0},{...box,firstSha256:"bad"},{...box,sourceNextBaselinePt:55},{...box,unexpected:1}])assert(!validateFirstDisplayBox(invalid));
 const malformed={...seg,firstDisplayBox:{...box,nextId:"right"}};assert(!validateEditableFlowPlan(nodes,[malformed]));
 const before=createDraft({id:"draft",folderId:"folder",name:"Display proof",children:nodes,design:draft.design});
 const options={format:"docx" as const,includeContact:true,includeLinks:true,includeImages:true};
 const full=selectResumeExport(before,options);assert.deepEqual(full.draft.design.flowPlan?.[0],seg);
 const otherPaper=selectResumeExport(before,{...options,paper:"Letter"});assert.deepEqual(otherPaper.draft.design.flowPlan?.[0],base);
 const hidden=structuredClone(before);hidden.children[0].hidden=true;assert.equal(selectResumeExport(hidden,options).draft.design.flowPlan,undefined);
 before.lockMode="template";
 const changed=structuredClone(before),first=changed.design.flowPlan![0];assert(first.mode==="columns");delete (first as Partial<typeof first>).firstDisplayBox;
 assert.throws(()=>assertResumeEdit(before,changed),/Template locked/);
});

import {firstDisplayNodeSha256 as canonicalNodeHash} from "./flow-layout.ts";
test("native node hash treats only absent and empty descendant child arrays as equivalent",()=>{
 const leaf={id:"leaf",type:"bullet" as const,text:"Stable"},role={id:"role",type:"role" as const,text:"Role",children:[leaf]};
 assert.equal(canonicalNodeHash(role),canonicalNodeHash({...role,children:[{...leaf,children:[]}]}));
 assert.notEqual(canonicalNodeHash(role),canonicalNodeHash({...role,children:[{...leaf,text:"Changed",children:[]}]}));
 assert.notEqual(canonicalNodeHash(role),canonicalNodeHash({...role,children:[{...leaf,typography:{weight:700}}]}));
});
