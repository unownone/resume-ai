export type {
  KnowledgeEdge,
  KnowledgeFact,
  KnowledgeGraph,
  ResumeDraft,
  ResumeNode,
} from "../domain/types.ts";

export type GroundingStrength = "strong" | "loose";
export type GroundingOrigin = "manual" | "auto" | "mcp" | "ai" | "import";
export type FactStatus = "verified" | "unverified";
export type FactSourceKind =
  | "manual"
  | "import"
  | "resume_extract"
  | "auto_recreated"
  | "mcp";

export interface FactLink {
  factId: string;
  factRevision?: number;
  strength: GroundingStrength;
  confidence?: number;
  origin?: GroundingOrigin;
  note?: string;
}
