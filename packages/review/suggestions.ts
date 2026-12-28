import type { EvidenceSpan, ReviewResult } from "../../server/review-engine.ts";
import { evidenceKey } from "./evidence-identity.ts";

// IDs version the rule and copy together. Never reuse a dismissal for a
// different recommendation. The result digest and exact range scope each ID.
const rules = new Map([
  ["evidence_and_outcomes", ["v1-impact", "Add a result you can verify, if available."]],
  ["clarity_and_prioritization", ["v1-role", "Lead with your specific contribution."]],
  ["structure_and_coherence", ["v1-structure", "Group related work under one clear heading."]],
  ["internal_consistency_and_completeness", ["v1-consistency", "Check titles and dates against your records."]],
]);
export type Suggestion = { id:string; title:string; dimension:string; span:EvidenceSpan };
export function reviewSuggestions(result: ReviewResult): Suggestion[] {
  if (result.status !== "complete") return [];
  const used = new Set<string>(), output:Suggestion[] = [];
  // Only an anchored, sub-maximal quality rating can justify a prompt.
  // Preserve rubric order as the tie-break and avoid repeating one claim.
  for (const d of [...result.quality.dimensions].sort((a,b)=>(a.rating??4)-(b.rating??4))) {
    const rule=rules.get(d.id);
    if (!rule || d.state!=="complete" || d.rating===undefined || !Number.isInteger(d.rating) ||
        d.rating<0 || d.rating>=4 || d.score!==25*d.rating || used.has(rule[0])) continue;
    const span=d.evidence.find(e=>e.quote.trim() && e.start>=0 && e.end-e.start===e.quote.length && !used.has(evidenceKey(e)));
    if(!span) continue;
    used.add(rule[0]);
    used.add(evidenceKey(span));
    output.push({id:rule[0],title:rule[1],dimension:d.id,span});
    if(output.length===2) break;
  }
  return output;
}
