import {test} from "node:test";
import assert from "node:assert/strict";
import {applicableEditableFlowPlan,resolveEditableFlowPlan,validateEditableFlowPlan,type EditableFlowPlan} from "./flow-layout.ts";
import type {ResumeNode} from "./types.ts";
import {createDraft} from "./index.ts";
import {assertResumeEdit} from "./resume-lock.ts";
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
