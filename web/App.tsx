import { ResumeSelection, useResumeSelection, selectable } from "./ResumeSelection.tsx";
import { Check as SelectionCheck } from "lucide-react";
import { marketplace, setupPrompt } from "../skills/setup.ts";
import { verifyTree } from "../server/resume-contract.ts";
import { replacementAllowed, clearImportRejection, ImportOutcomeUnknown } from "./import-review.ts";
import { assertResumeEdit, resumeLockModes } from "../packages/domain/resume-lock.ts";
import { LockedTextEditor } from "./LockedTextEditor.tsx";
import {
  NativeDialog,
  Accordion, AccordionContent, AccordionItem, AccordionTrigger,
  Alert,
  AlertDescription,
  Avatar,
  AvatarFallback,
  Badge,
  Button,
  EditorSaveButton,
  Checkbox,
  DestinyPortalProvider,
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
import { builtinPreset, privateTemplates } from "./template-library.ts";
import type { WorkspacePage, WorkspaceTab } from "./workspace-state.ts";
import { deleteTitles, formText, selectedMergeIds } from "./workspace-modal.ts";
import type { WorkspaceModal, ModalArgs, DeleteCollection, DeleteItem } from "./workspace-modal.ts";
import { copyDraftBody, sameEditableDraft } from "./editor-buffer.ts";
import { WorkspaceContent } from "./WorkspaceContent.tsx";
import { createEditorStore } from "./workspace-redux.ts";
import { preferredScheme } from "./appearance.ts";
import { captureAnalyticsEvent } from "./analytics.ts";
import { getPublishedLearnSample } from "./learn-samples.ts";
import { publishedTemplate, publishedTemplates } from "../packages/templates/published-catalog.ts";
import { editorPresetFamilies } from "../packages/templates/editor-presets.ts";
import { TemplateCatalog } from "../src/components/TemplateCatalog.tsx";
import "../src/styles/templates.css";
import { KnowledgeWorkspace } from "./KnowledgeWorkspace.tsx";
import { DeriveFromGraphDialog } from "./EditorGrounding.tsx";
import { classifyClaimCategory } from "../packages/knowledge/index.ts";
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
    review: (draft: ResumeDraft) => void;
    reviewSignedIn: boolean;
    reviewSaving: boolean;
    signInReady: boolean;
    signInPending: boolean;
    signInError?: string;
  };
  legacyHome?: boolean;
  syncWarning?: string;
  reviewTransport?: import("./hosted-review-api.ts").ReviewTransport;
};
import { blockReference } from "../packages/domain/reference.ts";
import { useEffect, useLayoutEffect, useRef, useState, useCallback, useMemo, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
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
  ClipboardCheck,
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
import { ResumeExportOptions } from "./ResumeExportOptions.tsx";
import { WorkspaceSidebar, WorkspaceMobileNavigation, WorkspaceToolbar, DashboardImportRegion, DashboardDropZone, WorkspaceAppearance, type WorkspaceNavProps } from "./WorkspaceNavigation.tsx";
import { WorkspaceHistory, WorkspaceHistoryPreviewBar, useVerifiedPublication } from "./WorkspaceHistory.tsx";
import type { RevisionTimestamp } from "./workspace-actions.ts";
import { ResumeImportDialog } from "./ResumeImportDialog.tsx";
import "./app.css";
import { DocumentWriter, focusWriting } from "./DocumentWriter.tsx";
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
import { base, defaults, Design, PrivateTemplateLibrary, TemplateBrowser, Thumb } from "./WorkspaceDesign.tsx";
import { Dialog, Icon, spring } from "./WorkspaceUI.tsx";
import { ShellAttribution } from "./Attribution.tsx";
import { FirstRun } from "./FirstRun.tsx";
import JobReview from "./JobReview.tsx";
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

let workspaceTransitionSeq = 0;
let activeWorkspaceTransition: ViewTransition | null = null;

function cancelPendingWorkspaceView() {
  workspaceTransitionSeq++;
  const current = activeWorkspaceTransition;
  activeWorkspaceTransition = null;
  try { current?.skipTransition?.(); } catch {}
}

function transitionWorkspaceView(update: () => void, focusAfter?: () => void) {
  cancelPendingWorkspaceView();
  const seq = workspaceTransitionSeq;
  const canTransition =
    typeof document !== "undefined" &&
    typeof document.startViewTransition === "function" &&
    typeof matchMedia === "function" &&
    !matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!canTransition) {
    update();
    if (focusAfter) requestAnimationFrame(() => { if (seq === workspaceTransitionSeq) focusAfter(); });
    return;
  }
  try {
    const vt = document.startViewTransition(() => {
      if (seq !== workspaceTransitionSeq) return;
      flushSync(update);
    });
    activeWorkspaceTransition = vt;
    vt.finished.catch(() => {}).finally(() => {
      if (activeWorkspaceTransition === vt) activeWorkspaceTransition = null;
      if (focusAfter && seq === workspaceTransitionSeq) focusAfter();
    });
  } catch {
    update();
    if (focusAfter) requestAnimationFrame(() => { if (seq === workspaceTransitionSeq) focusAfter(); });
  }
}

export default function App(props: WorkspaceProps) {
  return (
    <MotionConfig reducedMotion="user" transition={spring}>
      <Workspace {...props} />
    </MotionConfig>
  );
}
function Workspace({ state, call, user, logout, owner, guest, legacyHome, syncWarning, reviewTransport }: WorkspaceProps) {
  const [shell, setShell] = useState<HTMLDivElement | null>(null);
  const mainRef = useRef<HTMLElement | null>(null);
  useEffect(() => () => cancelPendingWorkspaceView(), []);
  const { folders, drafts, facts, templates, requests } = state;
  const [entry] = useState(() => siteRoute(location));
  const [templateScope,setTemplateScope] = useState<"mine"|"explore">(() => entry.kind === "workspace" && entry.templateScope === "explore" ? "explore" : "mine");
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
  const [railCollapsed,setRailCollapsed] = useState(() => readPreference("resume-sidebar") === "collapsed");
  const selection=useResumeSelection();
  const [archiveView,setArchiveView]=useState(false);
  const archive=page==="Resumes"&&archiveView;
  const [allFolders,setAllFolders] = useState(() => readPreference("resume-library-view") !== "folder");
  const [historySnapshot,setHistorySnapshot] = useState<ResumeDraft | null>(null);
  const [historyMetadata,setHistoryMetadata] = useState<RevisionTimestamp[]>([]);
  const [publishedSnapshot,setPublishedSnapshot] = useState<ResumeDraft|null>(null);
  const [toolbarHost,setToolbarHost]=useState<HTMLDivElement|null>(null);
  const [styleHost,setStyleHost]=useState<HTMLDivElement|null>(null);
  const [reviewPanel,setReviewPanel]=useState<{draftId:string;open:boolean;closing?:boolean}|null>(null);
  const reviewTrigger=useRef<HTMLButtonElement|null>(null);
  const reviewPreviousPreview=useRef(false);
  const [reviewPhone,setReviewPhone]=useState(()=>matchMedia("(max-width: 767px)").matches);
  useEffect(()=>{const media=matchMedia("(max-width: 767px)");const update=()=>setReviewPhone(media.matches);media.addEventListener("change",update);return()=>media.removeEventListener("change",update)},[]);
  useEffect(()=>{if(!reviewPanel?.closing)return;const timer=setTimeout(()=>setReviewPanel(previous=>previous&&!previous.open?{...previous,closing:false}:previous),190);return()=>clearTimeout(timer)},[reviewPanel?.closing]);
  const [importOpen,setImportOpen]=useState(false);
  const [importFile,setImportFile]=useState<File|null>(null);
  const [importTarget,setImportTarget]=useState<ResumeDraft|null>(null);
  const [importFolder,setImportFolder]=useState<{id:string;name:string}|null>(null);
  const settings = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const query = new URLSearchParams(location.search);
    if (query.getAll("settings").length !== 1 || query.get("settings") !== "appearance" || !settings.current) return;
    query.delete("settings");
    window.history.replaceState(null,"",location.pathname + (query.size ? "?" + query.toString() : "") + location.hash);
    if (!settings.current.open) settings.current.showModal();
  }, []);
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
    setAppearance({...next, scheme: "paper"});
    writePreference("resume-theme", next.mode);
    writePreference("destiny-scheme", "paper");
    writePreference("resume-density", next.density);
  }
  const [modal, setModal] = useState<WorkspaceModal | null>(
    entry.kind === "workspace" && entry.create && !entry.sample && !entry.template ? { kind: "New draft" } : null
  ),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [error, setError] = useState("");
  const [routePreset, setRoutePreset] = useState(() => entry.kind === "workspace" ? builtinPreset(entry.preset) : undefined);
  const [template, setTemplate] = useState<Partial<ResumeDesign>>(() => structuredClone(routePreset?.design ?? base)),
    [history, setHistory] = useState<WorkspaceResult<"history"> | null>(null),
    [grants, setGrants] = useState<WorkspaceGrant[] | null>(null);
  const [saving, setSaving] = useState(false),
    [saveError, setSaveError] = useState(
      restored.conflict ? "A newer revision was saved while this tab was away." : "",
    ),
    [dragging, setDragging] = useState(false);
  const [undo, setUndo] = useState<ResumeDraft[]>([]);
  const [redo, setRedo] = useState<ResumeDraft[]>([]);
  const [inspectFactId, setInspectFactId] = useState<string | null>(null);
  const [deriveOpen, setDeriveOpen] = useState(false);
  const saveLock = useRef(false);
  const current = drafts.find((d) => d.id === draftId);
  const draft = pending || current;
  const lockMode = current?.lockMode ?? "unlocked";
  const fullyLocked = lockMode === "resume";
  const folder = folders.find((f) => f.id === folderId) || folders[0];
  const editor = page === "Editor" && draft;
  const panelOpen=Boolean(editor && reviewPanel?.draftId===draftId && reviewPanel?.open);
  const panelPresented=panelOpen||Boolean(editor&&reviewPanel?.draftId===draftId&&reviewPanel?.closing&&!reviewPhone);
  const section = sectionOf(draft, selected),
    node = find(draft, selected);
  const library = templates.length ? templates : defaults;
  const canManagePrivateTemplates = !guest && Boolean(owner);
  const savedTemplates = useMemo(() => canManagePrivateTemplates ? privateTemplates(templates) : [], [canManagePrivateTemplates, templates]);
  // A user may have removed or customized a built-in in the account. A public
  // preset link must still select the immutable canonical design, not that copy.
  const draftLibrary = routePreset ? [routePreset, ...library.filter(t=>t.id !== routePreset.id)] : library;
  const activeDrafts=drafts.filter(d=>d.archivedAt==null);
  const archived=drafts.filter(d=>d.archivedAt!=null);
  const items = archive ? archived : allFolders ? activeDrafts : activeDrafts.filter((d) => d.folderId === folder?.id);
  const matches = (v: string) => v.toLowerCase().includes(filter.toLowerCase());
  const openRequests = requests.filter((r) => r.draftId === draftId);
  const [copied, setCopied] = useState(false);
  const pane = useRef<HTMLDivElement>(null),
    previousEdit = useRef<{ key?: string; time: number }>({ time: 0 }),
    messages = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const dirty = !!pending || saving;
  const publication = useVerifiedPublication(tab === "History" && editor && !guest ? current : undefined);
  const [projection,setProjection]=useState<import("./canvas-drag.ts").CanvasProjection>();
  const [hiddenFieldsId,setHiddenFieldsId]=useState<string>();
  const fieldsHidden=Boolean(editor&&hiddenFieldsId===draftId&&lockMode==="unlocked"&&!reviewPhone);
  const reviewing = tab === "History" && current && historySnapshot?.id === current.id ? historySnapshot : null;
  const restoreDisabled = dirty || busy || saving || lockMode !== "unlocked";
  function stopHistoryReview() { setHistorySnapshot(null); setMobilePreview(false); }
  function pickHistory(snapshot: ResumeDraft) {
    if (!current || snapshot.id !== current.id) return;
    setReviewPanel(null);
    setHistorySnapshot(snapshot);
    if (matchMedia("(max-width: 767px)").matches) setMobilePreview(true);
  }
  function openImport(file: File|null = null, replacement: ResumeDraft|null = null) {
    if (!folder || dirty || busy || saving) { toast("Save or discard edits before importing."); return; }
    setImportFolder({id:folder.id,name:folder.name});
    setImportTarget(replacement);setImportFile(file);setImportOpen(true);
  }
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
    if (!canManagePrivateTemplates && (kind === "Save template" || kind === "Delete template")) {
      if (guest?.signInReady && !guest.signInPending) guest.signIn();
      return;
    }
    setError("");
    setModal({ kind, ...data } as WorkspaceModal);
    setCopied(false);
  }
  function close() {
    if (!busy) {
      setModal(null);
      setError("");
    }
  }
  const focusMain = () => mainRef.current?.focus({ preventScroll: true });
  function go(next: WorkspacePage, id?: string, scope: "mine"|"explore" = "mine", showArchive=false) {
    if (dirty) {
      toast("Save or discard your edits before leaving.");
      return false;
    }
    if (next === "Resumes") {
      writePreference("resume-library-view", id === undefined ? "all" : "folder");
    }
    if (next !== "Editor") {
      const url = next === "Templates" && scope === "explore" ? "/templates/" : workspacePath(next);
      if (location.pathname !== url || location.search) window.history.pushState(null, "", url);
    }
    const update = () => {
      if (next !== "Editor") setReviewPanel(null);
      if (next === "Templates") setTemplateScope(scope);
      setArchiveView(showArchive);
      selection.reset();
      if (next === "Resumes") setAllFolders(id === undefined);
      setHistorySnapshot(null);
      editorStore.patch({ page: next, folderId: id ?? folder?.id, filter: "", mobilePreview: false });
    };
    const switching = next !== page || (next === "Templates" && templateScope !== scope) || (next === "Resumes" && (id === undefined) !== allFolders) || (id !== undefined && id !== folder?.id);
    if (switching && next !== "Editor") transitionWorkspaceView(update, focusMain);
    else {
      cancelPendingWorkspaceView();
      update();
    }
    return true;
  }
  function openReview(target: ResumeDraft) {
    if(reviewing) return;
    if(guest){if(guest.signInReady&&!guest.signInPending&&!guest.reviewSaving){close();guest.review(target);}return;}
    if(page!=="Editor"||draftId!==target.id){
      if(dirty){toast("Save or discard your edits before leaving.");return;}
      open(target);
    }
    close();
    reviewPreviousPreview.current=page==="Editor"&&draftId===target.id?mobilePreview:false;
    if(matchMedia("(max-width: 767px)").matches)setMobilePreview(true);
    setReviewPanel({draftId:target.id,open:true});
  }
  function closeReview() {
    const desktop=!matchMedia("(max-width: 767px)").matches;
    if(desktop)reviewTrigger.current?.focus({preventScroll:true});
    const animate=desktop&&!matchMedia("(prefers-reduced-motion: reduce)").matches;
    setReviewPanel(previous=>previous?{...previous,open:false,closing:animate}:null);setMobilePreview(reviewPreviousPreview.current);
  }
  function viewReviewEvidence(id:string) {
    if(!draft||!nodePath(draft.children,id).length)return;
    if(fieldsHidden&&find(draft,id)?.type!=="list"){
      if(reviewPhone)closeReview();
      setSelected(id);setTimeout(()=>focusWriting(id),reviewPhone?350:0);return;
    }
    closeReview();
    select(id);
    if(fullyLocked)setMobilePreview(true);
    // Destiny's mobile sheet owns focus until its close transition completes.
    // Reacquire the current editor field only after that transition; locked
    // resumes point to the read-only rendered block, never an edit action.
    const targetDraft=draft.id;
    setTimeout(()=>{
      if(editorStore.getState().draftId!==targetDraft||editorStore.getState().page!=="Editor")return;
      const field=document.getElementById("field-"+id);
      const target=fullyLocked?Array.from(document.querySelectorAll<HTMLElement>(".resume-sheet [data-block-id]")).find(el=>el.dataset.blockId===id):
        field?.matches("input,textarea,button,[tabindex]")?field:field?.querySelector<HTMLElement>("input,textarea,button,[tabindex]");
      target?.scrollIntoView({block:"nearest",behavior:matchMedia("(prefers-reduced-motion: reduce)").matches?"instant":"smooth"});
      target?.focus({preventScroll:true});
    },350);
  }
  function resetEditHistory() {
    setUndo([]);
    setRedo([]);
    previousEdit.current = { time: 0 };
  }
  function open(d: ResumeDraft | undefined, options?: { undo?: ResumeDraft[]; replaceUrl?: boolean }) {
    if (!d) return;
    if (dirty) {
      toast("Save or discard your edits before leaving.");
      return;
    }
    selection.reset();
    const url = workspacePath("Editor", d.id);
    if (location.pathname !== url || location.search) {
      window.history[options?.replaceUrl ? "replaceState" : "pushState"](null, "", url);
    }
    transitionWorkspaceView(() => {
      if (d.id !== draftId) setReviewPanel(null);
      setHistorySnapshot(null);
      editorStore.patch({
        page: "Editor",
        folderId: d.folderId,
        draftId: d.id,
        tab: "Content",
        collapsed: [],
        zoom: null,
        filter: "",
        mobilePreview: false,
        selected: d.children.find((item) => item.text === "Experience")?.id || d.children[0]?.id,
      });
      setUndo(options?.undo ?? []);
      setRedo([]);
      previousEdit.current = { time: 0 };
    }, focusMain);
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
      const nextPage = route.page === "Editor" && !target ? "Resumes" : route.page;
      const nextScope = route.templateScope === "explore" ? "explore" : "mine";
      const changed = nextPage !== page || (nextPage === "Templates" && nextScope !== templateScope) || Boolean(target && target.id !== draftId);
      const apply = () => {
        if (route.page !== "Editor" || target?.id !== draftId) setReviewPanel(null);
        setPage(nextPage);
        if (nextPage === "Templates") setTemplateScope(nextScope);
        setFilter("");
        setMobilePreview(false);
        if (target && target.id !== draftId) {
          editorStore.patch({ folderId: target.folderId, draftId: target.id, selected: target.children[0]?.id,
            tab: "Content", collapsed: [], zoom: null });
          resetEditHistory();
        }
        if (route.create) {
          const preset = builtinPreset(route.preset);
          setRoutePreset(preset);
          setTemplate(structuredClone(preset?.design ?? base));
        }
        setModal(route.create ? { kind: "New draft" } : null);
      };
      if (changed) transitionWorkspaceView(apply, focusMain);
      else {
        cancelPendingWorkspaceView();
        apply();
      }
    };
    window.addEventListener("popstate", restoreRoute);
    return () => window.removeEventListener("popstate", restoreRoute);
  }, [dirty, page, draftId, drafts, templateScope]);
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
  const sampleHandled = useRef(false);
  const editedDrafts = useRef(new Set<string>());
  useEffect(() => {
    if (sampleHandled.current) return;
    if (entry.kind !== "workspace" || !entry.create || !(entry.sample || entry.template)) return;
    sampleHandled.current = true;
    const published = publishedTemplate(entry.template);
    const sample = published ? { ...published, status: "published" as const, careerStage: published.stages.join(", ") } : getPublishedLearnSample(entry.sample);
    if (!sample) {
      toast("That example is unavailable.");
      setModal({ kind: "New draft" });
      return;
    }
    if (!guest) {
      setModal({ kind: "Open sample", sample });
      return;
    }
    const targetFolder = folder?.id || folders[0]?.id;
    if (!targetFolder) return;
    void act(
      "draft_save",
      {
        name: sample.draftName,
        folderId: targetFolder,
        children: structuredClone(sample.children),
        design: structuredClone(sample.design),
      },
      (s) => {
        captureAnalyticsEvent("resume_created", { source: "auto_sample", sample_slug: sample.slug });
        const created = s.drafts.at(-1);
        open(created, { replaceUrl: true });
      },
      "Loaded sample as a fresh guest draft."
    );
  }, [entry, guest, folder?.id, folders]);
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
    if (!editedDrafts.current.has(draft.id)) {
      editedDrafts.current.add(draft.id);
      captureAnalyticsEvent("resume_edited");
    }
    if (JSON.stringify(next.design) !== JSON.stringify(draft.design)) {
      captureAnalyticsEvent("template_changed");
    }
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
    if (!editor || reviewing) return;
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
    setHistory(null);setHistoryMetadata([]);setPublishedSnapshot(null);setHistorySnapshot(null);
  }, [draftId]);
  useEffect(() => { if (tab !== "History") setHistorySnapshot(null); }, [tab]);
  useEffect(() => {
    if (tab !== "History" || !editor || !draftId || guest) return;
    let stale = false;
    call("history", { id: draftId }).then(x=>{if(!stale)setHistory(x.filter(item=>item.id===draftId));}).catch(e=>{if(!stale)toast(errorText(e));});
    call("history_metadata", {id:draftId}).then(x=>{if(!stale)setHistoryMetadata(x);}).catch(()=>{if(!stale)setHistoryMetadata([]);});
    setPublishedSnapshot(old=>old&&old.id===draftId&&old.revision===current?.publishedRevision?old:null);
    if(current?.slug && current.publishedRevision != null) {
      const rev=current.publishedRevision;
      call("published_snapshot", {id:draftId}).then(x=>{if(!stale&&x?.id===draftId&&x.revision===rev)setPublishedSnapshot(x);}).catch(()=>{});
    }
    return () => { stale = true; };
  }, [tab, Boolean(editor), draftId, current?.revision, current?.slug, current?.publishedRevision, Boolean(guest)]);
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
  function select(id: string) {
    setHiddenFieldsId(undefined);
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
  async function act<K extends Exclude<WorkspaceAction, "draft_compare" | "history" | "history_metadata" | "grants" | "published_snapshot">>(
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
    if (restoreDisabled) return setError("Save or discard changes and unlock the resume before restoring.");
    setBusy(true);
    setError("");
    try {
      const source = await call("published_snapshot", { id: forDraft.id });
      if (!source || source.revision !== forDraft.publishedRevision) {
        throw Error("The published version changed. Close this dialog and refresh before trying again.");
      }
      loadRevision(source);
      stopHistoryReview();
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
    setRoutePreset(undefined);
    setTemplate(library[0].design);
    show("New draft");
  };
  const remove = (collection: DeleteCollection, item: DeleteItem) =>
    show(deleteTitles[collection], { collection, item });
  function submit(data: FormData) {
    if (!modal) return;
    if (!canManagePrivateTemplates && (modal.kind === "Save template" || modal.kind === "Delete template")) return;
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
            captureAnalyticsEvent("resume_created", { source: routePreset ? "preset" : "blank" });
            open(s.drafts.at(-1));
          },
          result.applied.length ? "Applied: " + result.applied.map(f => f.category + ": " + f.text).join("; ") : "Draft created",
        );
      }
      case "Open sample": {
        const sample = modal.sample;
        const targetFolder = folder?.id || folders[0]?.id;
        if (!targetFolder) return;
        return act(
          "draft_save",
          {
            name: name || sample.draftName,
            folderId: targetFolder,
            children: structuredClone(sample.children),
            design: structuredClone(sample.design),
          },
          (s) => {
            captureAnalyticsEvent("resume_created", { source: "sample", sample_slug: sample.slug });
            const created = s.drafts.at(-1);
            open(created, { replaceUrl: true });
          },
          "Sample copied into a new private draft.",
        );
      }
      case "Fork resume":
        if (!modalDraft) return;
        return act(
          "draft_fork",
          { ...anchor(modalDraft), name },
          (s) => {
            captureAnalyticsEvent("resume_forked", { channel: "web" });
            open(s.drafts.at(-1));
          },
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
        if (restoreDisabled || !current || current.revision !== modal.draft.revision || modal.item.id !== current.id) return setError("This revision or working copy changed. Close the dialog and review again.");
        loadRevision(modal.item);
        stopHistoryReview();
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
                library={draftLibrary}
                value={template}
                change={setTemplate}
              />
              {facts.length > 0 && <Label className="row"><Checkbox name="applyFacts" defaultChecked /> Apply matching saved knowledge to this draft</Label>}
              {facts.length > 0 && <details><summary>Knowledge available for this draft ({contentFromFacts(facts).applied.length})</summary><ul>{contentFromFacts(facts).applied.map(f => <li key={f.id}><strong>{f.category}</strong>: {f.text}</li>)}</ul><small>Only entries that match a section are applied. Other entries remain in your knowledge base.</small></details>}
              {save("Create draft")}
            </>
          );
        case "Open sample":
          return (
            <>
              <p>
                Create a fresh private copy of the synthetic sample{" "}
                <strong>{modal.sample.roleLabel}</strong> in{" "}
                <strong>{folder?.name || folders[0]?.name || "your workspace"}</strong>.
                Existing resumes will not be changed.
              </p>
              {nameInput(modal.sample.draftName, "Resume name")}
              <small>{modal.sample.provenance}</small>
              {save("Create sample copy")}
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
        case "Resume settings": {
          if (!d) return;
          const saved: import("../packages/workspace/draft-batch.ts").WorkspaceDraft = drafts.find(item => item.id === d.id) ?? d;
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
                  {(saved.archivedAt==null?folders:folders.filter(f=>f.id===saved.folderId)).map((f) => (
                    <NativeSelectOption key={f.id} value={f.id}>
                      {f.name}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </Label>
              {save()}</>}
              <Button variant="ghost" type="button" className="link"
                disabled={!!guest&&(!guest.signInReady||guest.signInPending||guest.reviewSaving)} onClick={() => openReview(d)}>
                {guest?guest.reviewSignedIn?"Save draft to review":"Sign in to review":"Review résumé…"}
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
        title={kind}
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
        toolbarHost={toolbarHost} styleHost={styleHost} mobilePreview={mobilePreview} reviewOpen={panelOpen}
        collapsedGroups={collapsedGroups} setCollapsedGroups={setCollapsedGroups}
        setSelected={(id) => setSelected(id ?? undefined)} setDragging={setDragging} show={show}
        edit={edit} move={move} addNode={addNode} copyBlock={copyBlock} toast={toast}
        facts={facts} groundingBusy={busy}
        onVerifyFact={async (factId) => {
          try {
            await call("fact_verify", { id: factId, status: "verified", confidence: 100 });
            toast("Fact confirmed.");
          } catch (e) {
            toast(errorText(e));
          }
        }}
        onPromoteFact={async (targetNode, sectionTitle) => {
          try {
            const text = targetNode.text.trim();
            if (!text) return undefined;
            const category = classifyClaimCategory(text, { sectionTitle, nodeType: targetNode.type });
            const res = await call("fact_save", {
              category,
              text,
              status: "verified",
              sourceKind: "manual",
            });
            const created =
              res.facts.find((f) => f.text === text && f.category === category) ?? res.facts.at(-1);
            toast("Fact saved to Knowledge Graph.");
            return created;
          } catch (e) {
            toast(errorText(e));
            return undefined;
          }
        }}
        onInspectFact={(factId) => {
          setInspectFactId(factId);
          go("Knowledge base");
        }}
        onExtractResume={() => {
          if (dirty) {
            toast("Save or discard edits before extracting facts.");
            return;
          }
          void call("resume_extract_facts", {
            id: draft.id,
            revision: draft.revision,
            markUnverified: true,
          })
            .then((res) => {
              toast(
                `Extracted ${res.createdCount} new ${res.createdCount === 1 ? "fact" : "facts"} and linked ${res.linkedCount} claims.`,
              );
            })
            .catch((e) => toast(errorText(e)));
        }}
        onOpenDerive={() => setDeriveOpen(true)}
      />
      {deriveOpen && folder && (
        <DeriveFromGraphDialog
          open={deriveOpen}
          onOpenChange={setDeriveOpen}
          facts={facts}
          folderId={folder.id}
          baseDraftId={draft.id}
          busy={busy}
          onDerive={async (input) => {
            const res = await call("resume_derive", input);
            const created = res.drafts.find((d) => d.name === input.name) ?? res.drafts.at(-1);
            toast("Derived grounded resume draft.");
            if (created) open(created);
          }}
        />
      )}
      </DestinyPortalProvider>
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
        {lockMode === "unlocked" && openRequests.map((r) => (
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
        {lockMode === "unlocked" && drafts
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
        {draft.slug && draft.publishedRevision != null && <Button variant="ghost" size="sm" disabled={restoreDisabled} onClick={() => show("Revert to published", {draft})}>Revert to published version</Button>}
        {current && <DestinyPortalProvider value={shell??undefined}><WorkspaceHistory current={current} history={history} metadata={historyMetadata} publishedSnapshot={publishedSnapshot} publication={publication}
          selectedRevision={reviewing?.revision} onSelectRevision={pickHistory} onRestore={item=>show("Restore revision",{item,draft:current})} restoreDisabled={restoreDisabled} busy={busy} copy={copy} guest={Boolean(guest)}/></DestinyPortalProvider>}
      </>
    );
  }
  const navigation:WorkspaceNavProps = {
    archiveActive:archive,archiveCount:archived.length,onArchive:!guest||drafts.length||archive?()=>go("Resumes",undefined,"mine",true):undefined,
    portal:shell,page,activeFolderId: page==="Resumes"&&allFolders?undefined:folder?.id,
    folders:folders.map(f=>({...f,count:activeDrafts.filter(d=>d.folderId===f.id).length})),
    onNavigate:go,onBrowseTemplates:()=>{go("Templates",undefined,"explore");},onNewFolder:()=>show("New folder"),onSettings:()=>settings.current?.showModal(),
    identity:user.name||user.email||"Workspace",onSignIn:guest?.signIn,signInDisabled:!!guest&&!guest.signInReady,signInPending:guest?.signInPending,
    onSignOut:logout,signOutDisabled:dirty,
  };
  const sidebar=<WorkspaceSidebar state={navigation} collapsed={railCollapsed} onCollapsedChange={value=>{setRailCollapsed(value);writePreference("resume-sidebar",value?"collapsed":"expanded");}}/>;
  function manager() {
    if (page === "Templates" && templateScope === "explore") {
      const published=publishedTemplates();
      return <motion.main key="explore-templates" ref={mainRef} tabIndex={-1} className="manage private-template-explore-manager" initial={false}>
        <TemplateCatalog templates={published} families={editorPresetFamilies(published)}
          onMyTemplates={()=>go("Templates")}
          onUsePreset={id=>{const preset=builtinPreset(id);if(!preset||!folder||dirty)return;setRoutePreset(preset);setTemplate(structuredClone(preset.design));show("New draft");}}
          onUseTemplate={slug=>{const selected=publishedTemplate(slug);if(!selected||!folder||dirty)return;const sample={...selected,status:"published" as const,careerStage:selected.stages.join(", ")};
            if(!guest){show("Open sample",{sample});return;}
            void act("draft_save",{name:sample.draftName,folderId:folder.id,children:structuredClone(sample.children),design:structuredClone(sample.design)},s=>{
              captureAnalyticsEvent("resume_created",{source:"sample",sample_slug:sample.slug});open(s.drafts.at(-1));},"Loaded sample as a fresh guest draft.");}}
          onPreview={slug=>{if(dirty){toast("Save or discard your edits before leaving.");return;}if(publishedTemplate(slug))window.open("/templates/"+slug+"/","_blank","noopener");}}
        />
      </motion.main>;
    }
    if (page === "Knowledge base") {
      return (
        <motion.main key="knowledge-base" ref={mainRef} tabIndex={-1} className="manage kg-manage" initial={false}>
          <DestinyPortalProvider value={shell ?? undefined}>
            <KnowledgeWorkspace
              facts={facts}
              edges={state.edges ?? []}
              drafts={drafts}
              folderId={folder?.id}
              initialSelectedFactId={inspectFactId}
              call={call}
              busy={busy}
              onToast={toast}
              onOpenDraft={(d) => open(d)}
            />
          </DestinyPortalProvider>
        </motion.main>
      );
    }
    const resumes = page === "Resumes" || page === "Editor";
    const firstRun = resumes && !archive && !drafts.length && allFolders && !!folder;
    const visible = items.filter((d) => matches(d.name)&&(!selection.ai||d.aiTagged));
    const endpoint = location.origin + "/mcp";
    const body = (
      <motion.main
        key={page + folder?.id}
        ref={mainRef}
        tabIndex={-1}
        className={"manage"+(page === "Templates" ? " private-template-manager" : "")}
        initial={false}
      >
        {!firstRun && <div className="row wrap between manager-heading">
          <div className="grow">
            <h1>{archive?"Archive":guest && resumes && !items.length && allFolders ? "Build your resume" : resumes ? allFolders ? "All resumes" : folder?.name || "Resumes" : page}</h1>
            {page === "Templates" && <p className="muted">Find a layout, make it yours, or download a verified file.</p>}
            {resumes && (
              <p className="muted">
                {archive ? "Restore resumes to their original folders or delete them permanently." : guest ? "No account needed. Download a PDF anytime or sign in to save your work." : <>
                {items.length} {items.length === 1 ? "resume" : "resumes"} ·{" "}
                {items.filter((d) => d.slug).length} published</>}
              </p>
            )}
          </div>
          {resumes && !archive && (
            <>
              {folder && !allFolders && (
                <Button
                  variant="outline"
                  className="line"
                  onClick={() => show("Rename folder", { item: folder })}
                >
                  Folder settings
                </Button>
              )}
              {(!folder || items.length>0) && <Button
                variant="default"
                className="primary"
                onClick={folder ? createDraft : () => show("New folder")}
              >
                <Plus size={16} />
                {folder ? "New draft" : "New folder"}
              </Button>}
            </>
          )}
          {page === "Templates" && canManagePrivateTemplates && (
            <Button
              variant="default"
              className="primary"
              onClick={() => {
                setTemplate(base);
                show("Save template");
              }}
            >
              <Plus size={16} aria-hidden="true" /> New template
            </Button>
          )}
        </div>}
        {firstRun ? <FirstRun signedIn={!guest} agent={<AiStart copy={copy} compact/>}
          importAction={<DashboardDropZone empty onBlank={createDraft} guided/>}/> : resumes && !archive && <>
          <DashboardDropZone empty={!items.length} onBlank={folder ? createDraft : undefined}/>
          {!items.length && <AiStart copy={copy}/>}
        </>}
        {resumes && !archive && allFolders && items.length>0 && <section className="workspace-folder-tiles" aria-label="Folders"><h3>Folders</h3><div>{folders.map(f=><Button key={f.id} variant="outline" className="workspace-folder-card" onClick={()=>go("Resumes",f.id)}><Folder size={20}/><span><strong>{f.name}</strong><small>{activeDrafts.filter(d=>d.folderId===f.id).length} resumes</small></span><ChevronRight size={16}/></Button>)}</div></section>}
        {archive&&!items.length&&<p className="muted">Archive is empty.</p>}
        {resumes && items.length>0 && (
          <Label className="search">
            <Search size={18} />
            <Input
              type="search"
              aria-label="Search"
              placeholder={archive?"Search archive":allFolders ? "Search resumes" : "Search this folder"}
              value={filter}
              onChange={(e) => {selection.setSelected(null);setFilter(e.target.value)}}
            />
          </Label>
        )}
        {resumes && items.length>0 && (
          <>
            <DestinyPortalProvider value={shell??undefined}>
              <ResumeSelection selection={selection} visible={visible} archive={archive} hasAI={items.some(d=>d.aiTagged)} busy={busy||dirty||saving}
                run={(action,targets)=>void act("draft_batch",{action,targets:targets.map(anchor)},()=>{
                  selection.reset();
                  if(action==="delete"&&targets.some(t=>t.id===draftId))setDraftId(undefined);
                },({archive:"Archived",restore:"Restored",delete:"Deleted",tag_ai:"Tagged as AI",untag_ai:"AI tag removed"})[action]+" · "+targets.length)}/>
            </DestinyPortalProvider>
            <div className="doc-grid headings">
              <span>Resume</span>
              <span>Visibility</span>
              {!selection.selected&&<span>Actions</span>}
            </div>
            {!visible.length && (
              <p className="muted">
                {filter||selection.ai
                  ? "No matching resumes."
                  : "Create a draft to get started."}
              </p>
            )}
            {visible.map((d, i) => (
              <motion.div
                key={d.id}
                layout="position"
                className="doc-grid"
                data-picked={selection.selected?.some(item=>item.id===d.id)}
                initial={false}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.24, delay: Math.min(i, 5) * 0.038 }}
              >
                <Button variant="ghost" className="open-doc"
                  role={selection.selected?"checkbox":undefined}
                  aria-checked={selection.selected?.some(item=>item.id===d.id)}
                  disabled={!!selection.selected&&(busy||!selectable(d)||(selection.selected.length>=100&&!selection.selected.some(item=>item.id===d.id)))}
                  onClick={() => selection.selected?selection.toggle(d):open(d)}>
                  {selection.selected&&<span className="resume-check" aria-hidden>{selection.selected.some(item=>item.id===d.id)&&<SelectionCheck size={15}/>}</span>}
                  <Thumb draft={d} />
                  <span className="grow">
                    <strong>{d.name}{d.aiTagged&&<> <span className="resume-tag">AI</span></>}{d.lockMode && d.lockMode !== "unlocked" && <> <ResumeLockIcon mode={d.lockMode} /></>}</strong>
                    <small>
                      {archive?"From "+(d.archivedFrom?.name??folders.find(f=>f.id===d.folderId)?.name)+" · ":allFolders?folders.find(f=>f.id===d.folderId)?.name+" · ":""}Rev {d.revision} · {d.design.paper}
                      {d.origin ? " · Fork" : ""}
                    </small>
                  </span>
                </Button>
                <span className={d.slug ? "published" : "muted"}>
                  {d.slug ? "Published" : "Private"}
                </span>
                {!selection.selected&&<div className="row">
                  {d.slug && <Icon icon={Link2} label={"Copy public link for " + d.name}
                    onClick={() => copy(location.origin + "/r/" + d.slug)} />}
                  <Icon icon={GitFork} label="Fork resume" onClick={() => show("Fork resume", { draft: d })} disabled={d.lockMode==="resume"}/>
                  <Icon
                    icon={Ellipsis}
                    label={"Settings for " + d.name}
                    onClick={() => show("Resume settings", { draft: d })}
                  />
                </div>}
              </motion.div>
            ))}
          </>
        )}
        {page === "Templates" && <DestinyPortalProvider value={shell??undefined}><PrivateTemplateLibrary
          templates={savedTemplates} authenticated={canManagePrivateTemplates}
          signIn={guest?.signIn} signInReady={guest?.signInReady} signInPending={guest?.signInPending}
          browse={()=>navigation.onBrowseTemplates?.()}
          useTemplate={item=>{if(folder){setRoutePreset(undefined);setTemplate(structuredClone(item.design));show("New draft");}}}
          editTemplate={item=>{setTemplate(structuredClone(item.design));show("Save template",{item});}}
          deleteTemplate={item=>remove("templates",{id:item.id,name:item.name})}
        /></DestinyPortalProvider>}
        {page === "Agent access" && (
          <div className="stack">
            <AiStart copy={copy} />
            <a href="https://ikr.one/skills/resume-ai/" target="_blank" rel="noreferrer">Browse skills and installation steps</a>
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
    return resumes && !archive ? <DashboardImportRegion disabled={!folder||dirty||busy||saving} onFile={file=>openImport(file,null)} onReject={toast}>{body}</DashboardImportRegion> : body;
  }
  return (
    <div data-scheme={appearance.scheme} data-density={appearance.density} data-template-area={page==="Templates"||undefined} ref={setShell} className={"destiny shell " + (dark ? "dark" : "light")}>
      <NativeDialog className="appearance-dialog" ref={settings} aria-labelledby="appearance-title">
        <div className="row between">
          <h2 id="appearance-title">Settings</h2>
          <Icon icon={X} label="Close settings" onClick={() => settings.current?.close()} />
        </div>
        <WorkspaceAppearance value={appearance} onChange={changeAppearance}/>
      </NativeDialog>
      {importOpen && importFolder && <DestinyPortalProvider value={shell ?? undefined}><ResumeImportDialog folderId={importFolder.id} folderName={importFolder.name} design={base}
        dark={dark} scheme={appearance.scheme} initialFile={importFile} close={()=>{setImportOpen(false);setImportFile(null);}} guest={Boolean(guest)}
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
          setImportOpen(false);setImportFile(null);
          if(!replace)captureAnalyticsEvent("resume_created",{source:"import"});
          open(saved, replace ? { undo: [replace] } : undefined);
          if(verified){
            toast("Imported revision "+saved.revision+" · content and preview verified.");
          } else toast("Import saved, but this revision could not be verified. Inspect the saved resume before retrying.");
        }}/></DestinyPortalProvider>}
      <WorkspaceToolbar portal={shell} page={page} folderName={archive?"Archive":page==="Templates"?"Templates":page==="Resumes"&&allFolders?"Resumes":folder?.name||"Resumes"} onHome={()=>go("Resumes")} onFolder={()=>page==="Templates"?go("Templates",undefined,templateScope):go("Resumes",page==="Resumes"&&allFolders?undefined:folder?.id)}
        collapsed={railCollapsed} leading={<WorkspaceMobileNavigation state={navigation}/>}
        document={editor?{name:draft.name,lock:<ResumeLockIcon mode={lockMode}/>,status:reviewing?"Revision "+reviewing.revision+" · Read only":saving?"Saving…":pending?"Unsaved changes":guest?"Guest draft":"Saved · Rev "+draft.revision,statusError:!reviewing&&!!saveError,
          actions:reviewing?[{label:"Back to history",icon:History,onSelect:stopHistoryReview}]:[
            {label:"Resume settings",icon:Settings,onSelect:()=>show("Resume settings",{draft}),disabled:dirty||busy},
            {label:"Fork resume",icon:GitFork,onSelect:()=>show("Fork resume",{draft}),disabled:dirty||fullyLocked||busy},
            {label:"Import resume",icon:Upload,onSelect:()=>openImport(null,current??null),disabled:dirty||busy||saving||!folder},
            {label:"Undo",icon:Undo2,onSelect:()=>stepHistory("undo"),disabled:fullyLocked||!undo.length||saving,divider:true},
            {label:"Redo",icon:Redo2,onSelect:()=>stepHistory("redo"),disabled:fullyLocked||!redo.length||saving},
            ...(pending?[{label:"Discard edits",icon:Undo2,onSelect:discard,disabled:saving,divider:true}]:[]),
          ]}:undefined}
        shareActions={editor&&!reviewing?[
          {label:guest?"Save to account":draft.slug?"Manage link":"Publish",icon:Send,onSelect:()=>guest?guest.save(draft):show("Publish resume",{draft}),disabled:fullyLocked||saving||(!guest&&dirty)},
          ...(draft.slug&&!guest?[{label:"Copy public link",icon:Link2,onSelect:()=>copy(location.origin+"/r/"+draft.slug)}]:[]),
          ...(!guest?[{label:"Published versions",icon:History,onSelect:()=>{setTab("History");setMobilePreview(false);}}]:[]),
        ]:[]}
        reviewAction={editor&&!reviewing?<Button ref={reviewTrigger} type="button" size="sm" variant="ghost" className="resume-review-trigger" aria-label={guest?guest.reviewSignedIn?"Save draft to review":"Sign in to review":"Review"} aria-expanded={guest?undefined:panelOpen} title={guest?guest.reviewSignedIn?"Save draft to review":"Sign in to review":"Review"} disabled={!!guest&&(!guest.signInReady||guest.signInPending||guest.reviewSaving)} onClick={()=>panelOpen?closeReview():openReview(draft)}><ClipboardCheck size={17} aria-hidden="true"/><span className="workspace-action-label">{guest?guest.reviewSaving?"Saving…":guest.reviewSignedIn?"Save draft to review":"Sign in to review":"Review"}</span></Button>:undefined}
        secondaryAction={editor&&dirty&&!reviewing?<EditorSaveButton status={saving?"saving":"dirty"} label="Save draft" disabled={fullyLocked||dragging||busy} onSave={()=>void saveDraft()}/>:page==="Templates"?<Button type="button" variant="ghost" size="icon-sm" className="template-header-theme" aria-label="Toggle color theme" onClick={()=>changeAppearance({...appearance,mode:dark?"light":"dark"})}>{dark?<Sun size={19} aria-hidden="true"/>:<Moon size={19} aria-hidden="true"/>}</Button>:undefined}
        primaryAction={editor?<DestinyPortalProvider value={shell??undefined}><ResumeExportOptions key={draft.id+":"+(reviewing?.revision??"working")} draft={reviewing??draft} dirty={!reviewing&&dirty} variant={!reviewing&&dirty?"outline":"default"} onSaveBeforeExport={!reviewing&&!guest&&!fullyLocked?saveDraft:undefined} saving={!reviewing&&saving}/></DestinyPortalProvider>:page==="Templates"?<Button type="button" className="template-header-create" aria-label="New resume" disabled={dirty||busy||!folder} onClick={createDraft}><Plus size={16} aria-hidden="true"/><span className="workspace-action-label">New resume</span></Button>:undefined}/>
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
      <div className="workspace">
        {sidebar}
        {editor ? (
          <main
            ref={mainRef}
            tabIndex={-1}
            className={"editor " + (fieldsHidden&&!reviewing?"fields-hidden ":mobilePreview ? "viewing" : "editing")}
            key={draft.id}
          >
            <div className="phone mobile-tabs workspace-mobile-tabs">
              {(["Content","Design","History"] as const).map(k=><Toggle key={k} pressed={!mobilePreview&&tab===k} className={!mobilePreview&&tab===k?"active":""} onPressedChange={()=>{setTab(k);stopHistoryReview();}}>{k}</Toggle>)}
              <Toggle pressed={mobilePreview} className={mobilePreview?"active":""} onPressedChange={()=>{setHistorySnapshot(null);setMobilePreview(true);}}>Preview</Toggle>
            </div>
            <div className="inspector" inert={panelOpen&&!reviewPhone?true:undefined} aria-hidden={panelOpen&&!reviewPhone?true:undefined}>
              <div className="tabs row">
                {(["Content", "Design", "History"] as const).map((k) => (
                  <Toggle
                    key={k}
                    pressed={tab === k}
                    className={tab === k ? "active" : ""}
                    onPressedChange={() => {setTab(k);stopHistoryReview();}}
                  >
                    {k === "Content"?<FileText size={14}/>:k==="Design"?<PanelsTopLeft size={14}/>:<History size={14}/>} {k}
                    {k === "History" &&
                      openRequests.length > 0 &&
                      " (" + openRequests.length + ")"}
                  </Toggle>
                ))}
                <div className="row edit-history" role="group" aria-label="Edit history">
                  <Icon icon={Undo2} label="Undo" disabled={Boolean(reviewing) || fullyLocked || !undo.length || saving} onClick={() => stepHistory("undo")} />
                  <Icon icon={Redo2} label="Redo" disabled={Boolean(reviewing) || fullyLocked || !redo.length || saving} onClick={() => stepHistory("redo")} />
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
                    ? lockMode !== "unlocked" ? <p>Design is locked. Unlock it in Resume Settings.</p> : <DestinyPortalProvider value={shell??undefined}><WorkspaceDesignPane
                        draft={draft} node={node} section={section} library={library}
                        edit={edit} toast={toast}
                        saveTemplateLabel={canManagePrivateTemplates ? "Save as new template" : "Sign in to save template"}
                        saveTemplate={() => { if(canManagePrivateTemplates) setTemplate(draft.design); show("Save template"); }}
                      /></DestinyPortalProvider>
                    : historyPane(draft)}
              </motion.div>
            </div>
            <motion.div
              className={"canvas"+(reviewing?" history-review":"")}
              initial={false}
            >
              {reviewing&&current&&<WorkspaceHistoryPreviewBar snapshot={reviewing} current={current} publication={publication} onBack={stopHistoryReview} onRestore={item=>show("Restore revision",{item,draft:current})} restoreDisabled={restoreDisabled}/>}
              {!reviewing&&lockMode==="unlocked"&&<DocumentWriter revision={current?.revision} project={setProjection} draft={draft} edit={edit} review={panelOpen}
                active={selected??""} hidden={fieldsHidden||reviewPhone}
                toggle={()=>{if(panelOpen)closeReview();if(reviewPhone){setTab("Content");setMobilePreview(false)}else setHiddenFieldsId(fieldsHidden||panelOpen?undefined:draft.id)}}
                select={setSelected} undo={!saving&&undo.length?()=>stepHistory("undo"):undefined} redo={!saving&&redo.length?()=>stepHistory("redo"):undefined}/>}
              <Preview draft={reviewing??(projection&&projection.base===draft?projection.preview:draft)} readonly={Boolean(reviewing)} zoomOverride={zoom} onZoomChange={(next) => editorStore.change("zoom", next)}
                onCopyBlock={guest||reviewing ? undefined : copyBlock}
                selectedId={reviewing?undefined:selected}
                onSelect={reviewing?undefined:fieldsHidden||panelOpen||reviewPhone&&lockMode==="unlocked"?setSelected:select}
              />
            </motion.div>
            {tab==="Content"&&lockMode==="unlocked"&&<div className="context-style-host" ref={setStyleHost}/>}
            {!reviewing&&!guest&&<div className="review-dock-host" data-open={panelOpen||undefined} inert={!panelOpen&&!reviewPhone?true:undefined} aria-hidden={!panelOpen&&!reviewPhone?true:undefined}>{reviewPanel?.draftId===draft.id&&<DestinyPortalProvider value={shell??undefined}>
              <JobReview key={(owner??"guest")+":"+draft.id} draft={draft} dirty={dirty} open={panelPresented} onOpenChange={open=>open?openReview(draft):closeReview()} returnFocusRef={reviewTrigger} selectBlock={viewReviewEvidence} owner={owner} transport={reviewTransport}/>
            </DestinyPortalProvider>}</div>}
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

function AiStart({copy, compact}: {copy: (text: string) => Promise<void>; compact?: boolean}) {
  return <section className="ai-start">
    <div className="row wrap between">
      <div>
        {!compact && <h2>Get your AI to start</h2>}
        <p className="muted">Paste the prompt into your AI to set up the Resume AI skills.</p>
      </div>
      <Button type="button" onClick={() => copy(setupPrompt)}>
        <Clipboard size={16} /> Copy setup prompt
      </Button>
    </div>
    <Accordion type="single" collapsible>
      <AccordionItem value="setup">
        <AccordionTrigger>View prompt and repository</AccordionTrigger>
        <AccordionContent>
          <Textarea readOnly aria-label="Setup prompt" rows={8} value={setupPrompt} onFocus={e => e.target.select()} />
          <div className="row wrap">
            <a href={marketplace} target="_blank" rel="noreferrer">github.com/unownone/skills</a>
            <Button type="button" variant="link" onClick={() => copy(marketplace)}>Copy repository URL</Button>
          </div>
        </AccordionContent>
      </AccordionItem>
    </Accordion>
    <small className="muted">Your AI may need you to sign in and approve access.</small>
  </section>;
}
