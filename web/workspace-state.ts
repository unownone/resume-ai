import type { ResumeDraft } from "../packages/domain/types.ts";

export type WorkspaceTab = "Content" | "Design" | "History";
export type WorkspacePage = "Editor" | "Resumes" | "Knowledge base" | "Templates" | "Agent access";
type SessionStore = Pick<Storage, "getItem" | "setItem">;
type WorkspaceView = {
  page?: WorkspacePage;
  tab?: WorkspaceTab;
  draftId?: string;
  selected?: string;
  folderId?: string;
  mobilePreview?: boolean;
  collapsedGroups?: string[];
  zoom?: number;
  filter?: string;
  paneScroll?: Partial<Record<WorkspaceTab, number>>;
};
export type WorkspaceSession = { view?: WorkspaceView; draft?: unknown };
export type WorkspaceBuffer = { view: WorkspaceView; draft?: ResumeDraft | null };

const stringValue = (value: unknown): string | undefined =>
  typeof value === "string" ? value : undefined;
function recordOf(value: unknown): Record<string, unknown> | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return;
  return value as Record<string, unknown>;
}
function isTab(value: unknown): value is WorkspaceTab {
  return typeof value === "string" && sectionKeys.has(value);
}
function isPage(value: unknown): value is WorkspacePage {
  return typeof value === "string" && pageKeys.has(value);
}
function readView(value: unknown): WorkspaceView | undefined {
  const view = recordOf(value);
  if (!view) return;
  const rawScroll = recordOf(view.paneScroll);
  const paneScroll: WorkspaceView["paneScroll"] = {};
  for (const tab of sectionKeys) {
    const offset = rawScroll?.[tab];
    if (isTab(tab) && typeof offset === "number" && Number.isFinite(offset) && offset >= 0 && offset <= 500_000)
      paneScroll[tab] = offset;
  }
  return {
    page: isPage(view.page) ? view.page : undefined,
    tab: isTab(view.tab) ? view.tab : undefined,
    draftId: stringValue(view.draftId),
    selected: stringValue(view.selected),
    folderId: stringValue(view.folderId),
    mobilePreview: view.mobilePreview === true,
    collapsedGroups: Array.isArray(view.collapsedGroups)
      ? view.collapsedGroups.filter((id): id is string => typeof id === "string" && id.length <= 150).slice(0, 200) : [],
    zoom: typeof view.zoom === "number" && view.zoom >= 0.2 && view.zoom <= 2 ? view.zoom : undefined,
    paneScroll,
    filter: typeof view.filter === "string" ? view.filter.slice(0, 256) : undefined,
  };
}
function isBufferedDraft(value: unknown): value is ResumeDraft {
  const draft = recordOf(value);
  return !!draft && typeof draft.id === "string" &&
    typeof draft.name === "string" && typeof draft.folderId === "string" &&
    typeof draft.revision === "number" && Number.isSafeInteger(draft.revision) &&
    Array.isArray(draft.children) && !!recordOf(draft.design);
}
// Client-only workspace recovery and owner-scoped same-tab SWR cache; never persist auth tokens.
const prefix = "resume-workspace:v1:";
const cachePrefix = "resume-workspace-cache:v1:";
const sectionKeys = new Set(["Content", "Design", "History"]);
const pageKeys = new Set(["Editor", "Resumes", "Knowledge base", "Templates", "Agent access"]);

function storage(which: "localStorage" | "sessionStorage"): Storage | undefined {
  try {
    return globalThis[which];
  } catch {
    return undefined;
  }
}

export function readPreference(key: string): string | null {
  try {
    return storage("localStorage")?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

export function writePreference(key: string, value: string): void {
  try {
    storage("localStorage")?.setItem(key, value);
  } catch {
    // Incognito, quota policies and some embedded browsers disable storage.
  }
}

export function readWorkspaceSession(owner: string | null | undefined, backend: SessionStore | undefined = storage("sessionStorage")): WorkspaceSession {
  if (!owner || !backend) return {};
  try {
    const raw: unknown = JSON.parse(backend.getItem(prefix + owner) ?? "{}");
    const record = recordOf(raw);
    return record?.version === 1 ? { view: readView(record.view), draft: record.draft } : {};
  } catch {
    return {};
  }
}

export function writeWorkspaceSession(
  owner: string | null | undefined,
  { view, draft }: WorkspaceBuffer,
  backend: SessionStore | undefined = storage("sessionStorage"),
): boolean {
  if (!owner || !backend) return false;
  try {
    backend.setItem(prefix + owner, JSON.stringify({ version: 1, view, draft }));
    return true;
  } catch {
    return false;
  }
}

/** Auth-gated same-tab SWR cache. Call only after Firebase verifies owner uid;
 * clear on sign-out, account switch, or 401. Never stores auth tokens. */
export function readWorkspaceCache<T>(
  owner: string | null | undefined,
  validate: (raw: unknown) => T,
  backend: Pick<Storage, "getItem"> | undefined = storage("sessionStorage"),
): T | null {
  if (!owner || !backend) return null;
  try {
    const text = backend.getItem(cachePrefix + owner);
    if (!text) return null;
    const record = recordOf(JSON.parse(text));
    if (record?.version !== 1) return null;
    return validate(record.snapshot);
  } catch {
    return null;
  }
}

export function writeWorkspaceCache(
  owner: string | null | undefined,
  snapshot: unknown,
  backend: Pick<Storage, "setItem"> | undefined = storage("sessionStorage"),
): boolean {
  if (!owner || !backend) return false;
  try {
    backend.setItem(cachePrefix + owner, JSON.stringify({ version: 1, snapshot }));
    return true;
  } catch {
    return false;
  }
}

export function clearWorkspaceCache(
  owner: string | null | undefined,
  backend: Pick<Storage, "removeItem"> | undefined = storage("sessionStorage"),
): void {
  if (!owner || !backend) return;
  try {
    backend.removeItem(cachePrefix + owner);
  } catch {
    // Storage can be disabled.
  }
}

export function restoreWorkspaceSession(
  record: WorkspaceSession,
  drafts: readonly ResumeDraft[],
  folders: readonly { id: string }[],
  urlDraftId?: string | null,
) {
  const view = record.view ?? {};
  const fromUrl = drafts.find((item) => item.id === urlDraftId);
  const buffered = isBufferedDraft(record.draft) ? record.draft : null;
  const bufferedServer = buffered && drafts.find((item) => item.id === buffered.id);
  const recoverable = bufferedServer && buffered.revision <= bufferedServer.revision ? buffered : null;
  const active = recoverable ? bufferedServer : fromUrl ??
    drafts.find((item) => item.id === view.draftId) ?? drafts[0];
  const same = active && active.id === view.draftId;
  const knownFolder = folders.find((item) => item.id === view.folderId);
  const page: WorkspacePage = recoverable || fromUrl ? "Editor" : isPage(view.page) &&
    (view.page !== "Editor" || active) ? view.page : active ? "Editor" : "Resumes";
  const selected = same && typeof view.selected === "string" ? view.selected : undefined;
  return {
    active,
    folderId: page === "Editor" ? active?.folderId : knownFolder?.id ?? folders[0]?.id,
    page,
    tab: same && isTab(view.tab) ? view.tab : "Content",
    selected,
    mobilePreview: !!(same && view.mobilePreview),
    collapsedGroups: same ? view.collapsedGroups ?? [] : [],
    zoom: same ? view.zoom ?? null : null,
    paneScroll: same ? view.paneScroll ?? {} : {},
    filter: page === view.page ? view.filter ?? "" : "",
    pending: recoverable,
    conflict: !!(recoverable && recoverable.revision !== bufferedServer?.revision),
  };
}

export function advanceWorkspace<Snapshot extends { version: number }, Owner>(
  current: { owner: Owner; value: Snapshot } | null,
  next: Snapshot,
  owner: Owner,
) {
  if (!current || current.owner !== owner) return { owner, value: next };
  return next.version > current.value.version ? { owner, value: next } : current;
}

export function makeWorkspaceRevalidator<Value>(
  load: () => Value | PromiseLike<Value>,
  visible: () => boolean,
  clock: () => number = Date.now,
) {
  let pending: Promise<Value> | null = null;
  let last = -Infinity;
  return function request({ initial = false } = {}) {
    if (pending) return pending;
    if (!initial && (!visible() || clock() - last < 1500)) return null;
    pending = Promise.resolve().then(load).finally(() => {
      pending = null;
      last = clock();
    });
    return pending;
  };
}

export function afterWorkspaceSave<Draft extends { id: string; revision: number }>(
  local: Draft | null, sent: Draft, saved: Pick<Draft, "revision">,
): Draft | null {
  if (!local || local.id !== sent.id) return local;
  if (local === sent) return null;
  // New local edits arrived before the response; carry only our own revision forward.
  return { ...local, revision: saved.revision };
}
