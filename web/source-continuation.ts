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
