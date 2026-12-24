import test from "node:test";
import assert from "node:assert/strict";
import {database} from "./local-db.ts";
import {operations,catalog,project,projectPublic} from "./service.ts";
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
 const db=database(),owner=operations(db,"display-owner","http://localhost",true,true),mcp=operations(db,"display-owner","http://localhost",true,false),initial=await owner("workspace",{});
 const nodes=[{id:"h",type:"paragraph",text:"Fictional Name",typography:{font:"Raleway",size:24.7871,weight:700,italic:false,lineHeight:1}},{id:"sub",type:"paragraph",text:"Fictional Specialist",typography:{font:"Raleway",size:14.346,weight:400,italic:false,lineHeight:1}},...children.slice(1)];
 const d=structuredClone(design),seg=d.flowPlan[0];seg.lead=["h","sub"];seg.topInsetMm=12;
 const box={firstId:"h",nextId:"sub",firstSha256:firstDisplayNodeSha256(nodes[0]),nextSha256:firstDisplayNodeSha256(nodes[1]),geometrySha256:firstDisplayGeometrySha256(d,seg),normalHeightPt:24.7871,heightPt:20.54,baseTopInsetMm:12,compensatedTopInsetMm:12+(24.7871-20.54)*25.4/144,sourceFirstBaselinePt:57.408,sourceNextBaselinePt:71.356};
 seg.firstDisplayBox=box;
 const input={folderId:initial.folders[0].id,name:"Display source proof",children:nodes,design:d};
 const schema=catalog.draft_save.inputSchema;assert(schema.safeParse(input).success);
 const bad=structuredClone(input);bad.design.flowPlan[0].firstDisplayBox.heightPt=1;assert(!schema.safeParse(bad).success);
 await assert.rejects(mcp("draft_save",input),/explicit source review/);
 const ws=await owner("draft_save",input),saved=ws.drafts.find(r=>r.name===input.name);
 assert.deepEqual(saved.design.flowPlan[0].firstDisplayBox,box);assert.deepEqual(project(saved).design.flowPlan[0].firstDisplayBox,box);assert.deepEqual(projectPublic(saved).design.flowPlan[0].firstDisplayBox,box);
 const edited=structuredClone(saved);edited.children[0].text+=" edited";
 assert.equal(project(edited).design.flowPlan[0].firstDisplayBox,undefined);
 assert.equal(project(edited).design.flowPlan[0].topInsetMm,12);
 const modified=structuredClone(input);modified.design.flowPlan[0].firstDisplayBox.sourceFirstBaselinePt+=.1;
 await assert.rejects(mcp("draft_save",{...modified,id:saved.id,revision:saved.revision}),/explicit source review/);
 let current=(await mcp("draft_save",{...input,id:saved.id,revision:saved.revision})).drafts.find(r=>r.id===saved.id);
 assert.deepEqual(current.design.flowPlan[0].firstDisplayBox,box);
 const stale=(await mcp("draft_save",{...input,id:current.id,revision:current.revision,children:edited.children})).drafts.find(r=>r.id===saved.id);
 assert.equal(project(stale).design.flowPlan[0].firstDisplayBox,undefined);
 const cleared=structuredClone(input);delete cleared.design.flowPlan[0].firstDisplayBox;cleared.design.flowPlan[0].gutterPt=26;
 current=(await mcp("draft_save",{...cleared,id:stale.id,revision:stale.revision})).drafts.find(r=>r.id===saved.id);
 assert.equal(current.design.flowPlan[0].firstDisplayBox,undefined);assert.equal(current.design.flowPlan[0].gutterPt,26);
});

import {validateThirdLeadBaseline} from "../packages/domain/flow-layout.ts";
test("native third lead baseline proof remains exact optional document metadata across owner save and stale public contact edit",async()=>{
 const db=database(),owner=operations(db,"third-lead-owner","http://localhost",true,true),mcp=operations(db,"third-lead-owner","http://localhost",true,false),initial=await owner("workspace",{});
 const nodes=[{id:"h",type:"header",text:"Fictional Name"},{id:"sub",type:"paragraph",text:"Financial Lead",typography:{font:"Noto Sans",size:14.3462,weight:400,lineHeight:1,italic:false}},
 {id:"contact",type:"paragraph",text:"mail@example.test",richText:[{text:"mail@example.test",href:"mailto:mail@example.test"}],typography:{font:"Noto Sans",size:9.9626,weight:400,italic:false,spaceBefore:1.11}},...children.slice(1)];
 const d=structuredClone(design),seg=d.flowPlan[0];seg.lead=["h","sub","contact"];
 const token={previousId:"sub",nextId:"contact",previousSha256:firstDisplayNodeSha256(nodes[1]),nextSha256:firstDisplayNodeSha256(nodes[2]),geometrySha256:firstDisplayGeometrySha256(d,seg),sourcePreviousBaselinePt:71.356,sourceNextBaselinePt:85.303,ordinaryGapPt:1.11};
 assert(validateThirdLeadBaseline(token));seg.thirdLeadBaseline=token;
 const input={folderId:initial.folders[0].id,name:"Third lead source proof",children:nodes,design:d},schema=catalog.draft_save.inputSchema;
 assert(schema.safeParse(input).success);
 const malformed=structuredClone(input);malformed.design.flowPlan[0].thirdLeadBaseline.ordinaryGapPt=-1;assert(!schema.safeParse(malformed).success);
 await assert.rejects(mcp("draft_save",input),/explicit source review/);
 const ws=await owner("draft_save",input),saved=ws.drafts.find(r=>r.name===input.name);assert.deepEqual(saved.design.flowPlan[0].thirdLeadBaseline,token);assert.deepEqual(project(saved).design.flowPlan[0].thirdLeadBaseline,token);
 const edited=structuredClone(saved);edited.children[2].richText[0].href="mailto:changed@example.test";assert.equal(project(edited).design.flowPlan[0].thirdLeadBaseline,undefined);
 const changed=structuredClone(input);changed.design.flowPlan[0].thirdLeadBaseline.sourceNextBaselinePt+=.1;
 await assert.rejects(mcp("draft_save",{...changed,id:saved.id,revision:saved.revision}),/explicit source review/);
 const current=(await mcp("draft_save",{...input,id:saved.id,revision:saved.revision})).drafts.find(r=>r.id===saved.id);
 assert.deepEqual(current.design.flowPlan[0].thirdLeadBaseline,token);
 const cleared=structuredClone(input);delete cleared.design.flowPlan[0].thirdLeadBaseline;
 const result=(await mcp("draft_save",{...cleared,id:current.id,revision:current.revision})).drafts.find(r=>r.id===saved.id);
 assert.equal(result.design.flowPlan[0].thirdLeadBaseline,undefined);
});

test("bounded reviewed right column end inset persists in exact revision and public projection",async()=>{
 const db=database(),owner=operations(db,"column-end-owner","http://localhost",true,true),initial=await owner("workspace",{});
 const input={folderId:initial.folders[0].id,name:"Reviewed column end",children,design:structuredClone(design)};
 input.design.flowPlan[0].rightEndInsetPt=2.5903;
 const schema=catalog.draft_save.inputSchema;assert(schema.safeParse(input).success);
 for(const value of [-.01,8.01,Infinity,"2.59"]){
  const bad=structuredClone(input);bad.design.flowPlan[0].rightEndInsetPt=value;assert(!schema.safeParse(bad).success);
 }
 const wrong=structuredClone(input);wrong.design.flowPlan[1].rightEndInsetPt=2;assert(!schema.safeParse(wrong).success);
 const saved=(await owner("draft_save",input)).drafts.find(d=>d.name===input.name);
 assert.deepEqual(saved.design.flowPlan,input.design.flowPlan);
 assert.deepEqual(project(saved).design.flowPlan,input.design.flowPlan);
 const locked=await owner("draft_lock",{id:saved.id,revision:saved.revision,mode:"template"});
 const current=locked.drafts.find(d=>d.id===saved.id);
 const change=structuredClone(input);change.design.flowPlan[0].rightEndInsetPt=3;
 await assert.rejects(owner("draft_save",{...change,id:current.id,revision:current.revision}),/Template locked/);
});

import {nativeDisplayDocumentSha256,validateNativeDisplayBaselines} from "../packages/domain/flow-layout.ts";
test("native-only display witness preserves exact authorized revision and hides stale source references",async()=>{
 const db=database(),owner=operations(db,"native-display-owner","http://localhost",true,true),mcp=operations(db,"native-display-owner","http://localhost",true,false),initial=await owner("workspace",{});
 const nodes=[{id:"a",type:"paragraph",text:"Fictional Name",typography:{font:"Inter",size:24.7871,weight:700,italic:false,lineHeight:1.0198}},
 {id:"b",type:"paragraph",text:"Platform Engineer",typography:{font:"Inter",size:11.9552,weight:400,italic:false,lineHeight:1.0198,spaceBefore:0}},
 {id:"body",type:"paragraph",text:"Fictional body"}];
 const d={font:"Inter",size:11,gap:14,margin:16,marginTop:12.16,color:"#112233",align:"left",paper:"Letter"};
 const token={firstId:"a",nextId:"b",firstSha256:firstDisplayNodeSha256(nodes[0]),nextSha256:firstDisplayNodeSha256(nodes[1]),documentSha256:nativeDisplayDocumentSha256(d,nodes),paper:"Letter",baseTopInsetMm:12.16,sourceFirstBaselinePt:55.474,sourceNextBaselinePt:69.422};
 assert(validateNativeDisplayBaselines(token));d.nativeDisplayBaselines=token;
 const input={folderId:initial.folders[0].id,name:"Native display proof",children:nodes,design:d};
 assert(catalog.draft_save.inputSchema.safeParse(input).success);
 const bad=structuredClone(input);bad.design.nativeDisplayBaselines.documentSha256="a".repeat(64);
 await assert.rejects(owner("draft_save",bad),/does not match/);
 await assert.rejects(mcp("draft_save",input),/explicit source review/);
 const ws=await owner("draft_save",input);let saved=ws.drafts.find(x=>x.name===input.name);
 assert.deepEqual(saved.design.nativeDisplayBaselines,token);assert.deepEqual(project(saved).design.nativeDisplayBaselines,token);assert.equal(projectPublic(saved).design.nativeDisplayBaselines,undefined);
 const hidden=structuredClone(saved);hidden.children[1].hidden=true;
 assert.equal(project(hidden).design.nativeDisplayBaselines,undefined);
 const changed=structuredClone(input);changed.design.nativeDisplayBaselines.sourceFirstBaselinePt+=.1;
 await assert.rejects(mcp("draft_save",{...changed,id:saved.id,revision:saved.revision}),/explicit source review/);
 const retained=await mcp("draft_save",{...input,id:saved.id,revision:saved.revision});saved=retained.drafts.find(x=>x.id===saved.id);
 assert.deepEqual(project(saved).design.nativeDisplayBaselines,token);
 const locked=await owner("draft_lock",{id:saved.id,revision:saved.revision,mode:"template"});
 saved=locked.drafts.find(x=>x.id===saved.id);
 const edited=structuredClone(input);edited.children[2].text="New content";
 const revision=await mcp("draft_save",{...edited,id:saved.id,revision:saved.revision});saved=revision.drafts.find(x=>x.id===saved.id);
 assert.deepEqual(saved.design.nativeDisplayBaselines,token);
 assert.equal(project(saved).design.nativeDisplayBaselines,undefined);
 const unlock=await owner("draft_lock",{id:saved.id,revision:saved.revision,mode:"unlocked"});saved=unlock.drafts.find(x=>x.id===saved.id);
 const cleared=structuredClone(edited);delete cleared.design.nativeDisplayBaselines;cleared.design.marginTop=13;
 const clearResult=(await mcp("draft_save",{...cleared,id:saved.id,revision:saved.revision})).drafts.find(x=>x.id===saved.id);
 assert.equal(clearResult.design.nativeDisplayBaselines,undefined);assert.equal(clearResult.design.marginTop,13);
});
