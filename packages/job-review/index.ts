import type { ResumeDraft, ResumeNode } from "../domain/types.ts";
import { plainInlineText, richTextForNode } from "../domain/rich-text.ts";
import { compareResumeToJob, parseJobDescriptionSections, type ComparedSkill } from "./job-sections.ts";

type Kind = "experience" | "projects" | "skills" | "summary" | "education" | "other";
type Evidence = { blockId: string; text: string; kind: Kind };
export type LocalJobReview = {
  revision: number;
  findings: Array<{
    skill: string;
    expectation: ComparedSkill["expectation"];
    evidenceLevel: "shown" | "mentioned" | "not-visible";
    blockId?: string;
    excerpt?: string;
  }>;
};

function sectionKind(node: ResumeNode): Kind {
  if (node.kind === "experience" || node.kind === "legacy-experience" || /\b(experience|employment|work history)\b/i.test(node.text)) return "experience";
  if (/\bproject(s)?\b/i.test(node.text)) return "projects";
  if (/\b(skills?|technologies|competencies)\b/i.test(node.text)) return "skills";
  if (/\b(summary|profile|objective)\b/i.test(node.text)) return "summary";
  if (/\b(education|certifications?)\b/i.test(node.text)) return "education";
  return "other";
}
function evidenceFrom(nodes: readonly ResumeNode[]): Evidence[] {
  const evidence: Evidence[] = [];
  function visit(node: ResumeNode, kind: Kind) {
    if (node.hidden || node.type === "contact" || node.type === "header") return;
    const next = node.type === "section" ? sectionKind(node) : kind;
    if (["bullet", "paragraph", "entry"].includes(node.type)) {
      const text = plainInlineText(richTextForNode(node)).trim().replace(/\s+/gu, " ").slice(0, 1500);
      if (text) evidence.push({ blockId: node.id, text, kind: next });
    }
    for (const child of node.children ?? []) visit(child, next);
  }
  for (const node of nodes) visit(node, "other");
  return evidence;
}

function parsedDescription(pasted: string) {
  const description = pasted.trim();
  if (!description || description.length > 24_000) throw Error("Paste a job description up to 24,000 characters.");
  return parseJobDescriptionSections(description);
}
export const suggestReviewCriteria = (pasted: string) => parsedDescription(pasted).skills.slice(0, 40);
export function reviewAgainstJob(
  draft: Pick<ResumeDraft, "revision" | "children">,
  pastedDescription: string,
  confirmedSkills: readonly string[],
): LocalJobReview {
  const parsed = parsedDescription(pastedDescription);
  const confirmed = new Set(confirmedSkills.map((name) => name.trim().toLowerCase()));
  const filtered = { ...parsed, skills: parsed.skills.filter(({ name }) => confirmed.has(name.toLowerCase())).slice(0, 40) };
  const evidence = evidenceFrom(draft.children);
  const comparison = compareResumeToJob({
    text: evidence.map((item) => item.text).join("\n"),
    sections: evidence.map((item) => ({
      kind: item.kind,
      text: item.text,
      fragments: [{ kind: "paragraph", text: item.text }],
    })),
  }, filtered);
  return {
    revision: draft.revision,
    findings: comparison.skillProficiency.map(({ name, expectation, source, resumeLine }) => {
      const block = resumeLine && evidence.find(({ text, kind }) => text === resumeLine &&
        (source === "resume_line" ? kind === "experience" || kind === "projects" :
          source === "listed_only" ? kind === "skills" : true));
      return {
        skill: name, expectation,
        evidenceLevel: source === "absent" ? "not-visible" : source === "resume_line" ? "shown" : "mentioned",
        ...(block ? { blockId: block.blockId, excerpt: block.text } : {}),
      };
    }),
  };
}

export function jobReviewEvidenceKey(draft: Pick<ResumeDraft, "id" | "revision" | "children">): string {
  return JSON.stringify([draft.id, draft.revision, evidenceFrom(draft.children)]);
}
