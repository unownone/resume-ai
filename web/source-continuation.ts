export type SourceContinuation = {revision:number;beforeId:string;afterId:string};
type FlowRow = {id:string;type:string;keep:boolean;height:number;before:number;pageBreakBefore?:boolean;fragment?:boolean;continuation?:boolean};
export function withSourceContinuation<T extends FlowRow>(rows:T[], full:number, anchor?:SourceContinuation):T[] {
  if (!anchor || rows.filter(r=>r.id===anchor.beforeId).length!==1 || rows.filter(r=>r.id===anchor.afterId).length!==1) return rows;
  const i=rows.findIndex(r=>r.id===anchor.afterId), prior=rows[i-1], after=rows[i];
  if (!prior || prior.id!==anchor.beforeId || prior.type!=="paragraph" || after.type!=="paragraph" ||
      prior.keep || prior.pageBreakBefore || after.pageBreakBefore || prior.fragment || after.fragment || prior.continuation || after.continuation ||
      !Number.isFinite(prior.height) || !Number.isFinite(after.height) || prior.height<=0 || after.height<=0 ||
      prior.height>full || after.height>full) return rows;
  return rows.map((r,j)=>j===i?{...r,pageBreakBefore:true}:r);
}

/** v1 retains exactly the page-one to page-two transition. Do not add a
 * break if reflow already moved either intact witness past page one. */
export function paginateWithSourceContinuation<T extends FlowRow>(
  rows:T[], full:number, plan:(rows:T[])=>T[][], anchor?:SourceContinuation,
):T[][] {
  const natural=plan(rows);
  if (!anchor) return natural;
  const first=natural[0]??[];
  const i=first.findIndex(row=>row.id===anchor.beforeId);
  if (i<0 || first[i+1]?.id!==anchor.afterId ||
      [first[i],first[i+1]].some(row=>row.fragment||row.continuation)) return natural;
  const decorated=withSourceContinuation(rows,full,anchor);
  if (decorated===rows) return natural;
  const forced=plan(decorated);
  return forced.length<=Math.max(2,natural.length) && forced[1]?.[0]?.id===anchor.afterId &&
      !forced[1][0].fragment && !forced[1][0].continuation ? forced : natural;
}
