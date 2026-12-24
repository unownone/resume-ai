import { verifyTree } from "../server/resume-contract.ts";
import { replacementAllowed, clearImportRejection, ImportOutcomeUnknown } from "./import-review.ts";
import { assertResumeEdit, resumeLockModes } from "../packages/domain/resume-lock.ts";
import { LockedTextEditor } from "./LockedTextEditor.tsx";
import {
  NativeDialog,
  Alert,
  AlertDescription,
  Avatar,
  AvatarFallback,
  Badge,
  Button,
  EditorSaveButton,
  Checkbox,
  DestinyPortalProvider,
  AppearancePanel,
  type Appearance,
  Input,
  Label,
  NativeSelect,
  NativeSelectOption,
  Textarea,
  Toggle,
} from "@unownone/destiny";
import type { KnowledgeFact, ResumeDraft, ResumeDesign, ResumeNodeType } from "../packages/domain/types.ts";
import { errorText } from "./api-contract.ts";
import type { Workspace, WorkspaceGrant } from "./api-contract.ts";
import type { WorkspaceCall, WorkspaceAction, WorkspaceActionInput, WorkspaceArgs, WorkspaceResult } from "./workspace-actions.ts";
import { siteRoute, workspacePath } from "./routes.ts";
import type { WorkspacePage, WorkspaceTab } from "./workspace-state.ts";
import { deleteTitles, formText, selectedMergeIds } from "./workspace-modal.ts";
import type { WorkspaceModal, ModalArgs, DeleteCollection, DeleteItem } from "./workspace-modal.ts";
import { copyDraftBody, sameEditableDraft } from "./editor-buffer.ts";
import { WorkspaceContent } from "./WorkspaceContent.tsx";
import { createEditorStore } from "./workspace-redux.ts";
import { preferredScheme } from "./appearance.ts";
import { captureAnalyticsEvent } from "./analytics.ts";
import Logo from "./Logo.tsx";
type WorkspaceProps = {
  state: Workspace;
  call: WorkspaceCall;
  user: { uid: string; name: string | null; email: string | null };
  logout?: () => Promise<void>;
  owner: string | null;
  guest?: {
    save: (draft: ResumeDraft) => void;
    signIn: () => void;
    signInReady: boolean;
    signInPending: boolean;
    signInError?: string;
  };
  legacyHome?: boolean;
  syncWarning?: string;
};
import { blockReference } from "../packages/domain/reference.ts";
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, useCallback, useMemo, useSyncExternalStore } from "react";
import {
  AnimatePresence,
  motion,
  MotionConfig,
  Reorder,
} from "motion/react";
import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  Clipboard,
  Ellipsis,
  FileDown,
  Upload,
  FileText,
  Folder,
  GitFork,
  History,
  Link2,
  Lock,
  LogOut,
  Settings,
  Menu,
  Moon,
  PanelsTopLeft,
  Plus,
  Search,
  Send,
  Sun,
  Trash2,
  Undo2,
  Redo2,
  ExternalLink,
  Unplug,
  X,
} from "lucide-react";
import Preview from "./Preview.tsx";
import WorkspaceDesignPane from "./WorkspaceDesignPane.tsx";
import ResumePdfExport from "./ResumePdfExport.tsx";
import { ResumeExportOptions } from "./ResumeExportOptions.tsx";
import { ResumeImportDialog } from "./ResumeImportDialog.tsx";
import "./app.css";
import {
  afterWorkspaceSave, readPreference, readWorkspaceSession, restoreWorkspaceSession, writePreference,
  writeWorkspaceSession,
} from "./workspace-state.ts";
import {
  isExperienceSection,
} from "../packages/domain/experience.ts";
import {
  serializeInlineMarkdown,
} from "../packages/domain/rich-text.ts";
import {
  allowedEditorChildren,
  nodePath,
  walkNodes,
} from "./editor-tree.ts";

import { draftInput, field, startContent } from "./workspace-content.ts";
import { contentFromFacts, copyFactContent, factContent, factSearchText } from "./knowledge-content.ts";
import { base, defaults, Design, Sample, TemplateBrowser, Thumb } from "./WorkspaceDesign.tsx";
import { Dialog, Icon, spring } from "./WorkspaceUI.tsx";
import { ShellAttribution } from "./Attribution.tsx";
const JobReview = lazy(() => import("./JobReview.tsx"));
const nav = [
  ["Resumes", FileText],
  ["Knowledge base", BookOpen],
  ["Templates", PanelsTopLeft],
  ["Agent access", Unplug],
] as const;
const nodes = (d: Pick<ResumeDraft, "children"> | null | undefined) => walkNodes(d?.children);
const find = (d: ResumeDraft | null | undefined, id: string | undefined) => id ? nodePath(d?.children, id).at(-1) : undefined;
const sectionOf = (d: ResumeDraft | null | undefined, id: string | undefined) => id ? nodePath(d?.children, id)[0] : undefined;
function ResumeLockIcon({ mode }: { mode?: ResumeDraft["lockMode"] }) {
  if (mode !== "template" && mode !== "resume") return null;
  const label = mode === "template" ? "Template locked" : "Resume locked";
  return <span role="img" aria-label={label} title={label}
    style={{ display: "inline-flex", flexShrink: 0, verticalAlign: "middle" }}>
    <Lock size={14} aria-hidden="true" />
  </span>;
}

export default function App(props: WorkspaceProps) {
  return (
    <MotionConfig reducedMotion="user" transition={spring}>
      <Workspace {...props} />
    </MotionConfig>
  );
}
function Workspace({ state, call, user, logout, owner, guest, legacyHome, syncWarning }: WorkspaceProps) {
  const [shell, setShell] = useState<HTMLDivElement | null>(null);
  const { folders, drafts, facts, templates, requests } = state;
  const [entry] = useState(() => siteRoute(location));
  const [restored] = useState(() =>
    restoreWorkspaceSession(
      readWorkspaceSession(owner),
      drafts,
      folders,
      entry.kind === "workspace" ? entry.draft : undefined,
    ),
  );
  const initial = restored.active;
  const [editorStore] = useState(() => createEditorStore({
    draftId: initial?.id,
    folderId: restored.folderId,
    page: (restored.pending || legacyHome && location.pathname === "/" && !location.search ? restored.page :
      entry.kind === "workspace" && (entry.page !== "Editor" || drafts.some((d) => d.id === entry.draft)) ? entry.page : "Resumes") as WorkspacePage,
    tab: restored.tab as WorkspaceTab,
    mobilePreview: restored.mobilePreview,
    selected: find(restored.pending ?? initial, restored.selected)?.id ||
      initial?.children.find((node) => node.text === "Experience")?.id || initial?.children[0]?.id,
    collapsed: restored.collapsedGroups,
    zoom: restored.zoom,
    filter: restored.filter,
    pending: restored.pending,
  }));
  const view = useSyncExternalStore(editorStore.subscribe, editorStore.getState);
  const { draftId, folderId, page, tab, mobilePreview, selected, filter, pending, zoom } = view;
  const setDraftId = (id: typeof draftId) => editorStore.change("draftId", id);
  const setFolderId = (id: typeof folderId) => editorStore.change("folderId", id);
  const setPage = (next: WorkspacePage) => editorStore.change("page", next);
  const setTab = (next: WorkspaceTab) => editorStore.change("tab", next);
  const setMobilePreview = (next: boolean) => editorStore.change("mobilePreview", next);
  const setSelected = (id: typeof selected) => editorStore.change("selected", id);
  const setFilter = (value: string) => editorStore.change("filter", value);
  type Buffer = typeof pending;
  const setPending = useCallback((input: Buffer | ((previous: Buffer) => Buffer)) =>
    editorStore.change("pending", input), [editorStore]);
  const collapsedGroups = useMemo(() => new Set(view.collapsed), [view.collapsed]);
  function setCollapsedGroups(input: Set<string> | ((previous: Set<string>) => Set<string>)) {
    editorStore.change("collapsed", previous => {
      const next = typeof input === "function" ? input(new Set(previous)) : input;
      const ids = [...next];
      return ids.length === previous.length && ids.every((id, i) => id === previous[i]) ? previous : ids;
    });
  }
  const [drawer, setDrawer] = useState(false);
  const [toolbarHost,setToolbarHost]=useState<HTMLDivElement|null>(null);
  const [styleHost,setStyleHost]=useState<HTMLDivElement|null>(null);
  const [importOpen,setImportOpen]=useState(false);
  const [importTarget,setImportTarget]=useState<ResumeDraft|null>(null);
  const [importFolder,setImportFolder]=useState<{id:string;name:string}|null>(null);
  const settings = useRef<HTMLDialogElement>(null);
  const [appearance, setAppearance] = useState<Appearance>(() => {
    const mode = readPreference("resume-theme");
    return {
      mode: mode === "dark" || mode === "light" ? mode : "system",
      scheme: preferredScheme(),
      density: readPreference("resume-density") === "compact" ? "compact" : "comfortable",
    };
  });
  const [systemDark, setSystemDark] = useState(() => matchMedia("(prefers-color-scheme: dark)").matches);
  useEffect(() => {
    const media = matchMedia("(prefers-color-scheme: dark)");
    const sync = () => setSystemDark(media.matches);
    media.addEventListener("change", sync);
    sync();
    return () => media.removeEventListener("change", sync);
  }, []);
  const dark = appearance.mode === "system" ? systemDark : appearance.mode === "dark";
  function changeAppearance(next: Appearance) {
    setAppearance(next);
    writePreference("resume-theme", next.mode);
    writePreference("destiny-scheme", next.scheme);
    writePreference("resume-density", next.density);
  }
  const [modal, setModal] = useState<WorkspaceModal | null>(entry.kind === "workspace" && entry.create ? { kind: "New draft" } : null),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [error, setError] = useState("");
  const [template, setTemplate] = useState<Partial<ResumeDesign>>(base),
    [history, setHistory] = useState<WorkspaceResult<"history"> | null>(null),
    [grants, setGrants] = useState<WorkspaceGrant[] | null>(null);
  const [saving, setSaving] = useState(false),
    [saveError, setSaveError] = useState(
      restored.conflict ? "A newer revision was saved while this tab was away." : "",
    ),
    [dragging, setDragging] = useState(false);
  const [undo, setUndo] = useState<ResumeDraft[]>([]);
  const [redo, setRedo] = useState<ResumeDraft[]>([]);
  const saveLock = useRef(false);
  const current = drafts.find((d) => d.id === draftId);
  const draft = pending || current;
  const lockMode = current?.lockMode ?? "unlocked";
  const fullyLocked = lockMode === "resume";
  const folder = folders.find((f) => f.id === folderId) || folders[0];
  const editor = page === "Editor" && draft;
  const section = sectionOf(draft, selected),
    node = find(draft, selected);
  const library = templates.length ? templates : defaults;
  const items = drafts.filter((d) => d.folderId === folder?.id);
  const matches = (v: string) => v.toLowerCase().includes(filter.toLowerCase());
  const openRequests = requests.filter((r) => r.draftId === draftId);
  const [copied, setCopied] = useState(false);
  const pane = useRef<HTMLDivElement>(null),
    previousEdit = useRef<{ key?: string; time: number }>({ time: 0 }),
    messages = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const dirty = !!pending || saving;
  // Scroll is deliberately kept outside the high-frequency Redux render path.
  // The same-tab recovery snapshot still includes the last offset on each tab.
  const scroll = useRef<Partial<Record<WorkspaceTab, number>>>(restored.paneScroll);
  const activePane = useRef<{ draftId?: string; tab: WorkspaceTab }>({ draftId, tab });
  const persist = useCallback(() => {
    const v = editorStore.getState();
    writeWorkspaceSession(owner, {
      view: { draftId: v.draftId, folderId: v.folderId, page: v.page, tab: v.tab, selected: v.selected,
        mobilePreview: v.mobilePreview, collapsedGroups: v.collapsed, zoom: v.zoom ?? undefined, filter: v.filter, paneScroll: scroll.current },
      draft: v.pending ? draftInput(v.pending) : null,
    });
  }, [editorStore, owner]);
  useLayoutEffect(() => {
    const before = activePane.current;
    if (before.draftId !== draftId) {
      scroll.current = {};
    }
    activePane.current = { draftId, tab };
    if (pane.current) pane.current.scrollTop = scroll.current[tab] ?? 0;
  }, [draftId, tab, Boolean(editor), mobilePreview]);
  useLayoutEffect(() => { persist(); }, [persist, view]);
  useEffect(() => {
    window.addEventListener("pagehide", persist);
    return () => window.removeEventListener("pagehide", persist);
  }, [persist]);
  function rememberScroll(event: React.UIEvent<HTMLDivElement>) {
    if (activePane.current.tab !== tab || activePane.current.draftId !== draftId) return;
    // Session recovery for scroll alone is flushed on navigation or pagehide.
    scroll.current[tab] = Math.max(0, event.currentTarget.scrollTop);
  }
  function toast(s: string) {
    clearTimeout(messages.current);
    setMessage(s);
    messages.current = setTimeout(() => setMessage(""), 3200);
  }
  function show<K extends WorkspaceModal["kind"]>(kind: K, ...[data]: ModalArgs<K>) {
    setError("");
    setModal({ kind, ...data } as WorkspaceModal);
    setDrawer(false);
    setCopied(false);
  }
  function close() {
    if (!busy) {
      setModal(null);
      setError("");
    }
  }
  function go(next: WorkspacePage, id = folder?.id) {
    if (dirty) {
      toast("Save or discard your edits before leaving.");
      return false;
    }
    setDrawer(false);
    editorStore.patch({ page: next, folderId: id, filter: "", mobilePreview: false });
    if (next !== "Editor") {
      const url = workspacePath(next);
      if (location.pathname !== url || location.search) window.history.pushState(null, "", url);
    }
    return true;
  }
  function resetEditHistory() {
    setUndo([]);
    setRedo([]);
    previousEdit.current = { time: 0 };
  }
  function open(d: ResumeDraft | undefined) {
    if (!d) return;
    if (!go("Editor", d.folderId)) return;
    editorStore.patch({ draftId: d.id, tab: "Content", collapsed: [], zoom: null,
      selected: d.children.find((item) => item.text === "Experience")?.id || d.children[0]?.id });
    resetEditHistory();
    const url = workspacePath("Editor", d.id);
    if (location.pathname !== url || location.search) window.history.pushState(null, "", url);
  }
  useEffect(() => {
    const restoreRoute = () => {
      const route = siteRoute(location);
      if (route.kind !== "workspace") return;
      if (dirty) {
        window.history.pushState(null, "", workspacePath(page, draftId));
        toast("Save or discard your edits before leaving.");
        return;
      }
      const target = drafts.find((item) => item.id === route.draft);
      setPage(route.page === "Editor" && !target ? "Resumes" : route.page);
      setDrawer(false);
      setFilter("");
      setMobilePreview(false);
      if (target) {
        if (target.id !== draftId) {
          editorStore.patch({ folderId: target.folderId, draftId: target.id, selected: target.children[0]?.id,
            tab: "Content", collapsed: [], zoom: null });
          resetEditHistory();
        }
      }
      setModal(route.create ? { kind: "New draft" } : null);
    };
    window.addEventListener("popstate", restoreRoute);
    return () => window.removeEventListener("popstate", restoreRoute);
  }, [dirty, page, draftId, drafts]);
  useEffect(() => {
    if (entry.kind !== "workspace" || !entry.draft || !drafts.some((item) => item.id === entry.draft)) return;
    // Only rewrite the old ?draft= route. Explicit paths keep their query
    // options intact across reload instead of changing the boot path.
    if (location.pathname !== "/" && location.pathname !== "/resumes") return;
    const params = new URLSearchParams(location.search);
    if (!params.has("draft")) return;
    params.delete("draft");
    params.delete("revision");
    const query = params.toString();
    window.history.replaceState(null, "", workspacePath("Editor", entry.draft) + (query ? "?" + query : "") + location.hash);
  }, [entry, drafts]);
  function stage(next: ResumeDraft) {
    // Only clear the buffer when its contents match the same base revision.
    // A newer MCP/server revision must not erase the pending-conflict signal.
    setPending(!saveLock.current && current && next.revision === current.revision &&
      sameEditableDraft(next, current) ? null : next);
    setSaveError("");
  }
  function edit(fn: (next: ResumeDraft) => void, key?: string) {
    if (!draft) return;
    const next = structuredClone(draft);
    fn(next);
    try { assertResumeEdit({ ...draft, lockMode }, next); } catch (e) { toast(errorText(e)); return; }
    if (sameEditableDraft(next, draft)) return;
    const prev = previousEdit.current;
    if (!key || prev.key !== key || Date.now() - prev.time > 900)
      setUndo((u) => [...u.slice(-24), draft]);
    previousEdit.current = { key, time: Date.now() };
    setRedo([]);
    stage(next);
  }
  function stepHistory(direction: "undo" | "redo") {
    if (!draft || saveLock.current) return;
    const source = direction === "undo" ? undo : redo;
    const previous = source.at(-1);
    if (!previous || previous.id !== draft.id) return;
    // Only editable content travels through undo/redo; keep the current CAS revision
    // and publishing metadata so a history operation never reverts server state.
    const change = { ...copyDraftBody(draft, previous), name: previous.name, folderId: previous.folderId };
    try { assertResumeEdit({ ...draft, lockMode }, change); } catch (e) { toast(errorText(e)); return; }
    if (direction === "undo") {
      setUndo(source.slice(0, -1));
      setRedo((r) => [...r.slice(-24), draft]);
    } else {
      setRedo(source.slice(0, -1));
      setUndo((u) => [...u.slice(-24), draft]);
    }
    previousEdit.current = { time: 0 };
    stage(change);
  }
  async function saveDraft() {
    if (fullyLocked || !pending || saveLock.current || dragging || busy) return;
    const sent = pending;
    saveLock.current = true;
    setSaving(true);
    setSaveError("");
    previousEdit.current = { time: 0 };
    try {
      const result = await call("draft_save", draftInput(sent));
      const saved = result.drafts.find((item) => item.id === sent.id);
      if (!saved) throw Error("The save response did not contain the draft.");
      setPending((local) => afterWorkspaceSave(local && sameEditableDraft(local, sent) ? sent : local, sent, saved));
      toast(guest ? "Draft kept in this tab." : "Draft saved.");
    } catch (e) {
      setSaveError(errorText(e));
    } finally {
      saveLock.current = false;
      setSaving(false);
    }
  }
  function discard() {
    setPending(null);
    setSaveError("");
    resetEditHistory();
  }
  useEffect(() => {
    if (!editor) return;
    const shortcuts = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || modal) return;
      if (event.key.toLowerCase() === "s") {
        event.preventDefault();
        void saveDraft();
      }
    };
    window.addEventListener("keydown", shortcuts);
    return () => window.removeEventListener("keydown", shortcuts);
  });
  useEffect(() => {
    if (!dirty && (!guest || !drafts.length)) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, Boolean(guest), drafts.length]);
  useEffect(() => {
    setHistory(null);
  }, [draftId]);
  useEffect(() => {
    if (tab !== "History" || !editor || !draftId) return;
    let stale = false;
    call("history", { id: draftId })
      .then((x) => {
        if (!stale) setHistory(x);
      })
      .catch((e) => {
        if (!stale) toast(errorText(e));
      });
    return () => {
      stale = true;
    };
  }, [tab, Boolean(editor), draftId, current?.revision]);
  useEffect(() => {
    if (page !== "Agent access") return;
    let stale = false;
    call("grants")
      .then((x) => {
        if (!stale) setGrants(x);
      })
      .catch((e) => {
        if (!stale) toast(errorText(e));
      });
    return () => {
      stale = true;
    };
  }, [page]);
  useEffect(() => {
    if (!drawer) return;
    const opener = document.querySelector<HTMLElement>(".top .menu");
    const wide = matchMedia("(min-width: 1171px)");
    const close = () => setDrawer(false);
    wide.addEventListener("change", close);
    document.querySelector<HTMLElement>(".rail.visible .phone")?.focus();
    const fn = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !settings.current?.open) close();
    };
    document.addEventListener("keydown", fn);
    return () => {
      document.removeEventListener("keydown", fn);
      wide.removeEventListener("change", close);
      opener?.focus();
    };
  }, [drawer]);
  function select(id: string) {
    setTab("Content");
    setSelected(id);
    const ancestors = nodePath(draft?.children, id).map((node) => node.id);
    setCollapsedGroups((previous) => {
      if (!ancestors.some((key) => previous.has(key))) return previous;
      const next = new Set(previous);
      for (const key of ancestors) next.delete(key);
      return next;
    });
    setMobilePreview(false);
    setTimeout(
      () =>
        document.getElementById("field-" + id)?.scrollIntoView({
          block: "nearest",
          behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
            ? "instant"
            : "smooth",
        }),
      260,
    );
  }
  function move(id: string, delta: number) {
    if (!draft) return;
    const i = draft.children.findIndex((s) => s.id === id),
      j = i + delta;
    if (i < 0 || j < 0 || j >= draft.children.length) return;
    edit((d) => d.children.splice(j, 0, d.children.splice(i, 1)[0]));
    toast("Section moved to position " + (j + 1));
  }
  function addNode(parentId: string | null, type: ResumeNodeType, text = "", fact?: Pick<KnowledgeFact, "id">) {
    const n = field(type, text);
    if (fact) n.factId = fact.id;
    if (isExperienceSection(n)) n.kind = "experience";
    if (["section", "experience", "role", "list"].includes(type)) n.children = [];
    if (type === "list") (n.children ??= []).push(field("bullet"));
    if (type === "experience") {
      (n.children ??= []).push({ ...field("list"), children: [field("bullet")] });
    }
    const parent = parentId && find(draft, parentId);
    if (parentId && (!parent || !allowedEditorChildren(parent).includes(type))) return;
    edit((d) => {
      if (parentId) {
        const p = find(d, parentId);
        if (p) (p.children ??= []).push(n);
      } else d.children.push(n);
    });
    select(n.id);
    const target = type === "list" ? n.children?.[0]?.id ?? n.id : n.id;
    setTimeout(() => document.getElementById("field-" + target)?.focus(), 300);
  }
  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      toast("Copied");
    } catch {
      setError("Select the text and copy it manually.");
    }
  }
  async function act<K extends Exclude<WorkspaceAction, "draft_compare" | "history" | "grants" | "published_snapshot">>(
    tool: K,
    args: WorkspaceActionInput<K>,
    after?: ((result: WorkspaceResult<K>) => void) | null,
    notice = "Saved",
  ) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await call(tool, ...[args] as WorkspaceArgs<K>);
      after?.(result);
      setModal(null);
      if (notice) toast(notice);
    } catch (e) {
      if (modal) setError(errorText(e));
      else toast(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  function loadRevision(snapshot: ResumeDraft) {
    edit((next) => {
      const restored = copyDraftBody(next, snapshot);
      next.children = restored.children;
      next.design = restored.design;
      next.photo = restored.photo;
    });
    setSelected(snapshot.children[0]?.id);
  }
  async function loadPublished(forDraft: ResumeDraft) {
    if (busy || saving) return;
    setBusy(true);
    setError("");
    try {
      const source = await call("published_snapshot", { id: forDraft.id });
      if (!source || source.revision !== forDraft.publishedRevision) {
        throw Error("The published version changed. Close this dialog and refresh before trying again.");
      }
      loadRevision(source);
      setModal(null);
      toast("Published version loaded. Select Save draft to keep it.");
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  async function publishPdf(savedDraft: ResumeDraft, slug: string) {
    if (busy || saveLock.current) return;
    setBusy(true);
    setError("");
    try {
      // Only this explicit public action transmits the rendered PDF.
      // Ordinary Export PDF and Save draft never upload PDF bytes.
      const { resumePdfBlob } = await import("./resume-pdf.tsx");
      const pdf = await resumePdfBlob(savedDraft);
      if (pdf.size > 1_500_000) throw Error("The PDF is too large to publish (1.5 MB limit).");
      if ((await pdf.slice(0, 5).text()) !== "%PDF-") throw Error("The PDF could not be prepared.");
      const bytes = new Uint8Array(await pdf.arrayBuffer());
      let binary = "";
      for (let offset = 0; offset < bytes.length; offset += 0x4000) {
        binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x4000));
      }
      await call("publish", { ...anchor(savedDraft), slug, pdfBase64: btoa(binary) });
      captureAnalyticsEvent("resume_published");
      setModal(null);
      toast("Published at /r/" + slug);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  const anchor = (d: ResumeDraft) => ({ id: d.id, revision: d.revision });
  const modalDraft = modal && "draft" in modal ? modal.draft : draft;
  const createDraft = () => {
    setTemplate(library[0].design);
    show("New draft");
  };
  const remove = (collection: DeleteCollection, item: DeleteItem) =>
    show(deleteTitles[collection], { collection, item });
  function submit(data: FormData) {
    if (!modal) return;
    const name = formText(data, "name");
    const destination = formText(data, "folderId");
    const text = formText(data, "text");
    const category = formText(data, "category");
    const slug = formText(data, "slug");
    switch (modal.kind) {
      case "New folder":
      case "Rename folder": {
        const item = modal.kind === "Rename folder" ? modal.item : undefined;
        return act("folder_save", { id: item?.id, name }, (s) =>
          go("Resumes", item?.id || s.folders.at(-1)?.id),
        );
      }
      case "New draft": {
        const result = data.has("applyFacts") ? contentFromFacts(facts) : { children: startContent(), applied: [] };
        return act(
          "draft_save",
          {
            name,
            folderId: folder?.id,
            children: result.children,
            design: template,
          },
          (s) => {
            captureAnalyticsEvent("resume_created", { source: "blank" });
            open(s.drafts.at(-1));
          },
          result.applied.length ? "Applied: " + result.applied.map(f => f.category + ": " + f.text).join("; ") : "Draft created",
        );
      }
      case "Fork resume":
        if (!modalDraft) return;
        return act(
          "draft_fork",
          { ...anchor(modalDraft), name },
          (s) => open(s.drafts.at(-1)),
          "Private variation created",
        );
      case "Resume settings":
        if (!modalDraft) return;
        return act(
          "draft_save",
          { ...draftInput(modalDraft), name, folderId: destination },
          () => setFolderId(destination),
        );
      case "Save template":
        return act("template_save", { id: modal.item?.id, name, design: template });
      case "Save fact":
        return act("fact_save", { id: modal.item?.id, text, category, ...((modal.content || modal.item?.content) ? { content: [factContent({ ...(modal.content || modal.item!.content!), text })] } : {}) });
      case "Publish resume":
        if (!modalDraft || dirty || !/^[a-z0-9-]{1,60}$/.test(slug)) return;
        return publishPdf(modalDraft, slug);
      case "Revert to published":
        if (!draft || draft.id !== modal.draft.id) return;
        return loadPublished(draft);
      case "Restore revision":
        if (!draft || draft.id !== modal.draft.id) return;
        loadRevision(modal.item);
        close();
        toast("Revision loaded. Select Save draft to keep it.");
        return;
      case "New section":
        addNode(null, "section", name);
        close();
        return;
      case "Rename section": {
        const item = modal.item;
        const label = name.trim();
        if (!label) return setError("Enter a section name.");
        edit((d) => {
          const node = find(d, item.id);
          if (!node) return;
          if (isExperienceSection(node) && node.kind !== "experience") {
            node.kind = node.children?.some((child) => child.type !== "experience")
              ? "legacy-experience"
              : "experience";
          }
          node.text = label;
          delete node.richText;
        }, item.id);
        close();
        return;
      }
      case "Merge changes":
        return act(
          "draft_merge",
          { ...modal.args, blockIds: selectedMergeIds(data) },
          () => setTab("Content"),
          "Merged selected changes",
        );
      case "Revoke access": {
        const item = modal.item;
        return act(
          "revoke",
          { id: item.id },
          () => setGrants((gs) => gs?.filter((g) => g.id !== item.id) ?? null),
          "Access revoked",
        );
      }
      default:
        if ("collection" in modal)
          return act(
            "remove",
            { collection: modal.collection, id: modal.item.id },
            (s) => {
              if (modal.collection === "folders")
                go("Resumes", s.folders[0]?.id);
              if (modal.collection === "drafts" && modal.item.id === draftId) {
                setDraftId(undefined);
                go("Resumes");
              }
            },
            "Removed",
          );
    }
  }
  function renderDialog() {
    const currentModal = modal;
    if (!currentModal) return;
    const { kind } = modal,
      d = modalDraft;
    const nameInput = (value = "", placeholder = "") => (
      <Label>
        Name
        <Input
          name="name"
          required
          maxLength={150}
          data-focus
          defaultValue={value}
          placeholder={placeholder}
        />
      </Label>
    );
    const save = (label = "Save") => (
      <Button variant="default" className="primary" type="submit" disabled={busy}>{label}</Button>
    );
    function contents() {
      if (currentModal && "collection" in currentModal)
        return (
          <>
            <p>
              Delete {currentModal.item.name || currentModal.item.category}? This cannot be undone.
              {currentModal.collection === "facts"
                ? " Text already copied into resumes will stay in place."
                : ""}
            </p>
            <Button variant="destructive" type="submit">Confirm deletion</Button>
          </>
        );
      switch (kind) {
        case "New folder":
        case "Rename folder": {
          const item = modal.kind === "Rename folder" ? modal.item : undefined;
          return (
            <>
              {nameInput(item?.name, "Design roles")}
              {item && (
                <Button
                  variant="ghost"
                  type="button"
                  className="danger"
                  disabled={items.length > 0}
                  onClick={() => remove("folders", item)}
                >
                  Delete empty folder
                </Button>
              )}
              {save(item ? "Rename" : "Create folder")}
            </>
          );
        }
        case "New draft":
          return (
            <>
              {nameInput("", "Resume name")}
              <strong>Choose a template</strong>
              <TemplateBrowser
                library={library}
                value={template}
                change={setTemplate}
              />
              {facts.length > 0 && <Label className="row"><Checkbox name="applyFacts" defaultChecked /> Apply matching saved knowledge to this draft</Label>}
              {facts.length > 0 && <details><summary>Knowledge available for this draft ({contentFromFacts(facts).applied.length})</summary><ul>{contentFromFacts(facts).applied.map(f => <li key={f.id}><strong>{f.category}</strong>: {f.text}</li>)}</ul><small>Only entries that match a section are applied. Other entries remain in your knowledge base.</small></details>}
              {save("Create draft")}
            </>
          );
        case "Fork resume":
          if (!d) return;
          return (
            <>
              <p>
                Start with a private copy of {d.name} at revision {d.revision}.
                Future changes stay separate.
              </p>
              {nameInput(d.name + " copy")}
              {save("Fork resume")}
            </>
          );
        case "New section":
          return (
            <>
              {nameInput("", "Projects")}
              {save("Add section")}
            </>
          );
        case "Rename section":
          return (
            <>
              {nameInput(modal.item.text, "Work experience")}
              {save("Rename section")}
            </>
          );
        case "Job review": {
          const currentDraft = draft?.id === d?.id ? draft : d;
          if (!currentDraft) return;
          return <Suspense fallback={<p role="status">Opening job review…</p>}>
            <JobReview draft={currentDraft} selectBlock={(id) => {
              close();
              select(id);
              setTimeout(() => document.getElementById("field-" + id)?.focus({ preventScroll: true }), 270);
            }} />
          </Suspense>;
        }
        case "Resume settings": {
          if (!d) return;
          const saved = drafts.find(item => item.id === d.id) ?? d;
          const mode = saved.lockMode ?? "unlocked";
          return (
            <>
              {!guest && <div className="stack" aria-label="Resume lock">
                <strong>Resume lock</strong>
                <small>{mode === "resume" ? "Read and export only." :
                  mode === "template" ? "Text and dates only. Structure and styling stay fixed." : "Edits are allowed."}</small>
                <div className="row wrap">{resumeLockModes.map(option =>
                  <Button key={option} type="button" variant={mode === option ? "default" : "outline"}
                    disabled={mode === option || (dirty && saved.id === draftId) || busy}
                    onClick={() => void act("draft_lock", { ...anchor(saved), mode: option }, () => resetEditHistory(),
                      option === "unlocked" ? "Resume unlocked" : option === "template" ? "Template locked" : "Resume locked")}>
                    {option === "unlocked" ? "Unlock" : option === "template" ? "Lock template" : "Lock resume"}
                  </Button>)}</div>
              </div>}
              {mode === "unlocked" && <>{nameInput(d.name)}
              <Label>
                Folder
                <NativeSelect name="folderId" defaultValue={d.folderId}>
                  {folders.map((f) => (
                    <NativeSelectOption key={f.id} value={f.id}>
                      {f.name}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </Label>
              {save()}</>}
              <Button variant="ghost" type="button" className="link"
                onClick={() => show("Job review", { draft: d })}>
                Review against a job…
              </Button>
              <Button
                variant="outline"
                type="button"
                className="line"
                disabled={mode === "resume"}
                onClick={() => {
                  if (guest) { close(); guest.save(d); }
                  else show("Publish resume", { draft: d });
                }}
              >
                {guest ? "Save to account before publishing" : d.slug ? "Manage public link" : "Publish resume"}
              </Button>
              <Button
                variant="ghost"
                type="button"
                className="danger"
                disabled={!!d.slug || mode !== "unlocked"}
                onClick={() => remove("drafts", d)}
              >
                {d.slug ? "Unpublish before deleting" : "Delete resume"}
              </Button>
            </>
          );
        }
        case "Save template":
          return (
            <>
              {nameInput(modal.item?.name, "Template name")}
              <Design
                value={template}
                change={(patch) => setTemplate({ ...template, ...patch })}
              />
              {save("Save template")}
            </>
          );
        case "Save fact":
          return (
            <>
              <Label>
                Category
                <Input
                  name="category"
                  data-focus
                  required
                  defaultValue={modal.item?.category || modal.category}
                  placeholder="Research"
                />
              </Label>
              <Label>
                Fact or story
                <Textarea
                  name="text"
                  rows={5}
                  required
                  defaultValue={modal.item?.text || modal.text}
                />
              </Label>
              <small>
                Private to your workspace. Existing resume text stays unchanged.
              </small>
              {save("Save fact")}
            </>
          );
        case "Insert fact":
          return (
            <>
              {facts.length === 0 && <p>No saved facts yet.</p>}
              {facts.map((f) => (
                <Button
                  variant="outline"
                  type="button"
                  className="fact-option line"
                  key={f.id}
                  disabled={!!f.content && !allowedEditorChildren(find(draft, modal.section)!).includes(f.content.type)}
                  title={f.content && !allowedEditorChildren(find(draft, modal.section)!).includes(f.content.type) ? "This block does not fit in this section" : undefined}
                  onClick={() => {
                    const parent = find(draft, modal.section);
                    if (f.content && parent && allowedEditorChildren(parent).includes(f.content.type)) {
                      const node = copyFactContent(f.content, f.id);
                      edit(d => { const target = find(d, modal.section); if (target) (target.children ??= []).push(node); });
                      select(node.id);
                    } else {
                      addNode(modal.section, "bullet", f.text, f);
                    }
                    close();
                  }}
                >
                  <strong>{f.category}</strong>
                  {f.text}
                </Button>
              ))}
              <Button
                variant="link"
                type="button"
                className="link"
                onClick={() => show("Save fact")}
              >
                New fact
              </Button>
            </>
          );
        case "Publish resume":
          if (!d) return;
          return (
            <>
              <p>
                Anyone with the link can view {d.name} at revision {d.revision}.
                The PDF for this saved revision will also be public. Future edits stay private until you republish.
              </p>
              <a
                target="_blank"
                rel="noreferrer"
                href={workspacePath("Editor", d.id) + "/revisions/" + d.revision}
              >
                Review the exact revision
              </a>
              <Label>
                Public path · /r/
                <Input
                  data-focus
                  name="slug"
                  pattern="[a-z0-9\-]{1,60}"
                  required
                  defaultValue={
                    d.slug ||
                    d.name
                      .toLowerCase()
                      .replace(/[^a-z0-9]+/g, "-")
                      .slice(0, 60)
                  }
                />
              </Label>
              {d.slug && (
                <div className="row between">
                  <a href={"/r/" + d.slug} target="_blank" rel="noreferrer">
                    Open public resume · Rev {d.publishedRevision}
                  </a>
                  <Button
                    variant="link"
                    type="button"
                    className="link"
                    onClick={() => copy(location.origin + "/r/" + d.slug)}
                  >
                    {copied ? "Copied" : "Copy link"}
                  </Button>
                </div>
              )}
              {save(busy ? "Preparing public PDF…" : d.slug ? "Replace public version" : "Publish publicly")}
              {d.slug && (
                <Button
                  variant="ghost"
                  type="button"
                  className="danger"
                  onClick={() =>
                    act(
                      "publish",
                      { ...anchor(d), slug: null },
                      null,
                      "Public link revoked",
                    )
                  }
                >
                  Unpublish
                </Button>
              )}
            </>
          );
        case "Revert to published":
          return (
            <>
              <p>Load the content, design and portrait from published revision {modal.draft.publishedRevision} into the editor?</p>
              <small>This replaces the working copy, but won’t change the saved draft or public link until you take another action. You can undo it.</small>
              {save(busy ? "Loading published version…" : "Load published version")}
            </>
          );
        case "Restore revision":
          return (
            <>
              <p>
                Load revision {modal.item.revision} into the editor? Select Save draft afterward to save it as a new revision.
              </p>
              <div className="snippet">
                {nodes(modal.item).map((n) => (
                  <p key={n.id}>{n.text}</p>
                ))}
              </div>
              {save("Load revision")}
            </>
          );
        case "Revoke access":
          return (
            <>
              <p>
                Disconnect {modal.item.client_name}? This stops future access through
                this grant.
              </p>
              {save("Revoke access")}
            </>
          );
        case "Merge changes":
          return (
            <>
              {!modal.changes.length ? (
                <p>No incoming changes.</p>
              ) : (
                <>
                  {modal.changes.map((c, i) => (
                    <Label className="snippet" key={i}>
                      <span className="row">
                        <Checkbox
                          name="merge"
                          value={JSON.stringify(c.blockId)}
                          disabled={c.conflict}
                        />
                        {c.conflict
                          ? "Conflict · resolve manually"
                          : c.field === "order"
                            ? "Reorder blocks"
                            : c.local === c.incoming && (c.localRichText || c.incomingRichText)
                              ? "Update formatting"
                              : "Replace text"}
                      </span>
                      <del>{c.field === "text" && c.localRichText ? serializeInlineMarkdown(c.localRichText) : String(c.local)}</del>
                      <ins>{c.field === "text" && c.incomingRichText ? serializeInlineMarkdown(c.incomingRichText) : String(c.incoming)}</ins>
                    </Label>
                  ))}
                  {save("Merge selected blocks")}
                </>
              )}
            </>
          );
      }
    }
    return (
      <Dialog
        key={kind}
        title={kind === "Job review" ? "Review against a job" : kind}
        busy={busy}
        onSubmit={submit}
        close={close}
      >
        {contents()}
        {error && (
          <Alert variant="destructive"><AlertDescription>
            {error}
          </AlertDescription></Alert>
        )}
      </Dialog>
    );
  }
  async function copyBlock(id: string) {
    if (guest) { toast("Save the draft to your account before sharing a block ID."); return; }
    if (dirty) {
      toast("Save your edits before copying this block reference.");
      return;
    }
    if (!draft) return;
    const value = blockReference(draft, id);
    try {
      await navigator.clipboard.writeText(value);
      toast("Block ID copied · Paste into your connected agent");
    } catch {
      window.prompt("Copy this resume block ID", value);
    }
  }
  function content() {
    if (!draft) return null;
    if (fullyLocked) return <p>Resume locked. You can still read the preview or export a PDF.</p>;
    if (lockMode === "template") return <LockedTextEditor draft={draft} edit={edit} />;
    return (
      <DestinyPortalProvider value={shell??undefined}><WorkspaceContent
        draft={draft} section={section} selected={selected} dirty={dirty}
        toolbarHost={toolbarHost} styleHost={styleHost} mobilePreview={mobilePreview}
        collapsedGroups={collapsedGroups} setCollapsedGroups={setCollapsedGroups}
        setSelected={(id) => setSelected(id ?? undefined)} setDragging={setDragging} show={show}
        edit={edit} move={move} addNode={addNode} copyBlock={copyBlock} toast={toast}
      /></DestinyPortalProvider>
    );
  }
  function historyPane(draft: ResumeDraft) {
    return (
      <>
        {draft.origin && (
          <small>
            Forked from{" "}
            {drafts.find((d) => d.id === draft.origin?.draftId)?.name ||
              "another draft"}{" "}
            at revision {draft.origin.revision}
          </small>
        )}
        {openRequests.map((r) => (
          <div className="snippet stack" key={r.id}>
            <strong>
              {r.proposal ? "Review suggestion" : "Waiting for your agent"}
            </strong>
            <p>{r.instruction}</p>
            <small>Selection {r.id}</small>
            {r.proposal?.edits.map((e) => (
              <div key={e.blockId}>
                <del>{find(draft, e.blockId)?.text}</del>
                <ins>{e.text}</ins>
              </div>
            ))}
            <div className="row">
              {[false, true].map((accept) =>
                !accept || r.proposal ? (
                  <Button
                    variant={accept ? "default" : "outline"}
                    key={String(accept)}
                    disabled={busy || dirty}
                    className={accept ? "primary" : "line"}
                    onClick={() =>
                      act("review_ai", { accept, requestId: r.id })
                    }
                  >
                    {accept
                      ? "Apply change"
                      : r.proposal
                        ? "Reject"
                        : "Cancel request"}
                  </Button>
                ) : null,
              )}
            </div>
          </div>
        ))}
        {drafts
          .filter((d) => d.origin?.draftId === draft.id)
          .map((source) => (
            <Button
              variant="outline"
              className="line"
              key={source.id}
              disabled={dirty}
              onClick={async () => {
                const args = {
                  ...anchor(draft),
                  sourceId: source.id,
                  sourceRevision: source.revision,
                };
                try {
                  const changes = await call("draft_compare", args);
                  show("Merge changes", { changes, args });
                } catch (e) {
                  toast(e instanceof Error ? e.message : String(e));
                }
              }}
            >
              <GitFork size={15} />
              <span className="truncate">Compare {source.name}</span>
            </Button>
          ))}
        {draft.slug && draft.publishedRevision != null && (
          <div className="snippet stack">
            <strong>Published · Rev {draft.publishedRevision}</strong>
            <div className="row wrap">
              <Button asChild variant="outline" className="line"><a href={"/r/" + draft.slug} target="_blank" rel="noreferrer"><ExternalLink size={15} /> Open public link</a></Button>
              <Button variant="outline" className="line" onClick={() => copy(location.origin + "/r/" + draft.slug)}><Clipboard size={15} /> Copy link</Button>
            </div>
            <Button variant="link" className="link" disabled={busy || saving}
              onClick={() => show("Revert to published", { draft })}>Revert to published version</Button>
          </div>
        )}
        <h3>Revision {draft.revision} · Saved</h3>
        {!history ? (
          <small>Loading history…</small>
        ) : history.length === 0 ? (
          <small>Earlier versions will appear here after you edit.</small>
        ) : (
          history.map((item) => (
            <div className="row between" key={item.revision}>
              Revision {item.revision}
              <Button
                variant="link"
                className="link"
                disabled={dirty}
                onClick={() => show("Restore revision", { item, draft })}
              >
                Review & restore
              </Button>
            </div>
          ))
        )}
      </>
    );
  }
  const sidebar = (
    <aside
      aria-label="Workspace"
      className={"rail " + (drawer ? "visible" : "")}
    >
      <div className="row between">
        <h3>Workspace</h3>
        <Icon
          icon={X}
          label="Close navigation"
          className="phone icon"
          onClick={() => setDrawer(false)}
        />
      </div>
      {nav.map(([name, Glyph]) => {
        const active = page === name || (editor && name === "Resumes");
        return (
          <Button
            variant="ghost"
            key={name}
            aria-current={active ? "page" : undefined}
            className={active ? "current" : ""}
            onClick={() => go(name)}
          >
            {active && <motion.span className="active-bg" layoutId="nav" />}
            <Glyph size={17} />
            <span>{name}</span>
          </Button>
        );
      })}
      <div className="row between rail-title">
        <strong>Folders</strong>
        <Icon
          icon={Plus}
          label="New folder"
          onClick={() => show("New folder")}
        />
      </div>
      {folders.map((f) => (
        <Button
          variant="ghost"
          key={f.id}
          className={f.id === folder?.id ? "current" : ""}
          onClick={() => go("Resumes", f.id)}
        >
          {f.id === folder?.id && (
            <motion.span layoutId="folder" className="active-bg" />
          )}
          <Folder size={15} />
          <span className="truncate grow">{f.name}</span>
          <small>{drafts.filter((d) => d.folderId === f.id).length}</small>
        </Button>
      ))}
      <div className="grow" style={{ minHeight: 35 }} />
      <Button variant="ghost" aria-haspopup="dialog" onClick={() => settings.current?.showModal()}>
        <Settings size={16} /> Settings
      </Button>
      <div className="row identity">
        <Avatar aria-hidden="true">
          <AvatarFallback className="avatar">
            {(user.name || user.email || "Me").slice(0, 2).toUpperCase()}
          </AvatarFallback>
        </Avatar>
        <span className="grow truncate">
          {user.name || user.email || "Workspace"}
        </span>
        {guest && <Button variant="ghost" size="sm" type="button"
          disabled={!guest.signInReady || guest.signInPending}
          onClick={guest.signIn}>{guest.signInPending ? "Signing in…" : "Sign in"}</Button>}
        {logout && (
          <Icon
            icon={LogOut}
            label="Sign out"
            disabled={dirty}
            onClick={logout}
          />
        )}
      </div>
    </aside>
  );
  function manager() {
    const resumes = page === "Resumes" || page === "Editor",
      knowledge = page === "Knowledge base";
    const visible = items.filter((d) => matches(d.name));
    const endpoint = location.origin + "/mcp";
    return (
      <motion.main
        key={page + folder?.id}
        className="manage"
        inert={drawer}
        initial={false}
      >
        <div className="row wrap between manager-heading">
          <div className="grow">
            <h1>{resumes ? folder?.name || "Resumes" : page}</h1>
            {resumes && (
              <p className="muted">
                {guest ? "No account needed. Drafts stay in this tab until you save to your account." : <>
                {items.length} {items.length === 1 ? "resume" : "resumes"} ·{" "}
                {items.filter((d) => d.slug).length} published</>}
              </p>
            )}
          </div>
          {resumes && (
            <>
              {folder && <Button variant="outline" disabled={dirty||busy||saving} onClick={()=>{setImportFolder({id:folder.id,name:folder.name});setImportTarget(null);setImportOpen(true);}}><Upload size={16}/>Import resume</Button>}
              {folder && (
                <Button
                  variant="outline"
                  className="line"
                  onClick={() => show("Rename folder", { item: folder })}
                >
                  Folder settings
                </Button>
              )}
              <Button
                variant="default"
                className="primary"
                onClick={folder ? createDraft : () => show("New folder")}
              >
                <Plus size={16} />
                {folder ? "New draft" : "New folder"}
              </Button>
            </>
          )}
          {knowledge && (
            <Button variant="default" className="primary" onClick={() => show("Save fact")}>
              <Plus size={16} />
              New fact
            </Button>
          )}
          {page === "Templates" && (
            <Button
              variant="default"
              className="primary"
              onClick={() => {
                setTemplate(base);
                show("Save template");
              }}
            >
              New template
            </Button>
          )}
        </div>
        {(resumes || knowledge) && (
          <Label className="search">
            <Search size={18} />
            <Input
              type="search"
              aria-label="Search"
              placeholder={
                resumes ? "Search this folder" : "Search facts and categories"
              }
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
          </Label>
        )}
        {resumes && (
          <>
            <div className="doc-grid headings">
              <span>Resume</span>
              <span>Visibility</span>
              <span>Actions</span>
            </div>
            {!visible.length && (
              <p className="muted">
                {filter
                  ? "No matching resumes."
                  : "Create a draft to get started."}
              </p>
            )}
            {visible.map((d, i) => (
              <motion.div
                key={d.id}
                layout="position"
                className="doc-grid"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.24, delay: Math.min(i, 5) * 0.038 }}
              >
                <Button variant="ghost" className="open-doc" onClick={() => open(d)}>
                  <Thumb draft={d} />
                  <span className="grow">
                    <strong>{d.name}{d.lockMode && d.lockMode !== "unlocked" && <> <ResumeLockIcon mode={d.lockMode} /></>}</strong>
                    <small>
                      Rev {d.revision} · {d.design.paper}
                      {d.origin ? " · Fork" : ""}
                    </small>
                  </span>
                </Button>
                <span className={d.slug ? "published" : "muted"}>
                  {d.slug ? "Published" : "Private"}
                </span>
                <div className="row">
                  {d.slug && <Icon icon={Link2} label={"Copy public link for " + d.name}
                    onClick={() => copy(location.origin + "/r/" + d.slug)} />}
                  <Button
                    variant="outline"
                    className="line"
                    onClick={() => show("Fork resume", { draft: d })}
                  >
                    <GitFork size={16} />
                    Fork resume
                  </Button>
                  <Icon
                    icon={Ellipsis}
                    label={"Settings for " + d.name}
                    onClick={() => show("Resume settings", { draft: d })}
                  />
                </div>
              </motion.div>
            ))}
          </>
        )}
        {knowledge && (
          <>
            <p className="muted">Private notes you can reuse in any draft.</p>
            {facts
              .filter((f) => matches(factSearchText(f)))
              .map((f) => (
                <div className="entry stack" key={f.id}>
                  <div className="row between">
                    <strong>{f.category}</strong>
                    <div className="row">
                      <Button
                        variant="link"
                        className="link"
                        onClick={() => show("Save fact", { item: f })}
                      >
                        Edit fact
                      </Button>
                      <Icon
                        icon={Trash2}
                        label="Remove fact"
                        onClick={() => remove("facts", f)}
                      />
                    </div>
                  </div>
                  <p>{f.text}</p>
                </div>
              ))}
          </>
        )}
        {page === "Templates" && (
          <TemplateBrowser library={library}>
            {(t) => (
              <article className="template-entry" key={t.id || t.name}>
                <Sample design={t.design} />
                <div>
                  <h3>{t.name}</h3>
                  <small>
                    {t.design.font} · {t.design.size} pt · {t.design.paper}
                  </small>
                </div>
                <div className="row wrap">
                  {folder && (
                    <Button
                      variant="outline"
                      className="line"
                      onClick={() => {
                        setTemplate(t.design);
                        show("New draft");
                      }}
                    >
                      Use template
                    </Button>
                  )}
                  <Button
                    variant="link"
                    className="link"
                    onClick={() => {
                      setTemplate(t.design);
                      show("Save template", {
                        item: t.id?.startsWith("preset") ? null : t,
                      });
                    }}
                  >
                    {t.id?.startsWith("preset") ? "Customize copy" : "Edit"}
                  </Button>
                  {t.id && !t.id.startsWith("preset") && (
                    <Icon
                      icon={Trash2}
                      label="Remove template"
                      onClick={() => { if (t.id) remove("templates", { id: t.id, name: t.name }); }}
                    />
                  )}
                </div>
              </article>
            )}
          </TemplateBrowser>
        )}
        {page === "Agent access" && (
          <div className="stack">
            <h3>Connect a hosted MCP client</h3>
            <p>
              Paste the server address into your client, then sign in and review
              access.
            </p>
            <div className="row wrap snippet">
              <code>{endpoint}</code>
              <Button variant="link" className="link" onClick={() => copy(endpoint)}>
                <Clipboard size={15} />
                Copy address
              </Button>
            </div>
            <h3>Share a block with your agent</h3>
            <p>
              Select a field and choose Copy block ID. Paste the ID into your
              connected client. An authorized agent can read that revision with{" "}
              <code>block_get</code> and suggest changes with{" "}
              <code>block_propose</code>. Review suggestions in History.
            </p>
            <h3>Connected clients</h3>
            {guest ? <Button variant="outline" type="button"
              disabled={!guest.signInReady || guest.signInPending}
              onClick={guest.signIn}>{guest.signInPending ? "Signing in…" : "Sign in to manage access"}</Button> : grants === null ? (
              "Loading…"
            ) : grants.length ? (
              grants.map((g) => (
                <div className="row between entry" key={g.id}>
                  <div>
                    <strong>{g.client_name}</strong>
                    <p>{g.scope}</p>
                    <small>
                      Expires {new Date(g.expires_at * 1000).toLocaleString()}
                    </small>
                  </div>
                  <Button
                    variant="outline"
                    className="line"
                    onClick={() => show("Revoke access", { item: g })}
                  >
                    Revoke
                  </Button>
                </div>
              ))
            ) : (
              <small>No active grants.</small>
            )}
          </div>
        )}
      </motion.main>
    );
  }
  return (
    <div data-scheme={appearance.scheme} data-density={appearance.density} ref={setShell} className={"destiny shell " + (dark ? "dark" : "light")}>
      <NativeDialog className="appearance-dialog" ref={settings} aria-labelledby="appearance-title">
        <div className="row between">
          <h2 id="appearance-title">Settings</h2>
          <Icon icon={X} label="Close settings" onClick={() => settings.current?.close()} />
        </div>
        <h3>Appearance</h3>
        <p>Saved on this device. Your résumé and PDF keep their own design.</p>
        <AppearancePanel value={appearance} dark={dark} onChange={changeAppearance}
          defaults={{ scheme: "grove", mode: "system", density: "comfortable" }} />
      </NativeDialog>
      {importOpen && importFolder && <DestinyPortalProvider value={shell ?? undefined}><ResumeImportDialog folderId={importFolder.id} folderName={importFolder.name} design={base}
        dark={dark} scheme={appearance.scheme} close={()=>setImportOpen(false)} guest={Boolean(guest)}
        replacement={importTarget} replacementUnavailable={!replacementAllowed(importTarget,current,dirty)}
        apply={async (input,replace)=>{
          if(dirty||saveLock.current)throw Error("Save or discard unsaved edits before importing.");
          if(!importFolder||input.folderId!==importFolder.id||!folders.some(item=>item.id===importFolder.id))throw Error("The reviewed destination folder is no longer available. Reopen the review.");
          if(replace&&(replace.folderId!==importFolder.id||!replacementAllowed(replace,current,dirty)))throw Error("The selected revision changed or is locked. Review the latest saved resume before replacing it.");
          let result:WorkspaceResult<"draft_save">;
          try {
            result=await call("draft_save",{...input,...(replace?{id:replace.id,revision:replace.revision,photo:null}:{})});
          } catch (error) {
            // The server may have committed before a connection error or malformed/5xx response.
            // A local guest call or explicit 4xx rejection remains safely retryable.
            if(guest||clearImportRejection(error))throw error;
            throw new ImportOutcomeUnknown();
          }
          // The write response is the exact workspace after this mutation. New drafts are appended.
          // Never identify a result by display name alone or retry a successful write on failed verification.
          const saved=replace?result.drafts.find(item=>item.id===replace.id):result.drafts.at(-1);
          if(!saved||saved.revision!==(replace?replace.revision+1:1)||saved.name!==input.name||saved.folderId!==input.folderId||
              (!replace&&drafts.some(item=>item.id===saved.id))){
            throw new ImportOutcomeUnknown();
          }
          let verified=false;
          try{
            const verifiedTree=await call("draft_verify",{id:saved.id,revision:saved.revision,expected:input.children});
            const preview=await call("resume_preview",{id:saved.id,revision:saved.revision});
            verified=verifiedTree.id===saved.id&&verifiedTree.revision===saved.revision&&verifiedTree.matches&&verifiedTree.differenceCount===0&&
              preview.draft.id===saved.id&&preview.draft.revision===saved.revision&&verifyTree(input.children,preview.draft.children).matches&&
              sameEditableDraft({...saved,design:input.design,photo:null},saved)&&
              sameEditableDraft({...saved,design:preview.draft.design,photo:preview.draft.photo},saved);
          }catch{/* Saving succeeded; preserve it, but never claim verification. */}
          setImportOpen(false);
          if(!replace)captureAnalyticsEvent("resume_created",{source:"import"});
          open(saved);
          if(replace)setUndo([replace]);
          if(verified){
            toast("Imported revision "+saved.revision+" · content and preview verified.");
          } else toast("Import saved, but this revision could not be verified. Inspect the saved resume before retrying.");
        }}/></DestinyPortalProvider>}
      <header className="top" inert={drawer}>
        <Icon
          icon={Menu}
          label="Open navigation"
          className="icon menu"
          onClick={() => setDrawer(true)}
        />
        <Button variant="ghost" className="word" onClick={() => go("Resumes")}>
          <Logo />
        </Button>
        <div className="row grow">
          <Button variant="ghost" className="crumb" onClick={() => go("Resumes")}>
            <span className="truncate">{folder?.name || "Resumes"}</span>
          </Button>
          {editor && (
            <>
              <ChevronRight className="crumb-sep" size={14} />
              <Button
                variant="ghost"
                className="name"
                disabled={dirty}
                onClick={() => show("Resume settings", { draft })}
              >
                <span className="truncate">{draft.name}</span>
                <ResumeLockIcon mode={lockMode} />
                <ChevronDown size={15} />
              </Button>
            </>
          )}
        </div>
        {editor && (
          <Badge variant={saveError ? "destructive" : "secondary"} className="status" role="status">
            {saving ? "Saving…" : pending ? "Unsaved changes" : guest ? "Guest draft" : "Saved · Rev " + draft.revision}
          </Badge>
        )}
        <Icon
          icon={dark ? Sun : Moon}
          label={dark ? "Light mode" : "Dark mode"}
          onClick={() => {
            changeAppearance({ ...appearance, mode: dark ? "light" : "dark" });
          }}
        />
        {editor ? (
          <>
            <span className="save-draft"><EditorSaveButton status={saving?"saving":pending?"dirty":"saved"} label="Save draft" disabled={fullyLocked||dragging||busy} onSave={()=>void saveDraft()}/></span>
            {draft.slug && !guest && <Icon icon={Link2} className="icon copy-public" label="Copy public link"
              onClick={() => copy(location.origin + "/r/" + draft.slug)} />}
            <Button
              variant="outline"
              className="line fork"
              disabled={dirty || fullyLocked}
              onClick={() => show("Fork resume", { draft })}
            >
              <GitFork size={16} />
              Fork resume
            </Button>
            <Button variant="outline" className="line import" aria-label="Import resume" disabled={dirty||busy||saving} title={dirty?"Save or discard edits before importing":undefined}
              onClick={()=>{if(folder){setImportFolder({id:folder.id,name:folder.name});setImportTarget(current??null);setImportOpen(true);}}}><Upload size={16} aria-hidden="true"/><span>Import resume</span></Button>
            <ResumePdfExport draft={draft} className="line export" notify={toast}>
              <FileDown size={16} />
            </ResumePdfExport>
            <ResumeExportOptions key={draft.id} draft={draft} dirty={dirty} />
            <Button
              variant="default"
              className="primary publish"
              disabled={fullyLocked || saving || (!guest && dirty)}
              title={!guest && dirty ? "Save draft before publishing" : undefined}
              onClick={() => guest ? guest.save(draft) : show("Publish resume", { draft })}
            >
              {guest ? "Save to account" : draft.slug ? "Manage link" : "Publish"}
            </Button>
          </>
        ) : (
          <Button variant="outline" className="line" onClick={() => show("New folder")}>
            <Plus size={16} />
            New folder
          </Button>
        )}
      </header>
      {guest?.signInError && <Alert variant="destructive" className="row wrap snippet">
        <AlertDescription>{guest.signInError}</AlertDescription>
      </Alert>}
      {saveError && pending && (
        <Alert variant="destructive" className="row wrap snippet">
          <p className="grow">{saveError} Your edits are still here.</p>
          <Button variant="ghost" onClick={() => void saveDraft()} disabled={saving}>Retry save</Button>
          <Button
            variant="ghost"
            onClick={() =>
              act(
                "draft_save",
                {
                  ...draftInput(pending),
                  id: undefined,
                  revision: undefined,
                  name: pending.name + " recovered",
                },
                (s) => {
                  discard();
                  const recovered = s.drafts.at(-1);
                  if (recovered) setDraftId(recovered.id);
                },
              )
            }
          >
            Save a copy
          </Button>
          <Button
            variant="ghost"
            onClick={discard}
          >
            Discard local edits
          </Button>
        </Alert>
      )}
      {pending && !saving && !saveError && (
        <div className="row between unsaved-strip">
          <small>{guest ? "Changes are in this tab only." : "Unsaved changes. Save to keep them in your account."}</small>
          <Button variant="link" type="button" className="link" onClick={discard}>Discard edits</Button>
        </div>
      )}
      <div className="workspace">
        {drawer && (
          <Button
            variant="ghost"
            aria-label="Dismiss"
            className="shade"
            tabIndex={-1}
            onClick={() => setDrawer(false)}
          />
        )}
        {sidebar}
        {editor ? (
          <main
            inert={drawer}
            className={"editor " + (mobilePreview ? "viewing" : "editing")}
            key={draft.id}
          >
            <div className="phone mobile-tabs">
              {["Edit", "Preview"].map((x, i) => (
                <Toggle
                  key={x}
                  pressed={mobilePreview === !!i}
                  className={mobilePreview === !!i ? "current" : ""}
                  onPressedChange={() => setMobilePreview(!!i)}
                >
                  {x}
                </Toggle>
              ))}
              <Button
                variant="ghost"
                onClick={() => show("Fork resume", { draft })}
                disabled={dirty || fullyLocked}
              >
                <GitFork size={15} />
                Fork
              </Button>
              <Button variant="ghost" aria-label="Import resume" disabled={dirty||busy||saving}
                onClick={()=>{if(folder){setImportFolder({id:folder.id,name:folder.name});setImportTarget(current??null);setImportOpen(true);}}}>
                <Upload size={15} aria-hidden="true"/>Import
              </Button>
            </div>
            <div className="inspector">
              <div className="tabs row">
                {(["Content", "Design", "History"] as const).map((k) => (
                  <Toggle
                    key={k}
                    pressed={tab === k}
                    className={tab === k ? "active" : ""}
                    onPressedChange={() => setTab(k)}
                  >
                    {k}
                    {k === "History" &&
                      openRequests.length > 0 &&
                      " (" + openRequests.length + ")"}
                  </Toggle>
                ))}
                <div className="row edit-history" role="group" aria-label="Edit history">
                  <Icon icon={Undo2} label="Undo" disabled={fullyLocked || !undo.length || saving} onClick={() => stepHistory("undo")} />
                  <Icon icon={Redo2} label="Redo" disabled={fullyLocked || !redo.length || saving} onClick={() => stepHistory("redo")} />
                </div>
              </div>
              {tab==="Content"&&lockMode==="unlocked"&&<div className="context-toolbar-host" ref={setToolbarHost}/>}
              <motion.div
                className="pane stack"
                key={tab}
                ref={pane}
                initial={false}
                onScroll={rememberScroll}
              >
                {tab === "Content"
                  ? content()
                  : tab === "Design"
                    ? lockMode !== "unlocked" ? <p>Design is locked. Unlock it in Resume Settings.</p> : <WorkspaceDesignPane
                        draft={draft} node={node} section={section} library={library}
                        edit={edit} toast={toast}
                        saveTemplate={() => { setTemplate(draft.design); show("Save template"); }}
                      />
                    : lockMode !== "unlocked" ? <p>Restore and merge are disabled while locked.</p> : historyPane(draft)}
              </motion.div>
            </div>
            <motion.div
              className="canvas"
              initial={false}
            >
              <Preview
                draft={draft} zoomOverride={zoom} onZoomChange={(next) => editorStore.change("zoom", next)}
                onCopyBlock={guest ? undefined : copyBlock}
                selectedId={selected}
                onSelect={select}
              />
            </motion.div>
            {tab==="Content"&&lockMode==="unlocked"&&<div className="context-style-host" ref={setStyleHost}/>}
          </main>
        ) : (
          manager()
        )}
      </div>
      <ShellAttribution />
      <DestinyPortalProvider value={shell ?? undefined}>{renderDialog()}</DestinyPortalProvider>
      {syncWarning && !message && <div className="toast sync-warning" role="status">
        Couldn’t refresh. Your workspace is still open.
      </div>}
      <AnimatePresence>
        {message && (
          <motion.div
            className="toast"
            role="status"
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 10 }}
          >
            {message}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
