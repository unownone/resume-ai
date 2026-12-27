import test from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";
import { catalog, operations, project } from "./service.ts";
import { expandedTreeBudgetIssue, verifyTree } from "./resume-contract.ts";

const bullet = { id: "win", type: "bullet", text: "Reduced latency.",
  richText: [{ text: "Reduced", bold: true }, { text: " latency." }],
};
const draft = { id: "draft", revision: 1, design: {
  font: "Inter", size: 12, gap: 8, margin: 16, color: "#123456",
  align: "left", paper: "A4",
}, children: [{
  id: "work", type: "section", kind: "experience", text: "Experience",
  children: [{ id: "studio", type: "experience", text: "Alder Studio",
    richText: [{ text: "Alder Studio", href: "https://example.com/team" }],
    children: [{ id: "role", type: "role", text: "Engineer", dates: "2024–2026",
      children: [{ id: "list", type: "list", text: "",
        listStyle: { marker: "square" }, children: [bullet] }],
    }],
  }],
}] };
const input = { ...draft, folderId: "folder", name: "Fictional example" };
const edit = catalog.draft_save.inputSchema;

test("MCP draft schema preserves recursive nodes and emits inspectable JSON Schema", () => {
  const saved = edit.parse(input);
  assert.deepEqual(saved.children, draft.children);
  const json = z.toJSONSchema(edit);
  assert.ok(json.properties.children);
  assert.equal(json.properties.children.maxItems,180);
  assert.ok(JSON.stringify(json).includes('"bold"'));
  assert.ok(JSON.stringify(json).includes('"listStyle"'));
  assert.equal(edit.safeParse({ ...input, children: [
    { id: "old", type: "paragraph", text: "Legacy plain text" },
  ] }).success, true);
});

test("write schemas reject lossy text and unsupported link schemes", () => {
  const unsafe = structuredClone(input);
  unsafe.children[0].children[0].richText[0].href = "javascript:alert(1)";
  assert.equal(edit.safeParse(unsafe).success, false);
  unsafe.children[0].children[0].richText[0].href = "https://example.com";
  unsafe.children[0].children[0].richText[0].text = "Wrong fallback";
  assert.equal(edit.safeParse(unsafe).success, false);
  assert.equal(catalog.block_propose.inputSchema.safeParse({
    reference: "resume-ai:v1:draft:draft:1:win", instruction: "Format this",
    edits: [{ blockId: "win", text: bullet.text, richText: bullet.richText }],
  }).success, true);
});

test("public and private preview projection retains nesting and formatting but not hidden or provenance", () => {
  const content = structuredClone(draft);
  content.children[0].children[0].factId = "private";
  content.children[0].children[0].children.push({
    id: "hidden", type: "role", text: "Synthetic secret", hidden: true,
  });
  const projected = project(content);
  const owner = projected.children[0].children[0];
  assert.equal(owner.children[0].dates, "2024–2026");
  assert.equal(owner.children[0].children[0].listStyle.marker, "square");
  assert.deepEqual(owner.children[0].children[0].children[0].richText, bullet.richText);
  assert.equal(owner.richText[0].href, "https://example.com/team");
  assert.equal(owner.children.length, 1);
  assert.equal(Object.hasOwn(owner, "factId"), false);
});

test("draft verification reads the exact owned revision and detects flattened lists", async () => {
  const call = operations({
    prepare(sql) {
      assert.match(sql, /^SELECT data FROM revisions WHERE uid=\? AND draft=\? AND revision=\?$/);
      return { bind(uid, id, revision) {
        assert.deepEqual([uid, id, revision], ["synthetic-owner", "draft", 1]);
        return { first: async () => ({ data: JSON.stringify(draft) }) };
      } };
    },
  }, "synthetic-owner", "https://example.test");
  const result = await call("draft_verify", { id: draft.id, revision: 1, expected: draft.children });
  assert.equal(result.matches, true);
  assert.equal(result.expectedCount, 5);
  const broken = structuredClone(draft.children);
  const role = broken[0].children[0].children[0];
  role.children = [structuredClone(bullet)];
  role.children[0].richText = [{ text: bullet.text }];
  const diff = await call("draft_verify", { id: draft.id, revision: 1, expected: broken });
  assert.equal(diff.matches, false);
  assert.ok(diff.differences.some((x) => x.id === "win" && x.issue === "parent"));
  assert.ok(diff.differences.some((x) => x.id === "win" && x.field === "richText"));
  assert.ok(!JSON.stringify(diff).includes(bullet.text));
  assert.throws(() => verifyTree([bullet, bullet], []), /Duplicate block ID/);
});

test("skill registry is read-only, points locally to the active MCP, and lists only live tools", async () => {
  const call = operations(null, "synthetic-owner", "https://example.test");
  const registry = await call("skill_registry", {});
  assert.equal(catalog.skill_registry.scope, "read");
  assert.equal(registry.setupUrl, "https://ikr.one/skills/resume-ai/");
  assert.equal(registry.marketplace, "https://github.com/unownone/skills");
  for (const value of [registry.marketplace, ...registry.skills.map(s => s.name), "https://resumes.ikr.one/mcp"]) assert.ok(registry.setupPrompt.includes(value));
  assert.equal(registry.connection.url, "https://example.test/mcp");
  for (const skill of registry.skills) {
    assert.match(skill.version, /^\d+\.\d+\.\d+$/);
    assert.match(skill.path, /^skills\//);
    for (const tool of skill.tools) assert.ok(catalog[tool], tool);
  }
});

test("flags a combined imported title/date even when the saved tree matches, without echoing text", () => {
  const combined = {id:"fixture-role",type:"role",text:"Platform Engineer Jan 2021 – Present"};
  const structured = {...combined,text:"Platform Engineer",dates:"Jan 2021 – Present"};
  const self = verifyTree([combined], [combined]);
  assert.equal(self.matches, true);
  assert.deepEqual(self.presentationWarnings, [{id:"fixture-role",issue:"role_title_has_date_range"}]);
  assert.equal(JSON.stringify(self).includes("Platform Engineer"), false);
  assert.deepEqual(verifyTree([structured], [structured]).presentationWarnings, []);
  const different = verifyTree([structured], [combined]);
  assert.equal(different.matches, false);
  assert.ok(different.differences.some((x) => x.field === "dates"));
  const ambiguous = {...combined,text:"Engineer for the 2024 project"};
  assert.deepEqual(verifyTree([ambiguous], [ambiguous]).presentationWarnings, []);
});


test("expanded trees remain bounded while existing legacy-width drafts keep compatibility",()=>{
 const make=(id)=>({id,type:"paragraph",text:"Fictional evidence"});
 const wide=Array.from({length:180},(_,i)=>make("wide-"+i));
 assert.equal(expandedTreeBudgetIssue(wide),undefined);
 assert(edit.safeParse({...input,children:wide}).success);
 const over=[...wide,make("overflow")];
 assert.match(expandedTreeBudgetIssue(over),/sibling limit/);
 assert(!edit.safeParse({...input,children:over}).success);
 const legacy=Array.from({length:8},(_,i)=>({id:"section-"+i,type:"section",text:"Existing",children:Array.from({length:100},(_,j)=>make("legacy-"+i+"-"+j))}));
 assert.equal(expandedTreeBudgetIssue(legacy),undefined,"legacy-width tree over 600 nodes retains validation compatibility");
 assert(edit.safeParse({...input,children:legacy}).success);
 const expanded=structuredClone(legacy);expanded[0].children.push(make("new-wide-child"));
 assert.match(expandedTreeBudgetIssue(expanded),/aggregate tree budget/);
 assert(!edit.safeParse({...input,children:expanded}).success);
 const manyRuns=wide.map(node=>({...node,text:"a".repeat(80),richText:Array.from({length:80},()=>({text:"a"}))}));
 assert.match(expandedTreeBudgetIssue(manyRuns),/aggregate tree budget/);
 assert(!edit.safeParse({...input,children:manyRuns}).success);
 const tooMuchText=wide.map(node=>({...node,text:"a".repeat(10_000)}));
 assert.match(expandedTreeBudgetIssue(tooMuchText),/aggregate tree budget/);
 assert(!edit.safeParse({...input,children:tooMuchText}).success);
});

import {projectVisibleNodes} from './resume-contract.ts';
import {assertResumeEdit} from '../packages/domain/resume-lock.ts';
test('local paragraph divider validates exact physical bounds, projects visible and is locked presentation',()=>{
 const updated=structuredClone(input);updated.children[0].dividerAfter={color:'#175b83',widthPt:.548,gapPt:6.125};
 const parsed=edit.parse(updated);assert.deepEqual(parsed.children[0].dividerAfter,updated.children[0].dividerAfter);
 assert.deepEqual(projectVisibleNodes(parsed.children)[0].dividerAfter,updated.children[0].dividerAfter);
 const locked={...updated,lockMode:'template'};const changed=structuredClone(locked);changed.children[0].dividerAfter.widthPt=.75;
 assert.throws(()=>assertResumeEdit(locked,changed),/Template locked/);
 for(const bad of [{color:'red',widthPt:.548,gapPt:1},{color:'#175b83',widthPt:0,gapPt:1},{color:'#175b83',widthPt:4,gapPt:1},{color:'#175b83',widthPt:.5,gapPt:-1},{color:'#175b83',widthPt:.5,gapPt:25}]){
  const invalid=structuredClone(input);invalid.children[0].dividerAfter=bad;assert.equal(edit.safeParse(invalid).success,false);
 }
 const role=structuredClone(input);role.children[0].children[0].children[0].dividerAfter=updated.children[0].dividerAfter;
 assert.equal(edit.safeParse(role).success,false);
});
test('bounded run size survives exact draft projection and source evidence import',async()=>{
 const update=structuredClone(input),leaf=update.children[0].children[0].children[0].children[0].children[0];
 leaf.richText[0].sizePt=9.96;leaf.richText[1].sizePt=11.96;
 const saved=edit.parse(update),projected=projectVisibleNodes(saved.children)[0].children[0].children[0].children[0].children[0];
 assert.deepEqual(projected.richText,leaf.richText);
 for(const bad of [0,5.99,60.01,'12']){leaf.richText[0].sizePt=bad;assert.equal(edit.safeParse(update).success,false);}
 const {importEvidence,stageImport}=await import('./import-evidence.ts');const source=z.strictObject(importEvidence).parse({format:'latex',rows:[{sourceId:'r',kind:'paragraph',runs:[{text:'A',sizePt:9.96},{text:'B',sizePt:11.96}]}]});
 assert.deepEqual(stageImport(source).children[0].richText,[{text:'A',sizePt:9.96},{text:'B',sizePt:11.96}]);
});
test('reviewed paragraph trailing detail is separate from role dates, styled and template locked',async()=>{
 const {importEvidence,stageImport}=await import('./import-evidence.ts');
 const schema=z.strictObject(importEvidence),row={sourceId:'r',kind:'paragraph',runs:[{text:'Fictional certification in analysis'}],detail:{text:'2022',basis:'separate-right-aligned-cell'}};
 const st=stageImport(schema.parse({format:'pdf',rows:[row]}));
 assert.equal(st.children[0].text,'Fictional certification in analysis');assert.deepEqual(st.children[0].trailingDetail,{text:'2022'});assert.equal(st.children[0].dates,undefined);
 assert.equal(schema.safeParse({format:'pdf',rows:[{...row,kind:'role'}]}).success,false);assert.equal(schema.safeParse({format:'pdf',rows:[{...row,date:{text:'2020–2022',basis:'explicit-field'}}]}).success,false);assert.equal(schema.safeParse({format:'pdf',rows:[{...row,detail:{...row.detail,text:'X'.repeat(161)}}]}).success,false);
 const detail={text:'2022',typography:{font:'Noto Sans',size:9.96,weight:400,italic:true,color:'#000000'}};
 const updated={...input,children:[{...st.children[0],trailingDetail:detail}]};const saved=edit.parse(updated);
 assert.deepEqual(projectVisibleNodes(saved.children)[0].trailingDetail,detail);
 const locked={...updated,lockMode:'template'};const changed=structuredClone(locked);changed.children[0].trailingDetail.typography.size=10;assert.throws(()=>assertResumeEdit(locked,changed),/Template locked/);
 changed.children[0].trailingDetail.typography.size=9.96;changed.children[0].trailingDetail.text='2023';assert.doesNotThrow(()=>assertResumeEdit(locked,changed));
 for(const bad of [{...detail.typography,size:61},{...detail.typography,weight:20},{...detail.typography,color:'red'},{...detail.typography,font:'Unknown Face'}])assert.equal(edit.safeParse({...updated,children:[{...updated.children[0],trailingDetail:{...detail,typography:bad}}]}).success,false);
 const {resolveTrailingDetailTypography}=await import('../packages/domain/trailing-detail.ts');assert.deepEqual(resolveTrailingDetailTypography(undefined),{});assert.deepEqual(resolveTrailingDetailTypography(detail.typography),detail.typography);assert.deepEqual(resolveTrailingDetailTypography({font:'Unknown',size:100,color:'bad',weight:20,italic:false}),{italic:false});
});

test("reviewed fixed linked whitespace survives exact saves and source projection only within confirmed same-target labels",async()=>{
 const {importEvidence,stageImport}=await import("./import-evidence.ts"),href="https://example.test/portfolio",link={href,evidence:"exact-annotation-span"};
 const runs=[{text:"Project",href},{text:" ",href,spacePt:3.3},{text:"portfolio",href}];
 const draft={...input,children:[{id:"r",type:"paragraph",text:"Project portfolio",richText:runs}]};
 assert.deepEqual(projectVisibleNodes(edit.parse(draft).children)[0].richText,runs);
 const schema=z.strictObject(importEvidence),source={format:"pdf",rows:[{sourceId:"r",kind:"paragraph",runs:runs.map(({href,...r})=>({...r,link}))}]};
 assert.deepEqual(stageImport(schema.parse(source)).children[0].richText,runs);
 for(const bad of [{...link,evidence:"ambiguous"},{...link,href:"https://different.test"},undefined]){
 const copy=structuredClone(source);copy.rows[0].runs[0].link=bad;assert.equal(schema.safeParse(copy).success,false);
 }
 const changed=structuredClone(draft);changed.children[0].richText[2].href="https://different.test";assert.equal(edit.safeParse(changed).success,false);
 const locked={...draft,lockMode:"template"},variation=structuredClone(locked);variation.children[0].richText[1].spacePt=4;assert.throws(()=>assertResumeEdit(locked,variation),/Template locked/);
});

test("inline section is projected and template locked without flattening the semantic tree",async()=>{
  const children=[{id:"p",type:"paragraph",text:"Previous paragraph."},
    {id:"s",type:"section",text:"Heading",inlineAfter:"p",typography:{spaceBefore:0},children:[{id:"c",type:"paragraph",text:"Child text."}]}];
  const saved=edit.parse({...input,children});
  assert.equal(saved.children[1].inlineAfter,"p");
  assert.equal(saved.children[1].children[0].text,"Child text.");
  assert.equal(edit.safeParse({...input,children:[children[0],{...children[1],type:"paragraph"}]}).success,false);
  assert.equal(edit.safeParse({...input,children:[children[0],{...children[1],inlineAfter:"s"}]}).success,false);
  assert.equal(edit.safeParse({...input,children:[children[0],{...children[1],typography:{spaceBefore:5}}]}).success,false);
  const {projectVisibleNodes}=await import("./resume-contract.ts");
  assert.equal(projectVisibleNodes(saved.children)[1].inlineAfter,"p");
  const {assertResumeEdit}=await import("../packages/domain/resume-lock.ts");
  const before={...draft,name:"Fictional",folderId:"folder",children:saved.children,lockMode:"template"};
  const altered=structuredClone(before);delete altered.children[1].inlineAfter;
  assert.throws(()=>assertResumeEdit(before,altered),/Template locked/);
  const wording=structuredClone(before);wording.children[1].text="Rewritten heading";
  assert.doesNotThrow(()=>assertResumeEdit(before,wording));
});
