// Client-only workspace recovery; never persist auth tokens or whole server snapshots.
const prefix = "resume-workspace:v1:";
const sectionKeys = new Set(["Content", "Design", "History"]);
const pageKeys = new Set(["Editor", "Resumes", "Knowledge base", "Templates", "Agent access"]);

function storage(which) {
  try {
    return globalThis[which];
  } catch {
    return undefined;
  }
}

export function readPreference(key) {
  try {
    return storage("localStorage")?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

export function writePreference(key, value) {
  try {
    storage("localStorage")?.setItem(key, value);
  } catch {
    // Incognito, quota policies and some embedded browsers disable storage.
  }
}

export function readWorkspaceSession(owner, backend = storage("sessionStorage")) {
  if (!owner || !backend) return {};
  try {
    const record = JSON.parse(backend.getItem(prefix + owner) ?? "{}");
    return record?.version === 1 ? record : {};
  } catch {
    return {};
  }
}

export function writeWorkspaceSession(owner, { view, draft }, backend = storage("sessionStorage")) {
  if (!owner || !backend) return false;
  try {
    backend.setItem(prefix + owner, JSON.stringify({ version: 1, view, draft }));
    return true;
  } catch {
    return false;
  }
}

export function restoreWorkspaceSession(record, drafts, folders, urlDraftId) {
  const view = record.view ?? {};
  const fromUrl = drafts.find((item) => item.id === urlDraftId);
  const buffered = record.draft;
  const bufferedServer = buffered && drafts.find((item) => item.id === buffered.id);
  const recoverable = bufferedServer && Number.isSafeInteger(buffered.revision) &&
    buffered.revision <= bufferedServer.revision && Array.isArray(buffered.children) &&
    buffered.design && typeof buffered.name === "string" && typeof buffered.folderId === "string"
      ? buffered : null;
  const active = recoverable ? bufferedServer : fromUrl ??
    drafts.find((item) => item.id === view.draftId) ?? drafts[0];
  const same = active && active.id === view.draftId;
  const knownFolder = folders.find((item) => item.id === view.folderId);
  const page = recoverable || fromUrl ? "Editor" : pageKeys.has(view.page) &&
    (view.page !== "Editor" || active) ? view.page : active ? "Editor" : "Resumes";
  const selected = same && typeof view.selected === "string" ? view.selected : undefined;
  return {
    active,
    folderId: page === "Editor" ? active?.folderId : knownFolder?.id ?? folders[0]?.id,
    page,
    tab: same && sectionKeys.has(view.tab) ? view.tab : "Content",
    selected,
    mobilePreview: !!(same && view.mobilePreview),
    pending: recoverable,
    conflict: !!(recoverable && recoverable.revision !== bufferedServer.revision),
  };
}

export function advanceWorkspace(current, next, owner) {
  if (!current || current.owner !== owner) return { owner, value: next };
  return next.version > current.value.version ? { owner, value: next } : current;
}

export function makeWorkspaceRevalidator(load, visible, clock = Date.now) {
  let pending = null;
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

export function afterWorkspaceSave(local, sent, saved) {
  if (!local || local.id !== sent.id) return local;
  if (local === sent) return null;
  // New local edits arrived before the response; carry only our own revision forward.
  return { ...local, revision: saved.revision };
}
