import { layoutPresets } from "../packages/templates/index.ts";
import type { KnowledgeEdge, KnowledgeFact, ResumeDesign, ResumeDraft, ResumeNode, ResumePatch } from "../packages/domain/types.ts";
import type { FactLink } from "../packages/knowledge/types.ts";

export interface Folder { id: string; name: string }
export interface Template { id: string; name: string; design: ResumeDesign }
export type WorkspaceFact = Omit<KnowledgeFact, "source">;
export interface SelectionRequest {
  id: string;
  draftId: string;
  revision: number;
  nodeId: string;
  instruction: string;
  proposal?: ResumePatch;
  reference?: string;
  groundings?: Record<string, FactLink[]>;
}
export type StoredDraft = ResumeDraft<ResumeDesign> & import("../packages/workspace/draft-batch.ts").DraftMetadata & { publishedPdfId?: string | null };
export interface Workspace {
  folders: Folder[];
  templates: Template[];
  drafts: StoredDraft[];
  facts: WorkspaceFact[];
  edges?: KnowledgeEdge[];
  requests: SelectionRequest[];
  installedLayouts?: string[];
}
type SeedRow = [type: ResumeNode["type"], text: string];
type SeedSection = [id: string, title: string, ...rows: SeedRow[]];
const design: ResumeDesign = {
  font: "Instrument Sans",
  size: 13,
  gap: 18,
  margin: 16,
  color: "#006b58",
  align: "left",
  paper: "A4",
};
export const deployedLayoutPresets = layoutPresets;
const basePresets: [string, Partial<ResumeDesign>][] = [
  ["Studio", {}],
  ["Editorial", { font: "Source Serif 4", color: "#863735", align: "center" }],
  ["Compact", { font: "Inter", size: 10, gap: 10, color: "#294773" }],
];
export const presets: Template[] = basePresets
  .map(([name, overrides], i): Template => ({
    id: "preset" + i,
    name,
    design: { ...design, ...overrides },
  }))
  .concat(deployedLayoutPresets);
export function seed(demo: boolean): Workspace {
  const state: Workspace = {
    folders: [{ id: "inbox", name: demo ? "Design roles" : "My resumes" }],
    templates: structuredClone(presets),
    drafts: [],
    facts: [],
    edges: [],
    requests: [],
  };
  if (!demo) return state;
  const sections: SeedSection[] = [
    [
      "header",
      "Sam Rivera",
      ["subtitle", "Product designer"],
      ["contact", "London, UK    /    sam@example.com    /    sam.example.com"],
    ],
    [
      "profile",
      "Profile",
      [
        "paragraph",
        "I design tools for teams who manage complex services. My work combines field research, prototyping and accessible design systems.",
      ],
    ],
    [
      "experience",
      "Experience",
      ["role", "Senior product designer, Alder | 2022 – Present"],
      [
        "bullet",
        "Redesigned the intake flow for a care network, cutting the time needed to register a patient from nine minutes to six.",
      ],
      [
        "bullet",
        "Worked with nurses and engineers to test forms on shared tablets across four clinics.",
      ],
      ["role", "Product designer, Wren | 2019 – 2022"],
      [
        "bullet",
        "Built a shared library of accessible forms and navigation patterns.",
      ],
      [
        "bullet",
        "Partnered with three product teams to replace duplicated components.",
      ],
    ],
    [
      "education",
      "Education",
      ["role", "BA, Interaction Design | 2015 – 2019"],
      ["paragraph", "Northbridge College of Art"],
    ],
    [
      "skills",
      "Skills",
      [
        "paragraph",
        "Service design, usability testing, information architecture, prototyping, design systems, Figma, HTML and CSS.",
      ],
    ],
  ];
  const children: ResumeNode[] = sections.map(([id, text, ...rows]) => ({
    id,
    text,
    type: id === "header" ? "header" : "section",
    children: rows.map(([type, text], i) => ({ id: id + i, type, text })),
  }));
  state.drafts.push({
    id: "alder",
    name: "Alder · Senior designer",
    folderId: "inbox",
    revision: 1,
    children,
    design,
  });
  state.facts.push({
    id: "research",
    revision: 1,
    category: "Research",
    text: "Tested tablet forms with nurses across four clinics.",
  });
  return state;
}
