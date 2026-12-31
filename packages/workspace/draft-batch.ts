import { z } from "zod";
import type { ResumeDraft } from "../domain/types.ts";
export interface DraftMetadata {
  archivedAt?: number;
  archivedFrom?: { id: string; name: string };
  aiTagged?: boolean;
}
export type WorkspaceDraft = ResumeDraft & DraftMetadata;

export const draftBatchSchema = z.strictObject({
  action: z.enum(["archive", "restore", "delete", "tag_ai", "untag_ai"]),
  targets: z
    .array(
      z.strictObject({
        id: z.string().regex(/^[\w-]{1,100}$/),
        revision: z.number().int().positive(),
      }),
    )
    .min(1)
    .max(100),
});
type DraftBatch = z.output<typeof draftBatchSchema>;
export type DraftBatchAction = DraftBatch["action"];
export type DraftBatchTarget = DraftBatch["targets"][number];

// Resolve every anchor against the caller's own workspace before editing any draft.
export function applyDraftBatch<
  T extends WorkspaceDraft & { publishedPdfId?: string | null },
>(
  drafts: readonly T[],
  input: { action: DraftBatchAction; targets: readonly DraftBatchTarget[] },
  folders: readonly { id: string; name: string }[],
): T[] {
  const { action, targets } = draftBatchSchema.parse(input);
  const ids = new Set(targets.map((target) => target.id));
  if (ids.size !== targets.length) throw Error("Duplicate draft selection");
  const heads = new Map(drafts.map((draft) => [draft.id, draft]));
  for (const { id, revision } of targets) {
    const draft = heads.get(id);
    if (!draft) throw Error("Item unavailable");
    if (draft.revision !== revision)
      throw Error("Revision conflict. Reload and compare your changes.");
    if (draft.lockMode && draft.lockMode !== "unlocked")
      throw Error("Draft locked. Unlock it in Resume Settings.");
    if (
      action === "delete" &&
      (draft.slug || draft.publishedRevision || draft.publishedPdfId)
    )
      throw Error("Unpublish first");
  }
  if (action === "delete") return drafts.filter((draft) => !ids.has(draft.id));
  const now = Date.now();
  return drafts.map((draft) => {
    if (!ids.has(draft.id)) return draft;
    const next = { ...draft };
    switch (action) {
      case "archive": {
        if (draft.archivedAt != null) return draft;
        const folder = folders.find((folder) => folder.id === draft.folderId);
        if (!folder) throw Error("Folder unavailable");
        next.archivedAt = now;
        next.archivedFrom = { id: folder.id, name: folder.name };
        break;
      }
      case "restore":
        if (draft.archivedAt == null) return draft;
        delete next.archivedAt;
        delete next.archivedFrom;
        break;
      case "tag_ai":
        if (draft.aiTagged) return draft;
        next.aiTagged = true;
        break;
      case "untag_ai":
        if (!draft.aiTagged) return draft;
        delete next.aiTagged;
        break;
    }
    next.parents = [{ draftId: draft.id, revision: draft.revision }];
    next.revision++;
    return next;
  });
}
