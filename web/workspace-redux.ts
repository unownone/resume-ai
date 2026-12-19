import { legacy_createStore as createStore } from "redux";
import type { ResumeDraft } from "../packages/domain/types.ts";
import type { Consent, Workspace, previewData } from "./api-contract.ts";

export type WorkspaceSnapshot =
  | { kind: "workspace"; value: Workspace; version: number }
  | { kind: "preview"; value: ReturnType<typeof previewData>; version: number }
  | { kind: "consent"; value: Consent; version: number };

type Inbox = { owner: string | null; generation: number; snapshot: WorkspaceSnapshot | null };
type InboxAction =
  | { type: "workspace/identity"; owner: string | null; generation: number }
  | { type: "workspace/snapshot"; owner: string; generation: number; snapshot: WorkspaceSnapshot };

const initial: Inbox = { owner: null, generation: 0, snapshot: null };

function sameDraft(a: ResumeDraft, b: ResumeDraft) {
  // Saved revisions are immutable. Publication fields can change independently.
  return a.revision === b.revision && a.name === b.name && a.folderId === b.folderId &&
    a.slug === b.slug && a.publishedRevision === b.publishedRevision;
}
function shareSavedDrafts(previous: Workspace, next: Workspace): Workspace {
  const old = new Map(previous.drafts.map(draft => [draft.id, draft]));
  return { ...next, drafts: next.drafts.map(draft => {
    const before = old.get(draft.id);
    return before && sameDraft(before, draft) ? before : draft;
  }) };
}

function inboxReducer(state: Inbox = initial, action: InboxAction): Inbox {
  switch (action.type) {
    case "workspace/identity":
      return action.generation > state.generation
        ? { owner: action.owner, generation: action.generation, snapshot: null } : state;
    case "workspace/snapshot": {
      if (action.owner !== state.owner || action.generation !== state.generation) return state;
      const before = state.snapshot, next = action.snapshot;
      if (before && before.kind === next.kind && next.version <= before.version) return state;
      const snapshot = before?.kind === "workspace" && next.kind === "workspace"
        ? { ...next, value: shareSavedDrafts(before.value, next.value) } : next;
      return { ...state, snapshot };
    }
    default:
      return state;
  }
}
export function createWorkspaceInbox(owner: string | null = null) {
  return createStore(inboxReducer, { ...initial, owner });
}

type ViewAction<State> = { type: "editor/update"; patch: Partial<State> };
export function createEditorStore<State extends object>(initialState: State) {
  const store = createStore((state: State = initialState, action: ViewAction<State>) => {
    if (action.type !== "editor/update") return state;
    const keys = Object.keys(action.patch) as Array<keyof State>;
    return keys.some(key => !Object.is(state[key], action.patch[key])) ? { ...state, ...action.patch } : state;
  });
  function change<Key extends keyof State>(key: Key, input: State[Key] | ((previous: State[Key]) => State[Key])) {
    const last = store.getState()[key];
    const next = typeof input === "function" ? (input as (previous: State[Key]) => State[Key])(last) : input;
    store.dispatch({ type: "editor/update", patch: Object.assign({} as Partial<State>, { [key]: next }) });
  }
  function patch(next: Partial<State>) { store.dispatch({ type: "editor/update", patch: next }); }
  return { ...store, change, patch };
}
