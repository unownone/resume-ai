import { useEffect } from "react";
import type { Dispatch, SetStateAction } from "react";
import { errorText } from "./api-contract.ts";
import type { WorkspaceCall } from "./workspace-actions.ts";
import { draftInput } from "./workspace-content.ts";
import type { DraftInput } from "./workspace-content.ts";
import { afterWorkspaceSave } from "./workspace-state.ts";

type SaveState<Draft extends DraftInput> = {
  pending: Draft | null;
  saving: boolean;
  dragging: boolean;
  saveError: string;
  setPending: Dispatch<SetStateAction<Draft | null>>;
  setSaving: Dispatch<SetStateAction<boolean>>;
  setSaveError: Dispatch<SetStateAction<string>>;
  call: WorkspaceCall;
};

export function useWorkspaceAutosave<Draft extends DraftInput>({
  pending, saving, dragging, saveError, setPending, setSaving, setSaveError, call,
}: SaveState<Draft>) {
  useEffect(() => {
    if (!pending || saving || dragging || saveError) return;
    const timer = setTimeout(async () => {
      setSaving(true);
      try {
        const result = await call("draft_save", draftInput(pending));
        const saved = result.drafts.find((draft) => draft.id === pending.id);
        if (!saved) throw Error("The save response did not contain the draft.");
        setPending((local) => afterWorkspaceSave(local, pending, saved));
      } catch (error) {
        setSaveError(errorText(error));
      } finally {
        setSaving(false);
      }
    }, 450);
    return () => clearTimeout(timer);
    // Workspace bindings can be recreated on renders; only editing state should reset the timer.
  }, [pending, saving, dragging, saveError]);
}
