import {
  Button,
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@unownone/destiny";
import {
  Archive,
  ArchiveRestore,
  Check,
  ListChecks,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { useState } from "react";
import type { WorkspaceDraft as ResumeDraft } from "../packages/workspace/draft-batch.ts";
import type { DraftBatchAction } from "../packages/workspace/draft-batch.ts";
import "./resume-selection.css";

export function selectable(d: ResumeDraft) {
  return !d.lockMode || d.lockMode === "unlocked";
}
export function useResumeSelection() {
  const [selected, setSelected] = useState<ResumeDraft[] | null>(null);
  const [ai, setAI] = useState(false);
  function toggle(d: ResumeDraft) {
    setSelected((prev) =>
      prev?.some((s) => s.id === d.id)
        ? prev.filter((s) => s.id !== d.id)
        : [...(prev ?? []), d],
    );
  }
  function reset() {
    setSelected(null);
    setAI(false);
  }
  return { selected, setSelected, ai, setAI, toggle, reset };
}
export function ResumeSelection({
  selection,
  visible,
  archive,
  busy,
  run,
  hasAI,
}: {
  selection: ReturnType<typeof useResumeSelection>;
  visible: ResumeDraft[];
  archive: boolean;
  busy: boolean;
  run: (action: DraftBatchAction, targets: ResumeDraft[]) => void;
  hasAI: boolean;
}) {
  const { selected, setSelected, ai, setAI } = selection;
  const [confirm, setConfirm] = useState(false);
  const eligible = visible.filter(selectable);
  const n = selected?.length ?? 0;
  const published = selected?.some((d) => d.slug || d.publishedRevision);
  const allAI = selected?.every((d) => d.aiTagged);
  const all = Math.min(eligible.length, 100) === n && n > 0;
  return (
    <div className="resume-tools" role="group" aria-label="Resume actions">
      {!selected ? (
        <>
          {(hasAI || ai) && (
            <Button
              variant={ai ? "secondary" : "ghost"}
              aria-pressed={ai}
              onClick={() => setAI(!ai)}
            >
              <Sparkles />
              AI only
            </Button>
          )}
          <Button
            variant="outline"
            disabled={!eligible.length || busy}
            onClick={() => setSelected([])}
          >
            <ListChecks />
            Select
          </Button>
        </>
      ) : (
        <>
          <span role="status">{n} selected</span>
          <Button
            variant="ghost"
            disabled={busy}
            onClick={() => setSelected(all ? [] : eligible.slice(0, 100))}
          >
            <Check />
            {all
              ? "Clear"
              : eligible.length > 100
                ? "Select first 100"
                : "Select all"}
          </Button>
          <Button
            variant="ghost"
            disabled={busy}
            onClick={() => setSelected(null)}
          >
            <X />
            Cancel
          </Button>
          {n > 0 && (
            <>
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => run(archive ? "restore" : "archive", selected)}
              >
                {archive ? (
                  <>
                    <ArchiveRestore />
                    Restore
                  </>
                ) : (
                  <>
                    <Archive />
                    Archive
                  </>
                )}
              </Button>
              <Button
                variant="ghost"
                disabled={busy}
                onClick={() => run(allAI ? "untag_ai" : "tag_ai", selected)}
              >
                <Sparkles />
                {allAI ? "Remove AI tag" : "Tag as AI"}
              </Button>
              <Button
                variant="ghost"
                className="resume-danger"
                disabled={busy || published}
                onClick={() => setConfirm(true)}
              >
                <Trash2 />
                Delete
              </Button>
              {published && (
                <small>
                  Archiving keeps public links active. Unpublish before
                  deleting.
                </small>
              )}
              <Dialog open={confirm} onOpenChange={setConfirm}>
                <DialogContent aria-describedby="bulk-delete-description">
                  <DialogTitle>
                    Delete {n} {n === 1 ? "resume" : "resumes"} permanently?
                  </DialogTitle>
                  <DialogDescription id="bulk-delete-description">
                    This cannot be undone.
                  </DialogDescription>
                  <ul className="resume-delete-list">
                    {selected.map((d) => (
                      <li key={d.id}>{d.name}</li>
                    ))}
                  </ul>
                  <div className="row wrap">
                    <Button variant="outline" onClick={() => setConfirm(false)}>
                      Cancel
                    </Button>
                    <Button
                      variant="destructive"
                      disabled={busy || published}
                      onClick={() => {
                        setConfirm(false);
                        run("delete", selected);
                      }}
                    >
                      Delete permanently
                    </Button>
                  </div>
                </DialogContent>
              </Dialog>
            </>
          )}
          {eligible.length < visible.length && (
            <small>Unlock locked resumes to select them.</small>
          )}
        </>
      )}
    </div>
  );
}
