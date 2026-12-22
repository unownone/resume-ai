import type {SourceContinuation} from "./source-continuation.ts";
import type { ResumeChange, ResumeDesign, ResumeDraft, ResumeNode } from "../packages/domain/types.ts";
import { arrayOf, isWorkspaceDraft, isWorkspaceGrant, jsonObject, workspaceData } from "./api-contract.ts";
import type { Workspace, WorkspaceGrant } from "./api-contract.ts";

type Revision = { id: string; revision: number };
type Fork = Revision & { sourceId: string; sourceRevision: number };
type Rename = { id?: string; name: string };
type MutationInputs = {
  folder_save: Rename;
  draft_save: Rename & {
    folderId: string;
    revision?: number;
    children: ResumeNode[];
    photo?: string | null;
    design: Partial<ResumeDesign>;
  };
  draft_source_continuation_create: {name:string;folderId:string;design:Partial<ResumeDesign>;expected:ResumeNode[];format:unknown;rows:unknown};
  draft_lock: Revision & { mode: import("../packages/domain/resume-lock.ts").ResumeLockMode };
  draft_fork: Revision & { name: string };
  template_save: Rename & { design: Partial<ResumeDesign> };
  fact_save: { id?: string; category: string; text: string };
  publish: Revision & { slug: string | null; pdfBase64?: string };
  restore: Revision & { fromRevision: number };
  send_ai: Revision & { nodeId: string; instruction: string };
  review_ai: { requestId: string; accept: boolean };
  draft_merge: Fork & { blockIds: (string | null)[] };
  remove: { collection: "folders" | "facts" | "templates" | "drafts"; id: string };
};
export type ImportStage = {
  provenance: Array<{sourceId: string; blockId: string; page?: number}>;
  children: ResumeNode[];
  warnings: Array<{ sourceId: string; blockId: string; page?: number; code: string; runIndex?: number }>;
};
type Inputs = MutationInputs & {
  import_stage: Record<string, unknown>;
  draft_source_continuation_read: Revision;
  draft_verify: Revision & { expected: ResumeNode[] };
  history: { id: string };
  published_snapshot: { id: string };
  draft_compare: Fork;
  grants: undefined;
  revoke: { id: string };
};
type Results = { [K in keyof MutationInputs]: Workspace } & {
  import_stage: ImportStage;
  draft_source_continuation_read: SourceContinuation | null;
  draft_verify: Revision & { matches: boolean };
  history: ResumeDraft[];
  published_snapshot: ResumeDraft | null;
  draft_compare: ResumeChange[];
  grants: WorkspaceGrant[];
  revoke: { revoked: boolean };
};
export type WorkspaceAction = keyof Inputs;
export type WorkspaceActionInput<K extends WorkspaceAction> = Inputs[K];
export type WorkspaceArgs<K extends WorkspaceAction> = K extends "grants"
  ? [args?: undefined]
  : K extends "import_stage" | "draft_source_continuation_read" ? [args: WorkspaceActionInput<K>, signal?: AbortSignal]
  : [args: WorkspaceActionInput<K>];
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
  folder_save: workspaceData,
  draft_save: workspaceData,
  draft_lock: workspaceData,
  draft_source_continuation_create: workspaceData,
  draft_fork: workspaceData,
  template_save: workspaceData,
  fact_save: workspaceData,
  publish: workspaceData,
  restore: workspaceData,
  send_ai: workspaceData,
  review_ai: workspaceData,
  draft_merge: workspaceData,
  remove: workspaceData,
  import_stage: (value) => {
    const data = jsonObject(value);
    if (!data || data.status !== "unverified_candidate" || !Array.isArray(data.children) || !Array.isArray(data.warnings)) return invalid();
    const entries = Array.isArray(data.provenance) && data.provenance.length <= 60 ? data.provenance.map(jsonObject) : [];
    const provenance: ImportStage["provenance"] = [];
    for (const row of entries) {
      if (!row || typeof row.sourceId !== "string" || !row.sourceId || typeof row.blockId !== "string" || !row.blockId ||
          (row.page !== undefined && (typeof row.page !== "number" || !Number.isInteger(row.page) || row.page < 1 || row.page > 1000))) {
        provenance.length = 0;
        break;
      }
      provenance.push({sourceId:row.sourceId,blockId:row.blockId,...(typeof row.page === "number" ? {page:row.page} : {})});
    }
    return {children:data.children as ResumeNode[],warnings:data.warnings as ImportStage["warnings"],provenance};
  },
  draft_source_continuation_read: (value) => {
    if (value === null) return null;
    const data = jsonObject(value);
    if (!data || typeof data.revision !== "number" || !Number.isInteger(data.revision) ||
        typeof data.beforeId !== "string" || typeof data.afterId !== "string") return invalid();
    return {revision:data.revision,beforeId:data.beforeId,afterId:data.afterId};
  },
  draft_verify: (value) => {
    const data = jsonObject(value);
    if (!data || typeof data.id !== "string" || !Number.isInteger(data.revision) || typeof data.matches !== "boolean") return invalid();
    return { id: data.id, revision: data.revision as number, matches: data.matches };
  },
  history: (value) => arrayOf(value, isWorkspaceDraft) ? value : invalid(),
  published_snapshot: (value) => value === null || isWorkspaceDraft(value) ? value : invalid(),
  draft_compare: (value) => arrayOf(value, isChange) ? value : invalid(),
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
