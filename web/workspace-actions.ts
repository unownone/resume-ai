import type { ResumeChange, ResumeDesign, ResumeDraft, ResumeNode } from "../packages/domain/types.ts";
import { arrayOf, isWorkspaceDraft, isWorkspaceGrant, jsonObject, workspaceData, previewData } from "./api-contract.ts";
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
type Inputs = MutationInputs & {
  draft_verify: Revision & { expected: ResumeNode[] };
  resume_preview: Revision;
  private_pdf_store: Revision & { pdfBase64: string };
  private_pdf_status: Revision;
  private_pdf_get: Revision;
  history: { id: string };
  published_snapshot: { id: string };
  draft_compare: Fork;
  grants: undefined;
  revoke: { id: string };
};
export type PrivatePdfReceipt = { id: string; revision: number; bytes: number };
export type PrivatePdfFile = PrivatePdfReceipt & { pdfBase64: string };
type Results = { [K in keyof MutationInputs]: Workspace } & {
  draft_verify: { id: string; revision: number; matches: boolean; differenceCount: number };
  resume_preview: { draft: ReturnType<typeof previewData> };
  private_pdf_store: PrivatePdfReceipt;
  private_pdf_status: PrivatePdfReceipt | null;
  private_pdf_get: PrivatePdfFile | null;
  history: ResumeDraft[];
  published_snapshot: ResumeDraft | null;
  draft_compare: ResumeChange[];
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
function privateReceipt(value: unknown): PrivatePdfReceipt {
  const row = jsonObject(value);
  if (!row || typeof row.id !== "string" || typeof row.revision !== "number" ||
      !Number.isSafeInteger(row.revision) || row.revision < 1 ||
      typeof row.bytes !== "number" || !Number.isSafeInteger(row.bytes) || row.bytes <= 0) return invalid();
  return {id:row.id, revision:row.revision, bytes:row.bytes};
}
const decoders: { [K in WorkspaceAction]: (value: unknown) => Results[K] } = {
  draft_verify: value => {
    const row = jsonObject(value);
    if (!row || typeof row.id !== "string" || !Number.isSafeInteger(row.revision) || typeof row.revision !== "number" ||
      typeof row.matches !== "boolean" || typeof row.differenceCount !== "number" || !Number.isSafeInteger(row.differenceCount) || row.differenceCount < 0) return invalid();
    return {id:row.id,revision:row.revision,matches:row.matches,differenceCount:row.differenceCount};
  },
  resume_preview: value => ({ draft: previewData(jsonObject(value)?.draft) }),
  private_pdf_store: privateReceipt,
  private_pdf_status: value => value === null ? null : privateReceipt(value),
  private_pdf_get: value => {
    if (value === null) return null;
    const receipt = privateReceipt(value), row = jsonObject(value);
    if (typeof row?.pdfBase64 !== "string") return invalid();
    return {...receipt,pdfBase64:row.pdfBase64};
  },
  folder_save: workspaceData,
  draft_save: workspaceData,
  draft_lock: workspaceData,
  draft_fork: workspaceData,
  template_save: workspaceData,
  fact_save: workspaceData,
  publish: workspaceData,
  restore: workspaceData,
  send_ai: workspaceData,
  review_ai: workspaceData,
  draft_merge: workspaceData,
  remove: workspaceData,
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
