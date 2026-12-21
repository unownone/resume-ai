import assert from "node:assert/strict";
import test from "node:test";
import type { ResumeNode } from "../packages/domain/types.ts";
import { stageImport } from "./import-evidence.ts";
import { paginate } from "../web/paginate.ts";
import { acceptKnownSectionBoundaries } from "../web/source-section-break.ts";

// Test-only policy proof: map reviewed source page starts to the existing
// top-level section break. An unrecognized paragraph start remains advisory.
// In production, review acceptance and draft-save revision/lock enforcement
// would remain on their existing paths; import_stage itself stays read-only.

const row=(sourceId:string,kind:"heading"|"paragraph",text:string,page:number)=>({sourceId,kind,page,runs:[{text}]});
const stage=stageImport({format:"pdf",rows:[
  row("heading-a","heading","Experience",1),row("summary","paragraph","Sample from page one.",1),
  row("heading-b","heading","Education",2),row("degree","paragraph","Verified degree.",2),
]});
test("accepts explicitly reviewed complete section transition; shared pager keeps child on the second page", () => {
  const tree=acceptKnownSectionBoundaries(stage.children, stage.children, stage.provenance, 1);
  assert(!stage.children[1].pageBreakBefore);
  assert(tree[1].pageBreakBefore);
  const rows=tree.flatMap(n=>[{text:n.text,height:10,before:0,keep:true,pageBreakBefore:n.pageBreakBefore},
    ...(n.children??[]).map(child=>({text:child.text,height:10,before:0,keep:false,pageBreakBefore:false}))]);
  assert.deepEqual(paginate(rows,100).map(p=>p.map(r=>r.text)),
    [["Experience","Sample from page one."],["Education","Verified degree."]]);
});
test("columns, reordered, hidden, orphan and arbitrary paragraph transition stay on natural flow", () => {
  const unchanged = (tree:ResumeNode[], evidence:typeof stage.provenance, columns=1) =>
    assert.equal(acceptKnownSectionBoundaries(stage.children, tree, evidence,columns),tree);
  unchanged(stage.children,stage.provenance,2);
  unchanged([...stage.children].reverse(),stage.provenance);
  unchanged(stage.children.map((n,i)=>i===1?{...n,hidden:true}:n),stage.provenance);
  for (const pages of [[1,1,1,2],[1,1,2,3],[1,1,3,3],[1,2,1,1]]) {
    const evidence=stage.provenance.map((r,i)=>({...r,page:pages[i]}));
    assert(!acceptKnownSectionBoundaries(stage.children,stage.children,evidence,1)[1].pageBreakBefore);
  }
});
