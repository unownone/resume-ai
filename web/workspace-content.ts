import type { ResumeDesign, ResumeDraft, ResumeNode } from "../packages/domain/types.ts";

// Mirrors the wire attributes accepted by draft_save. UI/history metadata
// must not leak out of the editor into the persisted mutation payload.
export type DraftInput = Pick<
  ResumeDraft<ResumeDesign>,
  "id" | "revision" | "name" | "folderId" | "children" | "design" | "photo"
>;

export function draftInput({
  id, revision, name, folderId, children, design, photo,
}: DraftInput): DraftInput {
  return { id, revision, name, folderId, children, design, photo };
}

export function field(type: ResumeNode["type"], text = ""): ResumeNode {
  return { id: crypto.randomUUID(), type, text };
}

export function startContent(): ResumeNode[] {
  return [
    { ...field("header"), children: [field("subtitle"), field("contact")] },
    ...["Profile", "Experience", "Education", "Skills"].map((label, index): ResumeNode => ({
      ...field("section", label),
      ...(index === 1 ? { kind: "experience" } : {}),
      children: index === 1
        ? [{ ...field("experience"), children: [{ ...field("list"), children: [field("bullet")] }] }]
        : [field("paragraph")],
    })),
  ];
}
