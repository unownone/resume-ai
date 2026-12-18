import type { ResumeDesign, ResumeDraft, ResumeNode } from "../packages/domain/types.ts";

type JsonObject = Record<string, unknown>;
type PreviewDraft = Pick<ResumeDraft, "id" | "revision" | "children" | "photo"> & {
  design: Partial<ResumeDesign>;
};
export type Workspace = {
  version: number;
  drafts: ResumeDraft[];
  folders: JsonObject[];
  facts: JsonObject[];
  templates: JsonObject[];
  requests: JsonObject[];
};
export type Consent = { client_name: string; redirect_uri: string; scope: string };

export function jsonObject(value: unknown): JsonObject | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return;
  return value as JsonObject;
}
function isNode(value: unknown, depth = 0): value is ResumeNode {
  const node = jsonObject(value);
  return !!node && depth <= 12 && typeof node.id === "string" &&
    typeof node.text === "string" && typeof node.type === "string" &&
    ["header", "section", "subtitle", "contact", "paragraph", "experience", "role", "list", "bullet"].includes(node.type) &&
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
  if (!isPreview(value)) throw Error("The resume response is invalid.");
  return value;
}
function isWorkspaceDraft(value: unknown): value is ResumeDraft {
  if (!isPreview(value)) return false;
  const draft = value as PreviewDraft & { name?: unknown; folderId?: unknown };
  const d = draft.design;
  return typeof draft.name === "string" && typeof draft.folderId === "string" &&
    typeof d.size === "number" && typeof d.gap === "number" &&
    typeof d.margin === "number" && typeof d.color === "string" &&
    !!d.font && !!d.align && !!d.paper;
}
function objectList(value: unknown): value is JsonObject[] {
  return Array.isArray(value) && value.every((entry: unknown) => !!jsonObject(entry));
}
export function isWorkspace(value: unknown): value is Workspace {
  const data = jsonObject(value);
  return !!data && typeof data.version === "number" && Number.isSafeInteger(data.version) &&
    Array.isArray(data.drafts) && data.drafts.every((draft: unknown) => isWorkspaceDraft(draft)) &&
    objectList(data.folders) && objectList(data.facts) &&
    objectList(data.templates) && objectList(data.requests);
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
