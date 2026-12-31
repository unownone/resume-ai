import type { ResumeChange, ResumeDesign, ResumeDraft, ResumeNode, ResumeNodeType } from "../packages/domain/types.ts";
import type { FactBacklink, FactMatchCandidate, GraphSummary, KnowledgeEdge, KnowledgeFact } from "../packages/knowledge/index.ts";
import type { FactSourceKind, FactStatus } from "../packages/knowledge/types.ts";
import { arrayOf, isWorkspaceDraft, isWorkspaceGrant, jsonObject, workspaceData, previewData } from "./api-contract.ts";
import type { Workspace, WorkspaceGrant } from "./api-contract.ts";

type Revision = { id: string; revision: number };
type Fork = Revision & { sourceId: string; sourceRevision: number };
type Rename = { id?: string; name: string };
type MutationInputs = {
  draft_batch: {action:import("../packages/workspace/draft-batch.ts").DraftBatchAction;targets:{id:string;revision:number}[]};
  folder_save: Rename;
  draft_save: Rename & {
    folderId: string;
    revision?: number;
    children: ResumeNode[];
    photo?: string | null;
    design: Partial<ResumeDesign>;
    autoGround?: boolean;
  };
  draft_lock: Revision & { mode: import("../packages/domain/resume-lock.ts").ResumeLockMode };
  draft_fork: Revision & { name: string };
  template_save: Rename & { design: Partial<ResumeDesign> };
  fact_save: {
    id?: string;
    category: string;
    text: string;
    content?: ResumeNode[];
    status?: FactStatus;
    sourceKind?: FactSourceKind;
    confidence?: number;
    tags?: string[];
    entities?: string[];
    locked?: boolean;
  };
  edge_save: { id?: string; from: string; to: string; type: string; weight?: number; auto?: boolean };
  edge_delete: { id: string };
  fact_verify: { id: string; status: FactStatus; confidence?: number; locked?: boolean };
  fact_merge: { sourceId: string; targetId: string };
  resume_derive: {
    folderId: string;
    name: string;
    factIds: string[];
    baseDraftId?: string;
    design?: Partial<ResumeDesign>;
  };
  publish: Revision & { slug: string | null; pdfBase64?: string };
  restore: Revision & { fromRevision: number };
  send_ai: Revision & { nodeId: string; instruction: string };
  review_ai: { requestId: string; accept: boolean };
  draft_merge: Fork & { blockIds: (string | null)[] };
  remove: { collection: "folders" | "facts" | "templates" | "drafts"; id: string };
};
type Inputs = MutationInputs & {
  draft_verify: Revision & { expected: ResumeNode[] };
  resume_preview: Revision;
  history: { id: string };
  history_metadata: { id: string };
  published_snapshot: { id: string };
  draft_compare: Fork;
  knowledge_graph: { category?: string; status?: FactStatus };
  knowledge_search: { query?: string; category?: string; status?: FactStatus; tag?: string; entity?: string; limit?: number };
  knowledge_match: { text: string; sectionTitle?: string; nodeType?: ResumeNodeType; limit?: number; useAi?: boolean };
  resume_extract_facts: { id: string; revision?: number; markUnverified?: boolean };
  grants: undefined;
  revoke: { id: string };
};
export type KnowledgeSearchHit = {
  id: string;
  category: string;
  text: string;
  status: FactStatus;
  sourceKind: string;
  confidence: number | null;
  tags: string[];
  entities: string[];
  locked: boolean;
  revision: number;
  updatedAt: number;
  score?: number;
  backlinkCount: number;
  staleCount: number;
};
export type KnowledgeGraphPayload = {
  facts: KnowledgeFact[];
  edges: KnowledgeEdge[];
  backlinksByFact: Record<string, FactBacklink[]>;
  summary: GraphSummary;
};
export type KnowledgeMatchPayload = {
  suggestedCategory: string;
  suggestedTags: string[];
  suggestedEntities: string[];
  matches: FactMatchCandidate[];
  tier?: "deterministic" | "workers_ai";
  fallbackReason?: string;
};
export type ResumeExtractPayload = {
  workspace: Workspace;
  createdCount: number;
  linkedCount: number;
  edgeCount: number;
};
export type RevisionTimestamp = { revision: number; savedAt: number };
type Results = { [K in keyof MutationInputs]: Workspace } & {
  draft_verify: { id: string; revision: number; matches: boolean; differenceCount: number };
  resume_preview: { draft: ReturnType<typeof previewData> };
  history: ResumeDraft[];
  history_metadata: RevisionTimestamp[];
  published_snapshot: ResumeDraft | null;
  draft_compare: ResumeChange[];
  knowledge_graph: KnowledgeGraphPayload;
  knowledge_search: { results: KnowledgeSearchHit[]; total: number };
  knowledge_match: KnowledgeMatchPayload;
  resume_extract_facts: ResumeExtractPayload;
  grants: WorkspaceGrant[];
  revoke: { revoked: boolean };
};
export type WorkspaceAction = keyof Inputs;
export type WorkspaceActionInput<K extends WorkspaceAction> = Inputs[K];
export type WorkspaceArgs<K extends WorkspaceAction> = K extends "grants"
  ? [args?: undefined] : [args: WorkspaceActionInput<K>];
export type WorkspaceResult<K extends WorkspaceAction> = Results[K];
export type WorkspaceCall = <K extends WorkspaceAction>(
  key: K, ...args: WorkspaceArgs<K>
) => Promise<WorkspaceResult<K>>;

function invalid(): never {
  throw Error("The server response is invalid.");
}
function isChange(value: unknown): value is ResumeChange {
  const change = jsonObject(value);
  if (!change || typeof change.conflict !== "boolean") return false;
  const values = [change.original, change.local, change.incoming];
  if (change.field === "text") {
    return typeof change.blockId === "string" && values.every((part) => typeof part === "string");
  }
  return change.field === "order" &&
    (change.blockId === null || typeof change.blockId === "string") &&
    values.every((part) => Array.isArray(part) && part.every((id: unknown) => typeof id === "string"));
}
const decoders: { [K in WorkspaceAction]: (value: unknown) => Results[K] } = {
  draft_verify: value => {
    const row = jsonObject(value);
    if (!row || typeof row.id !== "string" || !Number.isSafeInteger(row.revision) || typeof row.revision !== "number" ||
      typeof row.matches !== "boolean" || typeof row.differenceCount !== "number" || !Number.isSafeInteger(row.differenceCount) || row.differenceCount < 0) return invalid();
    return {id:row.id,revision:row.revision,matches:row.matches,differenceCount:row.differenceCount};
  },
  resume_preview: value => ({ draft: previewData(jsonObject(value)?.draft) }),
  folder_save: workspaceData,
  draft_save: workspaceData,
  draft_batch: workspaceData,
  draft_lock: workspaceData,
  draft_fork: workspaceData,
  template_save: workspaceData,
  fact_save: workspaceData,
  edge_save: workspaceData,
  edge_delete: workspaceData,
  fact_verify: workspaceData,
  fact_merge: workspaceData,
  resume_derive: workspaceData,
  publish: workspaceData,
  restore: workspaceData,
  send_ai: workspaceData,
  review_ai: workspaceData,
  draft_merge: workspaceData,
  remove: workspaceData,
  history: (value) => arrayOf(value, isWorkspaceDraft) ? value : invalid(),
  history_metadata: value => {
    if (!Array.isArray(value)) return invalid();
    const revisions = new Set<number>();
    return value.map(entry => {
      const item = jsonObject(entry);
      if (!item || typeof item.revision !== "number" || !Number.isSafeInteger(item.revision) || item.revision < 1 ||
          typeof item.savedAt !== "number" || !Number.isSafeInteger(item.savedAt) || item.savedAt < 0 || item.savedAt > 8.64e15 ||
          revisions.has(item.revision)) return invalid();
      revisions.add(item.revision);
      return { revision: item.revision, savedAt: item.savedAt };
    });
  },
  published_snapshot: (value) => value === null || isWorkspaceDraft(value) ? value : invalid(),
  draft_compare: (value) => arrayOf(value, isChange) ? value : invalid(),
  knowledge_graph: (value) => {
    const row = jsonObject(value);
    if (!row || !Array.isArray(row.facts) || !Array.isArray(row.edges) || !jsonObject(row.backlinksByFact) || !jsonObject(row.summary)) return invalid();
    return row as unknown as KnowledgeGraphPayload;
  },
  knowledge_search: (value) => {
    const row = jsonObject(value);
    if (!row || !Array.isArray(row.results) || typeof row.total !== "number") return invalid();
    return row as unknown as { results: KnowledgeSearchHit[]; total: number };
  },
  knowledge_match: (value) => {
    const row = jsonObject(value);
    if (!row || typeof row.suggestedCategory !== "string" || !Array.isArray(row.matches)) return invalid();
    return row as unknown as KnowledgeMatchPayload;
  },
  resume_extract_facts: (value) => {
    const row = jsonObject(value);
    if (!row || typeof row.createdCount !== "number" || typeof row.linkedCount !== "number" || typeof row.edgeCount !== "number") return invalid();
    return {
      workspace: workspaceData(row.workspace),
      createdCount: row.createdCount,
      linkedCount: row.linkedCount,
      edgeCount: row.edgeCount,
    };
  },
  grants: (value) => {
    const grants = jsonObject(value)?.grants;
    return arrayOf(grants, isWorkspaceGrant) ? grants : invalid();
  },
  revoke: (value) => {
    const revoked = jsonObject(value)?.revoked;
    return typeof revoked === "boolean" ? { revoked } : invalid();
  },
};
export function workspaceResult<K extends WorkspaceAction>(key: K, value: unknown): Results[K] {
  return decoders[key](value);
}
