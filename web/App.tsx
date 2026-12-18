import type { KnowledgeFact, ResumeDraft, ResumeDesign, ResumeNodeType } from "../packages/domain/types.ts";
import { errorText } from "./api-contract.ts";
import type { Workspace, WorkspaceGrant } from "./api-contract.ts";
import type { WorkspaceCall, WorkspaceAction, WorkspaceActionInput, WorkspaceArgs, WorkspaceResult } from "./workspace-actions.ts";
import type { WorkspacePage, WorkspaceTab } from "./workspace-state.ts";
import { deleteTitles, formText, selectedMergeIds } from "./workspace-modal.ts";
import type { WorkspaceModal, ModalArgs, DeleteCollection, DeleteItem } from "./workspace-modal.ts";
import { useWorkspaceAutosave } from "./use-workspace-autosave.ts";
import { WorkspaceContent } from "./WorkspaceContent.tsx";
type WorkspaceProps = {
  state: Workspace;
  call: WorkspaceCall;
  user: { uid: string; name: string | null; email: string | null };
  logout?: () => Promise<void>;
  owner: string | null;
};
import { blockReference } from "../packages/domain/reference.ts";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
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
  FileText,
  Folder,
  GitFork,
  History,
  Link2,
  LogOut,
  Menu,
  Moon,
  PanelsTopLeft,
  Plus,
  Search,
  Send,
  Sun,
  Trash2,
  Undo2,
  Unplug,
  X,
} from "lucide-react";
import Preview from "./Preview.tsx";
import WorkspaceDesignPane from "./WorkspaceDesignPane.tsx";
import ResumePdfExport from "./ResumePdfExport.tsx";
import "./app.css";
import {
  readPreference, readWorkspaceSession, restoreWorkspaceSession, writePreference,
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
import { base, defaults, Design, Sample, TemplateBrowser, Thumb } from "./WorkspaceDesign.tsx";
import { Dialog, Icon, spring } from "./WorkspaceUI.tsx";
const nav = [
  ["Resumes", FileText],
  ["Knowledge base", BookOpen],
  ["Templates", PanelsTopLeft],
  ["Agent access", Unplug],
] as const;
const nodes = (d: Pick<ResumeDraft, "children"> | null | undefined) => walkNodes(d?.children);
const find = (d: ResumeDraft | null | undefined, id: string | undefined) => id ? nodePath(d?.children, id).at(-1) : undefined;
const sectionOf = (d: ResumeDraft | null | undefined, id: string | undefined) => id ? nodePath(d?.children, id)[0] : undefined;
export default function App(props: WorkspaceProps) {
  return (
    <MotionConfig reducedMotion="user" transition={spring}>
      <Workspace {...props} />
    </MotionConfig>
  );
}
function Workspace({ state, call, user, logout, owner }: WorkspaceProps) {
  const { folders, drafts, facts, templates, requests } = state;
  const [restored] = useState(() =>
    restoreWorkspaceSession(
      readWorkspaceSession(owner),
      drafts,
      folders,
      new URLSearchParams(location.search).get("draft"),
    ),
  );
  const initial = restored.active;
  const [draftId, setDraftId] = useState(initial?.id),
    [folderId, setFolderId] = useState(restored.folderId);
  const [page, setPage] = useState(restored.page),
    [tab, setTab] = useState<WorkspaceTab>(restored.tab);
  const [mobilePreview, setMobilePreview] = useState(restored.mobilePreview),
    [drawer, setDrawer] = useState(false);
  const [dark, setDark] = useState(
    () =>
      (readPreference("resume-theme") ??
        (matchMedia("(prefers-color-scheme: dark)").matches
          ? "dark"
          : "light")) === "dark",
  );
  const [selected, setSelected] = useState(() =>
    find(restored.pending ?? initial, restored.selected)?.id ||
      initial?.children.find((n) => n.text === "Experience")?.id ||
      initial?.children[0]?.id,
  );
  const [collapsedGroups, setCollapsedGroups] = useState(() => new Set<string>());
  const [modal, setModal] = useState<WorkspaceModal | null>(null),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [error, setError] = useState("");
  const [filter, setFilter] = useState(""),
    [template, setTemplate] = useState<Partial<ResumeDesign>>(base),
    [history, setHistory] = useState<WorkspaceResult<"history"> | null>(null),
    [grants, setGrants] = useState<WorkspaceGrant[] | null>(null);
  const [pending, setPending] = useState(restored.pending),
    [saving, setSaving] = useState(false),
    [saveError, setSaveError] = useState(
      restored.conflict ? "A newer revision was saved while this tab was away." : "",
    ),
    [dragging, setDragging] = useState(false);
  const [undo, setUndo] = useState<ResumeDraft[]>([]);
  const current = drafts.find((d) => d.id === draftId);
  const draft = pending || current;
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
  useLayoutEffect(() => {
    writeWorkspaceSession(owner, {
      view: { draftId, folderId, page, tab, selected, mobilePreview },
      draft: pending ? draftInput(pending) : null,
    });
  }, [owner, draftId, folderId, page, tab, selected, mobilePreview, pending]);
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
      toast("Wait for this edit to save before leaving.");
      return;
    }
    setDrawer(false);
    setPage(next);
    setFolderId(id);
    setFilter("");
    setMobilePreview(false);
    if (next !== "Editor")
      window.history.replaceState(null, "", location.pathname);
  }
  function open(d: ResumeDraft | undefined) {
    if (!d) return;
    go("Editor", d.folderId);
    setDraftId(d.id);
    setUndo([]);
    setTab("Content");
    setSelected(
      d.children.find((s) => s.text === "Experience")?.id || d.children[0]?.id,
    );
    window.history.replaceState(null, "", "?draft=" + encodeURIComponent(d.id));
  }
  function edit(fn: (next: ResumeDraft) => void, key?: string) {
    if (!draft) return;
    const next = structuredClone(draft);
    fn(next);
    const prev = previousEdit.current;
    if (!key || prev.key !== key || Date.now() - prev.time > 900)
      setUndo((u) => [...u.slice(-24), draft]);
    previousEdit.current = { key, time: Date.now() };
    setPending(next);
    setSaveError("");
  }
  useWorkspaceAutosave({ pending, saving, dragging, saveError, setPending, setSaving, setSaveError, call });
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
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
      if (e.key === "Escape") close();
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
  async function act<K extends Exclude<WorkspaceAction, "draft_compare" | "history" | "grants">>(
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
      case "New draft":
        return act(
          "draft_save",
          {
            name,
            folderId: folder?.id,
            children: startContent(),
            design: template,
          },
          (s) => open(s.drafts.at(-1)),
          "Draft created",
        );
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
        return act("fact_save", { id: modal.item?.id, text, category });
      case "Publish resume":
        if (!modalDraft) return;
        return act(
          "publish",
          { ...anchor(modalDraft), slug },
          null,
          "Published at /r/" + slug,
        );
      case "Restore revision":
        if (!modalDraft) return;
        return act(
          "restore",
          { ...anchor(modalDraft), fromRevision: modal.item.revision },
          () => setUndo([]),
          "Restored as a new revision",
        );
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
      <label>
        Name
        <input
          name="name"
          required
          maxLength={150}
          data-focus
          defaultValue={value}
          placeholder={placeholder}
        />
      </label>
    );
    const save = (label = "Save") => (
      <button className="primary">{label}</button>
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
            {save("Confirm deletion")}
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
                <button
                  type="button"
                  className="danger"
                  disabled={items.length > 0}
                  onClick={() => remove("folders", item)}
                >
                  Delete empty folder
                </button>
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
        case "Resume settings":
          if (!d) return;
          return (
            <>
              {nameInput(d.name)}
              <label>
                Folder
                <select name="folderId" defaultValue={d.folderId}>
                  {folders.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
              </label>
              {save()}
              <button
                type="button"
                className="line"
                onClick={() => show("Publish resume", { draft: d })}
              >
                {d.slug ? "Manage public link" : "Publish resume"}
              </button>
              <button
                type="button"
                className="danger"
                disabled={!!d.slug}
                onClick={() => remove("drafts", d)}
              >
                {d.slug ? "Unpublish before deleting" : "Delete resume"}
              </button>
            </>
          );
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
              <label>
                Category
                <input
                  name="category"
                  data-focus
                  required
                  defaultValue={modal.item?.category || modal.category}
                  placeholder="Research"
                />
              </label>
              <label>
                Fact or story
                <textarea
                  name="text"
                  rows={5}
                  required
                  defaultValue={modal.item?.text || modal.text}
                />
              </label>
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
                <button
                  type="button"
                  className="fact-option line"
                  key={f.id}
                  onClick={() => {
                    addNode(modal.section, "bullet", f.text, f);
                    close();
                  }}
                >
                  <strong>{f.category}</strong>
                  {f.text}
                </button>
              ))}
              <button
                type="button"
                className="link"
                onClick={() => show("Save fact")}
              >
                New fact
              </button>
            </>
          );
        case "Publish resume":
          if (!d) return;
          return (
            <>
              <p>
                Anyone with the link can view {d.name} at revision {d.revision}.
                Future edits stay private until you republish.
              </p>
              <a
                target="_blank"
                rel="noreferrer"
                href={"/?draft=" + d.id + "&revision=" + d.revision}
              >
                Review the exact revision
              </a>
              <label>
                Public path · /r/
                <input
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
              </label>
              {d.slug && (
                <div className="row between">
                  <a href={"/r/" + d.slug} target="_blank" rel="noreferrer">
                    Published revision {d.publishedRevision}
                  </a>
                  <button
                    type="button"
                    className="link"
                    onClick={() => copy(location.origin + "/r/" + d.slug)}
                  >
                    {copied ? "Copied" : "Copy link"}
                  </button>
                </div>
              )}
              {save(d.slug ? "Replace public version" : "Publish publicly")}
              {d.slug && (
                <button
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
                </button>
              )}
            </>
          );
        case "Restore revision":
          return (
            <>
              <p>
                Restore revision {modal.item.revision} as a new revision? Your current
                revision stays in history.
              </p>
              <div className="snippet">
                {nodes(modal.item).map((n) => (
                  <p key={n.id}>{n.text}</p>
                ))}
              </div>
              {save("Restore revision")}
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
                    <label className="snippet" key={i}>
                      <span className="row">
                        <input
                          type="checkbox"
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
                    </label>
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
          <p role="alert" className="danger">
            {error}
          </p>
        )}
      </Dialog>
    );
  }
  async function copyBlock(id: string) {
    if (dirty) {
      toast("Wait for this edit to save before copying.");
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
    return (
      <WorkspaceContent
        draft={draft} section={section} selected={selected} dirty={dirty}
        collapsedGroups={collapsedGroups} setCollapsedGroups={setCollapsedGroups}
        setSelected={(id) => setSelected(id ?? undefined)} setDragging={setDragging} show={show}
        edit={edit} move={move} addNode={addNode} copyBlock={copyBlock} toast={toast}
      />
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
                  <button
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
                  </button>
                ) : null,
              )}
            </div>
          </div>
        ))}
        {drafts
          .filter((d) => d.origin?.draftId === draft.id)
          .map((source) => (
            <button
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
            </button>
          ))}
        <h3>Revision {draft.revision} · Current</h3>
        {!history ? (
          <small>Loading history…</small>
        ) : history.length === 0 ? (
          <small>Earlier versions will appear here after you edit.</small>
        ) : (
          history.map((item) => (
            <div className="row between" key={item.revision}>
              Revision {item.revision}
              <button
                className="link"
                disabled={dirty}
                onClick={() => show("Restore revision", { item, draft })}
              >
                Review & restore
              </button>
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
          <button
            key={name}
            aria-current={active ? "page" : undefined}
            className={active ? "current" : ""}
            onClick={() => go(name)}
          >
            {active && <motion.span className="active-bg" layoutId="nav" />}
            <Glyph size={17} />
            <span>{name}</span>
          </button>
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
        <button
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
        </button>
      ))}
      <div className="grow" style={{ minHeight: 35 }} />
      <div className="row identity">
        <span className="avatar">
          {(user.name || user.email || "Me").slice(0, 2).toUpperCase()}
        </span>
        <span className="grow truncate">
          {user.name || user.email || "Workspace"}
        </span>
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
        initial={{ opacity: 0, y: 9 }}
        animate={{ opacity: 1, y: 0 }}
      >
        <div className="row wrap between manager-heading">
          <div className="grow">
            <h1>{resumes ? folder?.name || "Resumes" : page}</h1>
            {resumes && (
              <p className="muted">
                {items.length} {items.length === 1 ? "resume" : "resumes"} ·{" "}
                {items.filter((d) => d.slug).length} published
              </p>
            )}
          </div>
          {resumes && (
            <>
              {folder && (
                <button
                  className="line"
                  onClick={() => show("Rename folder", { item: folder })}
                >
                  Folder settings
                </button>
              )}
              <button
                className="primary"
                onClick={folder ? createDraft : () => show("New folder")}
              >
                <Plus size={16} />
                {folder ? "New draft" : "New folder"}
              </button>
            </>
          )}
          {knowledge && (
            <button className="primary" onClick={() => show("Save fact")}>
              <Plus size={16} />
              New fact
            </button>
          )}
          {page === "Templates" && (
            <button
              className="primary"
              onClick={() => {
                setTemplate(base);
                show("Save template");
              }}
            >
              New template
            </button>
          )}
        </div>
        {(resumes || knowledge) && (
          <label className="search">
            <Search size={18} />
            <input
              type="search"
              aria-label="Search"
              placeholder={
                resumes ? "Search this folder" : "Search facts and categories"
              }
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
          </label>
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
                <button className="open-doc" onClick={() => open(d)}>
                  <Thumb draft={d} />
                  <span className="grow">
                    <strong>{d.name}</strong>
                    <small>
                      Rev {d.revision} · {d.design.paper}
                      {d.origin ? " · Fork" : ""}
                    </small>
                  </span>
                </button>
                <span className={d.slug ? "published" : "muted"}>
                  {d.slug ? "Published" : "Private"}
                </span>
                <div className="row">
                  <button
                    className="line"
                    onClick={() => show("Fork resume", { draft: d })}
                  >
                    <GitFork size={16} />
                    Fork resume
                  </button>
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
              .filter((f) => matches(f.text + " " + f.category))
              .map((f) => (
                <div className="entry stack" key={f.id}>
                  <div className="row between">
                    <strong>{f.category}</strong>
                    <div className="row">
                      <button
                        className="link"
                        onClick={() => show("Save fact", { item: f })}
                      >
                        Edit fact
                      </button>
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
                    <button
                      className="line"
                      onClick={() => {
                        setTemplate(t.design);
                        show("New draft");
                      }}
                    >
                      Use template
                    </button>
                  )}
                  <button
                    className="link"
                    onClick={() => {
                      setTemplate(t.design);
                      show("Save template", {
                        item: t.id?.startsWith("preset") ? null : t,
                      });
                    }}
                  >
                    {t.id?.startsWith("preset") ? "Customize copy" : "Edit"}
                  </button>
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
              <button className="link" onClick={() => copy(endpoint)}>
                <Clipboard size={15} />
                Copy address
              </button>
            </div>
            <h3>Share a block with your agent</h3>
            <p>
              Select a field and choose Copy block ID. Paste the ID into your
              connected client. An authorized agent can read that revision with{" "}
              <code>block_get</code> and suggest changes with{" "}
              <code>block_propose</code>. Review suggestions in History.
            </p>
            <h3>Connected clients</h3>
            {grants === null ? (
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
                  <button
                    className="line"
                    onClick={() => show("Revoke access", { item: g })}
                  >
                    Revoke
                  </button>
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
    <div className={"shell " + (dark ? "dark" : "light")}>
      <header className="top" inert={drawer}>
        <Icon
          icon={Menu}
          label="Open navigation"
          className="icon menu"
          onClick={() => setDrawer(true)}
        />
        <button className="word" onClick={() => go("Resumes")}>
          resume.ai
        </button>
        <div className="row grow">
          <button className="crumb" onClick={() => go("Resumes")}>
            <span className="truncate">{folder?.name || "Resumes"}</span>
          </button>
          {editor && (
            <>
              <ChevronRight className="crumb-sep" size={14} />
              <button
                className="name"
                disabled={dirty}
                onClick={() => show("Resume settings", { draft })}
              >
                <span className="truncate">{draft.name}</span>
                <ChevronDown size={15} />
              </button>
            </>
          )}
        </div>
        {editor && (
          <span className="status" role="status">
            {saveError
              ? "Unsaved"
              : dirty
                ? "Saving…"
                : "Saved · Rev " + draft.revision}
          </span>
        )}
        <Icon
          icon={dark ? Sun : Moon}
          label={dark ? "Light mode" : "Dark mode"}
          onClick={() => {
            setDark(!dark);
            writePreference("resume-theme", dark ? "light" : "dark");
          }}
        />
        {editor ? (
          <>
            <button
              className="line fork"
              disabled={dirty}
              onClick={() => show("Fork resume", { draft })}
            >
              <GitFork size={16} />
              Fork resume
            </button>
            <ResumePdfExport draft={draft} className="line export" notify={toast}>
              <FileDown size={16} />
            </ResumePdfExport>
            <button
              className="primary publish"
              disabled={dirty}
              onClick={() => show("Publish resume", { draft })}
            >
              {draft.slug ? "Manage link" : "Publish"}
            </button>
          </>
        ) : (
          <button className="line" onClick={() => show("New folder")}>
            <Plus size={16} />
            New folder
          </button>
        )}
      </header>
      {saveError && pending && (
        <div className="row wrap snippet" role="alert">
          <p className="grow">{saveError} Your edits are still here.</p>
          <button onClick={() => setSaveError("")}>Retry</button>
          <button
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
                  setPending(null);
                  setSaveError("");
                  const recovered = s.drafts.at(-1);
                  if (recovered) setDraftId(recovered.id);
                },
              )
            }
          >
            Save a copy
          </button>
          <button
            onClick={() => {
              setPending(null);
              setSaveError("");
              setUndo([]);
            }}
          >
            Discard local edits
          </button>
        </div>
      )}
      <div className="workspace">
        {drawer && (
          <button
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
                <button
                  key={x}
                  aria-pressed={mobilePreview === !!i}
                  className={mobilePreview === !!i ? "current" : ""}
                  onClick={() => setMobilePreview(!!i)}
                >
                  {x}
                </button>
              ))}
              <button
                onClick={() => show("Fork resume", { draft })}
                disabled={dirty}
              >
                <GitFork size={15} />
                Fork
              </button>
            </div>
            <div className="inspector">
              <div className="tabs row">
                {(["Content", "Design", "History"] as const).map((k) => (
                  <button
                    key={k}
                    aria-pressed={tab === k}
                    className={tab === k ? "active" : ""}
                    onClick={() => setTab(k)}
                  >
                    {k}
                    {k === "History" &&
                      openRequests.length > 0 &&
                      " (" + openRequests.length + ")"}
                    {tab === k && (
                      <motion.span className="underline" layoutId="tab" />
                    )}
                  </button>
                ))}
                <Icon
                  icon={Undo2}
                  label="Undo"
                  disabled={!undo.length}
                  onClick={() => {
                    const old = undo.at(-1);
                    if (!old) return;
                    edit((d) => {
                      d.children = old.children;
                      d.design = old.design;
                      d.photo = old.photo ?? null;
                    });
                    setUndo(undo.slice(0, -1));
                  }}
                />
              </div>
              <motion.div
                className="pane stack"
                key={tab}
                ref={pane}
                initial={{ opacity: 0, x: -6 }}
                animate={{ opacity: 1, x: 0 }}
              >
                {tab === "Content"
                  ? content()
                  : tab === "Design"
                    ? <WorkspaceDesignPane
                        draft={draft} node={node} section={section} library={library}
                        edit={edit} toast={toast}
                        saveTemplate={() => { setTemplate(draft.design); show("Save template"); }}
                      />
                    : historyPane(draft)}
              </motion.div>
            </div>
            <motion.div
              className="canvas"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
            >
              <Preview
                draft={draft}
                onCopyBlock={copyBlock}
                selectedId={selected}
                onSelect={select}
              />
            </motion.div>
          </main>
        ) : (
          manager()
        )}
      </div>
      {renderDialog()}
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
