import { Button, Collapsible, CollapsibleContent, CollapsibleTrigger } from "@unownone/destiny";
import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";
import type { TexProjectIssue } from "../packages/latex/project-import.ts";
import { TransferFinding } from "./TransferUI.tsx";

export type TexIssueGroup = { key:string; category:"fonts"|"layout"; info:boolean; representative:TexProjectIssue; occurrences:TexProjectIssue[] };
/** Group only identical causes, retaining every source occurrence and distinct asset/version. */
export function groupTexIssues(issues:readonly TexProjectIssue[]):TexIssueGroup[] {
  const groups=new Map<string,TexIssueGroup>();
  for(const issue of issues){
    const key=JSON.stringify([issue.kind,issue.message,issue.path??null,issue.fontMatch??null,issue.proposedFallback??null]);
    const existing=groups.get(key);
    if(existing){existing.occurrences.push(issue);continue}
    groups.set(key,{key,category:issue.fontMatch||issue.proposedFallback?"fonts":"layout",info:!!issue.fontMatch&&!issue.proposedFallback&&issue.kind==="unsupported",representative:issue,occurrences:[issue]});
  }
  return [...groups.values()];
}
export function ImportReviewSection({title,detail,children}:{title:string;detail:string;children:ReactNode}){
  return <Collapsible className="import-review-section">
    <CollapsibleTrigger asChild><Button variant="outline" className="import-review-section-trigger"><strong>{title}</strong><span className="import-review-section-meta"><small>{detail}</small><ChevronDown size={16} aria-hidden="true"/></span></Button></CollapsibleTrigger>
    <CollapsibleContent className="import-review-section-content">{children}</CollapsibleContent>
  </Collapsible>;
}
export function TexIssueGroups({groups}:{groups:readonly TexIssueGroup[]}){
  return <>{groups.map(({key,representative:issue,info,occurrences})=><TransferFinding key={key} severity={info?"info":issue.kind==="missing-content"?"blocked":"warning"} title={issue.kind==="missing-content"?"Missing source content":issue.kind==="missing-asset"?"Missing cosmetic asset":info?"Font family detected":"Source limitation"}>
    <p>{issue.message}</p>
    {issue.fontMatch&&<p>Exact library family: {issue.fontMatch}. Review font choice before using it.</p>}
    {issue.proposedFallback&&<p>Proposed fallback: {issue.proposedFallback}. Choose the editable font during review.</p>}
    {occurrences.length===1?<small>{issue.file}:{issue.line}</small>:<Collapsible><CollapsibleTrigger asChild><Button variant="ghost">Inspect {occurrences.length} source occurrences</Button></CollapsibleTrigger><CollapsibleContent><ul>{occurrences.map((item,i)=><li key={i}>{item.file}:{item.line}</li>)}</ul></CollapsibleContent></Collapsible>}
  </TransferFinding>)}</>;
}
