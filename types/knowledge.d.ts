import type { FactLink, FactSourceKind, FactStatus } from "../packages/knowledge/types.ts";

declare module "../packages/domain/types.ts" {
  interface ResumeNode {
    grounding?: FactLink[];
  }
  interface KnowledgeFact {
    status?: FactStatus;
    sourceKind?: FactSourceKind;
    confidence?: number;
    tags?: string[];
    entities?: string[];
    locked?: boolean;
    updatedAt?: number;
  }
  interface KnowledgeEdge {
    id?: string;
    weight?: number;
    auto?: boolean;
  }
}
