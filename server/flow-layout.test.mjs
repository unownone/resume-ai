import test from "node:test";
import assert from "node:assert/strict";
import {database} from "./local-db.ts";
import {operations,catalog,project} from "./service.ts";
const design={font:"Inter",size:10,gap:7,margin:12,color:"#112233",align:"left",paper:"A4",flowPlan:[
 {mode:"columns",lead:["h"],left:["l"],right:["r"],leftFraction:.3,gutterPt:25,readingOrder:"left-first",newPage:false},
 {mode:"single",blocks:["s"],newPage:true}
]};
const children=[{id:"h",type:"header",text:"Name"},{id:"l",type:"section",text:"Left"},{id:"r",type:"section",text:"Right"},{id:"s",type:"section",text:"Later"}];
test("reviewed flow plan is bounded by schema, only document-level, and private revision CAS persists exact plan",async()=>{
 const db=database(),owner=operations(db,"flow-owner","http://localhost",true,true);
 const initial=await owner("workspace",{});
 const input={folderId:initial.folders[0].id,name:"Source flow example",children,design};
 const schema=catalog.draft_save.inputSchema;
 assert(schema.safeParse(input).success);
 for(const patch of [{leftFraction:.19},{gutterPt:49},{extra:"x"}]){
   const bad=structuredClone(input);Object.assign(bad.design.flowPlan[0],patch);assert(!schema.safeParse(bad).success);
 }
 const nested=structuredClone(input);nested.children[0].style={flowPlan:design.flowPlan};
 assert(!Object.hasOwn(schema.parse(nested).children[0].style??{},"flowPlan"));
 const ws=await owner("draft_save",input);
 let d=ws.drafts.find(x=>x.name===input.name);assert.deepEqual(d.design.flowPlan,design.flowPlan);
 const stale={...input,id:d.id,revision:d.revision};
 await assert.rejects(owner("draft_save",{...stale,revision:d.revision+1}),/Revision conflict/);
 const unsupported=structuredClone(stale);unsupported.design.flowPlan[0].right=["unknown"];
 await assert.rejects(owner("draft_save",unsupported),/source flow/);
 const lock=await owner("draft_lock",{id:d.id,revision:d.revision,mode:"template"});
 d=lock.drafts.find(x=>x.id===d.id);
 const changed={...input,id:d.id,revision:d.revision,design:structuredClone(design)};
 changed.design.flowPlan[0].gutterPt=30;
 await assert.rejects(owner("draft_save",changed),/Template locked/);
 const edit=structuredClone(changed);edit.design=design;edit.children[0].text="New name";
 const saved=await owner("draft_save",edit);d=saved.drafts.find(x=>x.id===d.id);assert.deepEqual(d.design.flowPlan,design.flowPlan);
 await assert.rejects(owner("draft_save",{...edit,id:d.id,revision:d.revision,children:children.filter(n=>n.id!=="l")}),/source flow|Template locked/);
 const unlock=await owner("draft_lock",{id:d.id,revision:d.revision,mode:"unlocked"});d=unlock.drafts.find(x=>x.id===d.id);
 const next=await owner("draft_save",{...input,id:d.id,revision:d.revision,children:children.filter(n=>n.id!=="l")});
 const after=next.drafts.find(x=>x.id===d.id);assert.equal(after.design.flowPlan,undefined);assert.deepEqual(after.children.map(n=>n.id),["h","r","s"]);
});
test("invalid historical/public flow cannot reveal hidden membership or partially render",()=>{
 const stale={id:"draft",revision:1,design,children:children.map(n=>n.id==="l"?{...n,hidden:true}:n)};
 const visible=project(stale);assert.equal(visible.design.flowPlan,undefined);assert(!visible.children.some(n=>n.id==="l"));
 assert.deepEqual(project({...stale,children}).design.flowPlan,design.flowPlan);
});

test("reviewed panel survives exact owner revision and falls back with stale public membership",async()=>{
 const db=database(),owner=operations(db,"panel-owner","http://localhost",true,true),initial=await owner("workspace",{});
 const input={folderId:initial.folders[0].id,name:"Fictional shaded region",children,design:structuredClone(design)};
 input.design.flowPlan[0].leftPanel={color:"#e7f0f5",paddingPt:[0,2.997,0,2.988],startPt:11.08};
 const schema=catalog.draft_save.inputSchema;
 assert(schema.safeParse(input).success);
 for(const value of [{color:"#abc",paddingPt:[0,1,0,1]},{color:"#112233",paddingPt:[0,13,0,12]},{color:"#112233",paddingPt:[0,1,0,1],height:300},{color:"#112233",paddingPt:[0,1,0,1],startPt:81}]){
  const bad=structuredClone(input);bad.design.flowPlan[0].leftPanel=value;assert(!schema.safeParse(bad).success);
 }
 const ws=await owner("draft_save",input),saved=ws.drafts.find(r=>r.name===input.name);
 assert.deepEqual(saved.design.flowPlan,input.design.flowPlan);
 assert.deepEqual(project(saved).design.flowPlan,input.design.flowPlan);
 assert.equal(project({...saved,children:children.map(n=>n.id==="l"?{...n,hidden:true}:n)}).design.flowPlan,undefined);
 const locked=await owner("draft_lock",{id:saved.id,revision:saved.revision,mode:"template"});
 const current=locked.drafts.find(r=>r.id===saved.id),changed=structuredClone(input);changed.design.flowPlan[0].leftPanel.paddingPt[0]=5;
 await assert.rejects(owner("draft_save",{...changed,id:current.id,revision:current.revision}),/Template locked/);
});

test("reviewed physical top inset is accepted only on exact source segments and survives public projection",async()=>{
 const db=database(),owner=operations(db,"page-top-owner","http://localhost",true,true),initial=await owner("workspace",{});
 const input={folderId:initial.folders[0].id,name:"Fictional page top",children,design:structuredClone(design)};
 input.design.flowPlan[0].topInsetMm=0;input.design.flowPlan[1].topInsetMm=13.7;
 const schema=catalog.draft_save.inputSchema;assert(schema.safeParse(input).success);
 const bad=structuredClone(input);bad.design.flowPlan[1].topInsetMm=61;assert(!schema.safeParse(bad).success);
 const ws=await owner("draft_save",input),saved=ws.drafts.find(r=>r.name===input.name);
 assert.deepEqual(saved.design.flowPlan,input.design.flowPlan);
 assert.deepEqual(project(saved).design.flowPlan,input.design.flowPlan);
 assert.equal(project({...saved,children:children.filter(n=>n.id!=="s")}).design.flowPlan,undefined);
});

import {firstDisplayGeometrySha256,firstDisplayNodeSha256} from "../packages/domain/flow-layout.ts";
test("verified first display token survives owner save but stale public projection uses ordinary flow",async()=>{
 const db=database(),owner=operations(db,"display-owner","http://localhost",true,true),initial=await owner("workspace",{});
 const nodes=[{id:"h",type:"paragraph",text:"Fictional Name",typography:{font:"Raleway",size:24.7871,weight:700,italic:false,lineHeight:1}},{id:"sub",type:"paragraph",text:"Fictional Specialist",typography:{font:"Raleway",size:14.346,weight:400,italic:false,lineHeight:1}},...children.slice(1)];
 const d=structuredClone(design),seg=d.flowPlan[0];seg.lead=["h","sub"];seg.topInsetMm=12;
 const box={firstId:"h",nextId:"sub",firstSha256:firstDisplayNodeSha256(nodes[0]),nextSha256:firstDisplayNodeSha256(nodes[1]),geometrySha256:firstDisplayGeometrySha256(d,seg),normalHeightPt:24.7871,heightPt:20.54,baseTopInsetMm:12,compensatedTopInsetMm:12+(24.7871-20.54)*25.4/144,sourceFirstBaselinePt:57.408,sourceNextBaselinePt:71.356};
 seg.firstDisplayBox=box;
 const input={folderId:initial.folders[0].id,name:"Display source proof",children:nodes,design:d};
 const schema=catalog.draft_save.inputSchema;assert(schema.safeParse(input).success);
 const bad=structuredClone(input);bad.design.flowPlan[0].firstDisplayBox.heightPt=1;assert(!schema.safeParse(bad).success);
 const ws=await owner("draft_save",input),saved=ws.drafts.find(r=>r.name===input.name);
 assert.deepEqual(saved.design.flowPlan[0].firstDisplayBox,box);assert.deepEqual(project(saved).design.flowPlan[0].firstDisplayBox,box);
 const edited=structuredClone(saved);edited.children[0].text+=" edited";
 assert.equal(project(edited).design.flowPlan[0].firstDisplayBox,undefined);
 assert.equal(project(edited).design.flowPlan[0].topInsetMm,12);
});
