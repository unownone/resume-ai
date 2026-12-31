import { isResumeFont } from "../packages/fonts/catalog.ts";
import type { KnowledgeEdge, ResumeDesign, ResumeDraft, ResumeNode } from "../packages/domain/types.ts";

import type { Folder, WorkspaceFact, Template, SelectionRequest } from "../server/seed.ts";
export type { Folder, WorkspaceFact, Template, SelectionRequest };
export type WorkspaceGrant = {
  id: string;
  client_name: string;
  scope: string;
  created_at: number;
  expires_at: number;
};

type JsonObject = Record<string, unknown>;
type PreviewDraft = Pick<ResumeDraft, "id" | "revision" | "children" | "photo"> & {
  design: Partial<ResumeDesign>;
};
export type Workspace = {
  version: number;
  drafts: import("../packages/workspace/draft-batch.ts").WorkspaceDraft[];
  folders: Folder[];
  facts: WorkspaceFact[];
  edges?: KnowledgeEdge[];
  templates: Template[];
  requests: SelectionRequest[];
};
export type Consent = { client_name: string; redirect_uri: string; scope: string };

export function jsonObject(value: unknown): JsonObject | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return;
  return value as JsonObject;
}
function isNode(value: unknown, depth = 0): value is ResumeNode {
  const node = jsonObject(value);
  return !!node && depth < 32 && typeof node.id === "string" &&
    typeof node.text === "string" && typeof node.type === "string" &&
    ["header", "section", "subtitle", "contact", "paragraph", "experience", "role", "list", "bullet", "entry"].includes(node.type) &&
    (node.children === undefined || Array.isArray(node.children) &&
      node.children.every((child: unknown) => isNode(child, depth + 1)));
}
function isPreview(value: unknown): value is PreviewDraft {
  const draft = jsonObject(value);
  const design = jsonObject(draft?.design);
  return !!draft && typeof draft.id === "string" &&
    typeof draft.revision === "number" && Number.isSafeInteger(draft.revision) &&
    !!design && (draft.photo === undefined || draft.photo === null || typeof draft.photo === "string") &&
    Array.isArray(draft.children) && draft.children.every((node: unknown) => isNode(node));
}
export function previewData(value: unknown): PreviewDraft {
  const raw = jsonObject(value);
  const draft = raw?.design === undefined && raw
    ? { ...raw, design: {} }
    : value;
  if (!isPreview(draft)) throw Error("The resume response is invalid.");
  return draft;
}
export function isWorkspaceDraft(value: unknown): value is ResumeDraft {
  if (!isPreview(value)) return false;
  const draft = value as PreviewDraft & { name?: unknown; folderId?: unknown };
  return typeof draft.name === "string" && typeof draft.folderId === "string";
}
export function arrayOf<T>(value: unknown, check: (entry: unknown) => entry is T): value is T[] {
  return Array.isArray(value) && value.every(check);
}
const integer = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value);
const string = (value: unknown): value is string => typeof value === "string";
function isFolder(value: unknown): value is Folder {
  const item = jsonObject(value);
  return !!item && string(item.id) && string(item.name);
}
function isFact(value: unknown): value is WorkspaceFact {
  const item = jsonObject(value);
  return !!item && string(item.id) && string(item.category) && string(item.text) && integer(item.revision);
}
function isTemplate(value: unknown): value is Template {
  if (!isFolder(value)) return false;
  const design = jsonObject(jsonObject(value)?.design);
  return !!design &&
    isResumeFont(design.font) &&
    [design.size, design.gap, design.margin].every((n) => typeof n === "number" && Number.isFinite(n)) &&
    string(design.color) && (design.align === "left" || design.align === "center") &&
    (design.paper === "A4" || design.paper === "Letter") &&
    (design.layout === undefined || string(design.layout));
}
function isRequest(value: unknown): value is SelectionRequest {
  const item = jsonObject(value);
  if (!item || !string(item.id) || !string(item.draftId) || !string(item.nodeId) ||
      !integer(item.revision) || !string(item.instruction) ||
      (item.reference !== undefined && !string(item.reference))) return false;
  if (item.proposal === undefined) return true;
  const proposal = jsonObject(item.proposal);
  return !!proposal && string(proposal.draftId) && integer(proposal.baseRevision) &&
    string(proposal.nodeId) && Array.isArray(proposal.edits) &&
    proposal.edits.every((entry: unknown) => {
      const edit = jsonObject(entry);
      return !!edit && string(edit.blockId) && string(edit.text) &&
        (edit.richText === undefined || Array.isArray(edit.richText) &&
          edit.richText.every((entry: unknown) => {
            const run = jsonObject(entry);
            return !!run && string(run.text) && (run.href === undefined || string(run.href)) &&
              (run.color===undefined||typeof run.color==="string"&&/^#[0-9a-f]{6}$/iu.test(run.color)) &&
              ["bold", "italic", "underline", "strike"].every((k) =>
                run[k] === undefined || typeof run[k] === "boolean");
          }));
    });
}
export function isWorkspaceGrant(value: unknown): value is WorkspaceGrant {
  const item = jsonObject(value);
  return !!item && string(item.id) && string(item.client_name) && string(item.scope) &&
    integer(item.created_at) && integer(item.expires_at);
}
function isEdge(value: unknown): value is KnowledgeEdge {
  const item = jsonObject(value);
  return !!item && string(item.from) && string(item.to) && string(item.type) &&
    (item.id === undefined || string(item.id)) &&
    (item.weight === undefined || typeof item.weight === "number" && Number.isFinite(item.weight)) &&
    (item.auto === undefined || typeof item.auto === "boolean");
}
export function isWorkspace(value: unknown): value is Workspace {
  const data = jsonObject(value);
  return !!data && typeof data.version === "number" && Number.isSafeInteger(data.version) &&
    arrayOf(data.drafts, isWorkspaceDraft) && arrayOf(data.folders, isFolder) &&
    arrayOf(data.facts, isFact) &&
    (data.edges === undefined || arrayOf(data.edges, isEdge)) &&
    arrayOf(data.templates, isTemplate) && arrayOf(data.requests, isRequest);
}
export function workspaceData(value: unknown): Workspace {
  if (!isWorkspace(value)) throw Error("The workspace response is invalid.");
  return value;
}
export function consentData(value: unknown): Consent {
  const data = jsonObject(value);
  if (!data || typeof data.client_name !== "string" || typeof data.redirect_uri !== "string" || typeof data.scope !== "string")
    throw Error("The connection request is invalid.");
  return { client_name: data.client_name, redirect_uri: data.redirect_uri, scope: data.scope };
}
export function requiredString(value: unknown, key: string): string {
  const field = jsonObject(value)?.[key];
  if (typeof field !== "string") throw Error("The server response is invalid.");
  return field;
}
export function errorText(error: unknown, fallback = "Unable to connect"): string {
  return error instanceof Error ? error.message : fallback;
}
export function failureField(error: unknown, key: string): unknown {
  return jsonObject(error)?.[key];
}

// Hosted review requests carry independently consented private material. Even
// a 401 must not automatically replay a dispatch; status recovery is explicit.
export function reviewRequestPolicy(path:string) {
  const review=path.startsWith("/api/reviews/");
  const dispatch=path==="/api/reviews/start"||path==="/api/reviews/guest/start";
  return {review,allowAuthRefresh:!dispatch};
}
