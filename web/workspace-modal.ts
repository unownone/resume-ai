import type { KnowledgeFact, ResumeChange, ResumeDraft, ResumeDesign, ResumeNode } from "../packages/domain/types.ts";
import type { LearnSample } from "./learn-samples.ts";

export type DeleteCollection = "drafts" | "folders" | "templates" | "facts";
export type DeleteKind = "Delete resume" | "Delete folder" | "Delete template" | "Delete fact";
export type DeleteItem = { id: string; name?: string; category?: string };
type CompareArgs = { id: string; revision: number; sourceId: string; sourceRevision: number };
type NameItem = { id: string; name: string };

export type WorkspaceModal =
  | { kind: "New folder" | "New draft" | "New section" }
  | { kind: "Open sample"; sample: LearnSample }
  | { kind: "Rename folder"; item: NameItem }
  | { kind: "Rename section"; item: Pick<ResumeNode, "id" | "text"> }
  | { kind: "Fork resume" | "Resume settings" | "Publish resume" | "Job review"; draft: ResumeDraft }
  | { kind: "Save template"; item?: { id?: string; name: string; design: Partial<ResumeDesign> } | null }
  | { kind: "Save fact"; text?: string; category?: string; content?: ResumeNode; item?: KnowledgeFact }
  | { kind: "Insert fact"; section: string }
  | { kind: "Restore revision"; item: ResumeDraft; draft: ResumeDraft }
  | { kind: "Revert to published"; draft: ResumeDraft }
  | { kind: "Revoke access"; item: { id: string; client_name: string } }
  | { kind: "Merge changes"; args: CompareArgs; changes: ResumeChange[] }
  | { kind: DeleteKind; collection: DeleteCollection; item: DeleteItem };

type ModalKind = WorkspaceModal["kind"];
type ModalData<K extends ModalKind> =
  Omit<ExtractForKind<WorkspaceModal, K>, "kind">;
type ExtractForKind<T, K> = T extends { kind: infer M } ? K extends M ? T : never : never;
export type ModalArgs<K extends ModalKind> = {} extends ModalData<K>
  ? [data?: ModalData<K>]
  : [data: ModalData<K>];

export const deleteTitles: Record<DeleteCollection, DeleteKind> = {
  drafts: "Delete resume", folders: "Delete folder", templates: "Delete template", facts: "Delete fact",
};

export function formText(data: FormData, key: string): string {
  const value = data.get(key);
  return typeof value === "string" ? value : "";
}

export function selectedMergeIds(data: FormData): Array<string | null> {
  return data.getAll("merge").flatMap((value) => {
    if (typeof value !== "string") return [];
    try {
      const id: unknown = JSON.parse(value);
      return id === null || typeof id === "string" ? [id] : [];
    } catch {
      return [];
    }
  });
}
