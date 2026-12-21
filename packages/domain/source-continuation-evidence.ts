import type {ResumeNode} from "./types.ts";
type Entry={blockId:string;page?:number};
export function confirmedSourceContinuation(nodes: readonly ResumeNode[], provenance: readonly Entry[]) {
  let previous=1;
  const cuts:number[]=[];
  for (const [i,item] of provenance.entries()) {
    const p=item.page;
    if (p===undefined || !Number.isInteger(p) || (i===0 && p!==1) || p<previous || p>previous+1) return null;
    if (p!==previous) cuts.push(i);
    previous=p;
  }
  if (cuts.length!==1 || new Set(provenance.map(x=>x.blockId)).size!==provenance.length) return null;
  const beforeId=provenance[cuts[0]-1].blockId,afterId=provenance[cuts[0]].blockId;
  function adjacent(rows: readonly ResumeNode[]):boolean {
    return rows.some((n,i)=>n.id===beforeId && n.type==="paragraph" && !n.hidden &&
      rows[i+1]?.id===afterId && rows[i+1]?.type==="paragraph" && !rows[i+1]?.hidden) ||
      rows.some(n=>!n.hidden&&adjacent(n.children??[]));
  }
  return adjacent(nodes)?{beforeId,afterId}:null;
}
