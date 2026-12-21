import test from "node:test";
import assert from "node:assert/strict";
import { paginate } from "../web/paginate.ts";
type Row={id:string;kind:"heading"|"paragraph"|"bullet";text:string;height:number;before:number;keep?:boolean;hidden?:boolean;pageBreakBefore?:boolean;group:string};
type Context={revision:number;columns:number;geometry:string;selectedIds:string[];rows:Row[];capacity:number};
type Witness={id:string;sourcePage:number};
type Anchor={revision:number;geometry:string;snapshot:string;beforeId:string;afterId:string};
const snapshot=(ctx:Context)=>JSON.stringify([ctx.selectedIds,ctx.rows]);
function accept(witness:Witness[],ctx:Context):Anchor|undefined {
  const r=ctx.rows;
  if(ctx.columns!==1||r.length!==witness.length||witness[0]?.sourcePage!==1||new Set(r.map(x=>x.id)).size!==r.length)return;
  const boundaries=witness.flatMap((x,i)=>{
    if(x.id!==r[i].id || r[i].hidden || !Number.isInteger(x.sourcePage) ||
       (i>0 && (x.sourcePage<witness[i-1].sourcePage || x.sourcePage>witness[i-1].sourcePage+1)))return [-1];
    return i>0&&x.sourcePage>witness[i-1].sourcePage?[i]:[];
  });
  if(boundaries.length!==1||boundaries[0]<1)return;
  const i=boundaries[0],current=r[i],prior=r[i-1];
  if(current.group!==prior.group || current.kind!==prior.kind ||
    !["paragraph","bullet"].includes(current.kind)||prior.keep||prior.pageBreakBefore ||
    current.pageBreakBefore||current.height>ctx.capacity)return;
  return {revision:ctx.revision,geometry:ctx.geometry,snapshot:snapshot(ctx),beforeId:prior.id,afterId:current.id};
}
function projection(ctx:Context,anchor?:Anchor) {
  if(!anchor||ctx.columns!==1||ctx.revision!==anchor.revision||ctx.geometry!==anchor.geometry||
     snapshot(ctx)!==anchor.snapshot)return ctx.rows;
  const i=ctx.rows.findIndex(r=>r.id===anchor.afterId);
  if(i<1||ctx.rows[i-1].id!==anchor.beforeId||ctx.rows[i].height>ctx.capacity)return ctx.rows;
  return ctx.rows.map((r,j)=>j===i?{...r,pageBreakBefore:true}:r);
}
const row=(n:number):Row=>({id:"note-"+n,kind:"paragraph",text:"Project sample "+n,height:10,before:0,group:"active-section"});
const original:Context={revision:1,columns:1,geometry:"A4:6mm:Inter:10pt",selectedIds:["section"],capacity:100,
  rows:[{id:"heading",kind:"heading",text:"Experience",height:10,before:0,group:"active-section",keep:true},row(37),row(38),row(39)]};
const evidence=original.rows.map((r,i)=>({id:r.id,sourcePage:i<2?1:2}));
test("accepted Note 38 anchor starts page two with no duplicate identity or hierarchy mutation",()=>{
  const anchor=accept(evidence,original);
  assert(anchor);
  const result=paginate(projection(original,anchor),original.capacity).map(page=>page.map(row=>row.id));
  assert.deepEqual(result,[["heading","note-37"],["note-38","note-39"]]);
  assert(!original.rows[2].pageBreakBefore);
  const withManual={...original,rows:[...original.rows,{id:"education",kind:"heading" as const,text:"Education",before:0,height:10,group:"education",pageBreakBefore:true}]};
  assert(projection(withManual,anchor).at(-1)?.pageBreakBefore);
});
test("projection safely drops an accepted anchor on hidden, reordered, changed geometry/selection/revision, or oversize",()=>{
  const anchor=accept(evidence,original);
  for(const changed of [
    {...original,revision:2}, {...original,columns:2}, {...original,geometry:"Letter:6mm:Inter:10pt"},
    {...original,selectedIds:["other"]}, {...original,capacity:5},
    {...original,rows:original.rows.map(r=>r.id==="note-37"?{...r,hidden:true}:r)},
    {...original,rows:[original.rows[0],original.rows[2],original.rows[1],original.rows[3]]},
  ]) assert.equal(projection(changed,anchor),changed.rows);
  assert.equal(accept(evidence.map((r,i)=>({...r,sourcePage:i<1?1:2})),original),undefined,"No break between heading and its first content");
});
