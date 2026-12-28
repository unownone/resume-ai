import type { EvidenceSpan, ReviewResult } from "../../server/review-engine.ts";

// Narrow, versioned literal mentions. No JD input, profile inference, free-form
// extraction or proficiency claims. Keep the entire cited range for context.
const vocabulary = [
  [
    "accessibility",
    "Accessibility",
    "accessibility|accessible (?:forms|interfaces|websites|components)",
  ],
  ["typescript", "TypeScript", "typescript"],
  ["javascript", "JavaScript", "javascript"],
  ["python", "Python", "python"],
  ["sql", "SQL", "sql"],
  ["figma", "Figma", "figma"],
  ["research", "UX research", "ux research|user research"],
  ["analysis", "Data analysis", "data analysis"],
  ["project-management", "Project management", "project management"],
  ["technical-writing", "Technical writing", "technical writing"],
] as const;
const rules = vocabulary.map(([key, label, terms]) => ({
  id: "skill-v1-" + key,
  label,
  literal: new RegExp(
    "(?<![\\p{L}\\p{N}_+#])(?:" + terms + ")(?![\\p{L}\\p{N}_+#])",
    "iu",
  ),
}));
export type SkillProposal = { id: string; label: string; span: EvidenceSpan };
export function skillProposals(result: ReviewResult): SkillProposal[] {
  if (result.status !== "complete") return [];
  const found = new Map<string, SkillProposal>();
  for (const dimension of result.quality.dimensions) {
    if (
      dimension.state !== "complete" ||
      !dimension.rating ||
      dimension.rating < 1 ||
      dimension.rating > 4
    )
      continue;
    for (const span of dimension.evidence) {
      if (
        span.start < 0 ||
        span.end - span.start !== span.quote.length ||
        /\b(no|not|never|without|lack(?:s|ing)?|unfamiliar)\b/iu.test(
          span.quote,
        )
      )
        continue;
      for (const { id, label, literal } of rules) {
        if (!found.has(id) && literal.test(span.quote))
          found.set(id, { id, label, span });
        if (found.size === 3) return [...found.values()];
      }
    }
  }
  return [...found.values()];
}
