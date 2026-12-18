import { blockReference } from "../packages/domain/reference.mjs";
import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  AnimatePresence,
  motion,
  MotionConfig,
  Reorder,
  useDragControls,
} from "motion/react";
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  Clipboard,
  Ellipsis,
  FileDown,
  FileText,
  Folder,
  GitFork,
  GripVertical,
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
import Preview, { TemplatePreview } from "./Preview.jsx";
import Portrait from "./Portrait.jsx";
import "./app.css";
import {
  afterWorkspaceSave, readPreference, readWorkspaceSession, restoreWorkspaceSession, writePreference,
  writeWorkspaceSession,
} from "./workspace-state.mjs";
import {
  experienceGroupingSuggestions,
  isExperienceSection,
  normalizeExperienceTree,
} from "../packages/domain/experience.mjs";
import {
  parseInlineMarkdown,
  richTextForNode,
  serializeInlineMarkdown,
} from "../packages/domain/rich-text.mjs";
import {
  allowedEditorChildren,
  itemLabel,
  moveSibling,
  nodePath,
  walkNodes,
} from "./editor-tree.mjs";

const uid = () => crypto.randomUUID();
const base = {
  font: "Instrument Sans",
  size: 11,
  gap: 14,
  margin: 16,
  color: "#006b58",
  align: "left",
  paper: "A4",
};
const defaults = [
  { name: "Studio", design: base },
  {
    name: "Editorial",
    design: {
      ...base,
      font: "Source Serif 4",
      align: "center",
      color: "#614e3a",
      margin: 19,
    },
  },
  {
    name: "Compact",
    design: {
      ...base,
      font: "Inter",
      gap: 9,
      margin: 13,
      size: 10,
      color: "#254668",
    },
  },
];
const spring = { type: "spring", stiffness: 390, damping: 36 };
const nav = [
  ["Resumes", FileText],
  ["Knowledge base", BookOpen],
  ["Templates", PanelsTopLeft],
  ["Agent access", Unplug],
];
const title = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const nodes = (d) => walkNodes(d?.children);
const find = (d, id) => nodePath(d?.children, id).at(-1);
const sectionOf = (d, id) => nodePath(d?.children, id)[0];
const draftInput = ({
  id,
  revision,
  name,
  folderId,
  children,
  design,
  photo,
}) => ({
  id,
  revision,
  name,
  folderId,
  children,
  design,
  photo,
});
const field = (type, text = "") => ({ id: uid(), type, text });
const startContent = () => [
  { ...field("header"), children: [field("subtitle"), field("contact")] },
  ...["Profile", "Experience", "Education", "Skills"].map((s, i) => ({
    ...field("section", s),
    ...(i === 1 ? { kind: "experience" } : {}),
    children: i === 1
      ? [{ ...field("experience"), children: [{ ...field("list"), children: [field("bullet")] }] }]
      : [field("paragraph")],
  })),
];
function InlineField({ node, active, multiline, onText, ...props }) {
  const [focused, setFocused] = useState(false);
  const [source, setSource] = useState("");
  const ref = useRef(null);
  const markdown = node.richText
    ? serializeInlineMarkdown(node.richText)
    : node.text;
  function update(value) {
    setSource(value);
    const richText = parseInlineMarkdown(value);
    onText(richText.map((run) => run.text).join(""), richText);
  }
  function decorate(mark) {
    const input = ref.current;
    const value = input.value;
    const from = input.selectionStart ?? value.length;
    const to = input.selectionEnd ?? from;
    const selected = value.slice(from, to);
    if (mark === "link" && !selected.trim()) return;
    const prefix = mark === "link" ? "[" : mark;
    const suffix = mark === "link" ? "](https://)" : mark;
    const next = value.slice(0, from) + prefix + selected + suffix + value.slice(to);
    if (next.length > props.maxLength) return;
    update(next);
    input.focus();
    setSource(next);
    const start = mark === "link" ? from + selected.length + 3 : from + prefix.length;
    const end = mark === "link" ? start + 8 : start + selected.length;
    input.setSelectionRange(start, end);
  }
  const Tag = multiline ? "textarea" : "input";
  return (
    <>
      <Tag
        {...props}
        ref={ref}
        value={focused ? source : markdown}
        onFocus={() => {
          setSource(markdown);
          setFocused(true);
          props.onFocus?.();
        }}
        onBlur={() => setFocused(false)}
        onChange={(event) => update(event.target.value)}
      />
      {active && (
        <div className="editor-format-tools" aria-label="Inline formatting">
          {[
            ["**", "Bold"], ["*", "Italic"], ["++", "Underline"],
            ["~~", "Strikethrough"], ["link", "Link selected text"],
          ].map(([mark, label]) => (
            <button
              type="button"
              className="link"
              key={mark}
              title={label}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => decorate(mark)}
            >
              {label}
            </button>
          ))}
        </div>
      )}
    </>
  );
}

function StyleOverrides({ node, change }) {
  const isList = node.type === "list";
  const property = isList ? "listStyle" : "typography";
  const value = node[property] ?? {};
  const controls = isList
    ? [
      ["marker", "Marker", ["bullet", "circle", "square", "dash", "decimal", "none"]],
      ["indent", "Indent (em)", 0, 8, "0.1"],
      ["gap", "Item spacing (pt)", 0, 40, "0.5"],
      ["color", "Marker color", "color"],
    ]
    : [
      ["font", "Font", ["Instrument Sans", "Inter", "Source Serif 4"]],
      ["size", "Size (pt)", 6, 60, "0.5"],
      ["weight", "Weight", 100, 900, "100"],
      ["align", "Alignment", ["left", "center", "right", "justify"]],
      ["lineHeight", "Line height", 1, 3, "0.05"],
      ["color", "Color", "color"],
      ["italic", "Italic", "toggle"], ["underline", "Underline", "toggle"],
      ["strike", "Strikethrough", "toggle"],
    ];
  function update(key, next) {
    const updates = { ...value };
    if (next === "" || next === undefined) delete updates[key];
    else updates[key] = next;
    change(property, Object.keys(updates).length ? updates : undefined);
  }
  return (
    <details className="editor-style">
      <summary>{isList ? "List style" : "Text style"}</summary>
      <div className="editor-style-grid">
        {controls.map(([key, label, setting, maximum, step]) => (
          <label key={key}>
            {label}
            {Array.isArray(setting) || setting === "toggle" ? (
              <select
                value={value[key] ?? ""}
                onChange={(event) =>
                  update(key, event.target.value === "" ? "" : setting === "toggle" ? event.target.value === "true" : event.target.value)
                }
              >
                <option value="">Inherit</option>
                {(setting === "toggle" ? ["true", "false"] : setting).map((item) => (
                  <option key={item} value={item}>
                    {item === "true" ? "On" : item === "false" ? "Off" : item}
                  </option>
                ))}
              </select>
            ) : setting === "color" ? (
              <span className="row">
                <input
                  aria-label={label}
                  type="color"
                  value={value[key] ?? "#000000"}
                  onChange={(event) => update(key, event.target.value)}
                />
                {value[key] && <button type="button" className="link" onClick={() => update(key, "")}>Inherit</button>}
              </span>
            ) : (
              <input
                type="number"
                placeholder="Inherit"
                min={setting}
                max={maximum}
                step={step}
                key={key + ":" + (value[key] ?? "")}
                defaultValue={value[key] ?? ""}
                onKeyDown={(event) => {
                  if (event.key === "Enter") event.currentTarget.blur();
                }}
                onBlur={(event) => {
                  const input = event.currentTarget;
                  const num = input.valueAsNumber;
                  if (input.value === "" && !input.validity.badInput) update(key, "");
                  else if (input.validity.valid && Number.isFinite(num)) update(key, num);
                  else input.value = value[key] ?? "";
                }}
              />
            )}
          </label>
        ))}
      </div>
    </details>
  );
}

function Icon({ icon: Glyph, label, ...rest }) {
  return (
    <button
      type="button"
      className="icon"
      aria-label={label}
      title={label}
      {...rest}
    >
      <Glyph size={17} />
    </button>
  );
}
function Dialog({ title, close, onSubmit, children, busy }) {
  const ref = useRef();
  useEffect(() => {
    const el = ref.current;
    el.showModal();
    el.querySelector("[data-focus]")?.focus();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby="dialog-title"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <motion.form
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={spring}
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy) onSubmit(new FormData(e.currentTarget));
        }}
      >
        <div className="row between">
          <h2 id="dialog-title">{title}</h2>
          <Icon icon={X} label="Close" onClick={close} />
        </div>
        <fieldset disabled={busy} className="stack">
          {children}
        </fieldset>
      </motion.form>
    </dialog>
  );
}
function Block({
  id,
  label,
  open,
  toggle,
  children,
  move,
  first,
  last,
  dragging,
}) {
  const controls = useDragControls();
  return (
    <Reorder.Item
      as="li"
      value={id}
      dragListener={false}
      dragControls={controls}
      onDragStart={() => dragging(true)}
      onDragEnd={() => dragging(false)}
      whileDrag={{ scale: 1.015, boxShadow: "var(--shadow)" }}
      transition={spring}
      className={"block " + (open ? "expanded" : "")}
    >
      <div className="row block-title">
        <Icon
          icon={GripVertical}
          label={"Move " + label + " with arrow keys or drag"}
          style={{ touchAction: "none", cursor: "grab" }}
          onPointerDown={(e) => controls.start(e)}
          onKeyDown={(e) => {
            if (["ArrowUp", "ArrowDown"].includes(e.key)) {
              e.preventDefault();
              move(e.key === "ArrowUp" ? -1 : 1);
            }
          }}
        />
        <button aria-expanded={open} className="grow between" onClick={toggle}>
          <span className="truncate">{label}</span>
          <motion.span animate={{ rotate: open ? 180 : 0 }} transition={spring}>
            <ChevronDown size={16} />
          </motion.span>
        </button>
      </div>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            key="inside"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.22, ease: [0.25, 0.8, 0.25, 1] }}
            style={{ overflow: "hidden" }}
          >
            <div className="block-fields stack">
              {children}
              <div className="row between">
                <span className="muted">Move section</span>
                <div className="row">
                  <Icon
                    icon={ArrowUp}
                    label="Move section up"
                    disabled={first}
                    onClick={() => move(-1)}
                  />
                  <Icon
                    icon={ArrowDown}
                    label="Move section down"
                    disabled={last}
                    onClick={() => move(1)}
                  />
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </Reorder.Item>
  );
}
function Design({ value, change }) {
  return (
    <div className="stack">
      <label>
        Google font
        <select
          value={value.font}
          onChange={(e) => change({ font: e.target.value })}
        >
          {["Instrument Sans", "Source Serif 4", "Inter"].map((f) => (
            <option key={f}>{f}</option>
          ))}
        </select>
      </label>
      {[
        ["size", "Type size", 8, 20, "pt"],
        ["gap", "Section gap", 0, 40, "pt"],
        ["margin", "Margins", 6, 35, "mm"],
      ].map(([k, name, min, max, unit]) => (
        <label key={k}>
          <span className="row between">
            {name}
            <strong>
              {value[k]} {unit}
            </strong>
          </span>
          <input
            type="range"
            min={min}
            max={max}
            value={value[k]}
            onChange={(e) => change({ [k]: +e.target.value })}
          />
        </label>
      ))}
      <div className="row">
        {[
          ["paper", "Paper", ["A4", "Letter"]],
          ["align", "Heading", ["left", "center"]],
        ].map(([k, name, values]) => (
          <label className="grow" key={k}>
            {name}
            <select
              value={value[k]}
              onChange={(e) => change({ [k]: e.target.value })}
            >
              {values.map((x) => (
                <option key={x} value={x}>
                  {title(x)}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
      <label>
        Accent color
        <input
          type="color"
          value={value.color}
          onChange={(e) => change({ color: e.target.value })}
        />
      </label>
    </div>
  );
}
const Sample = React.memo(function Sample({ design }) {
  return (
    <div
      className={"sample" + (design.paper === "Letter" ? " letter" : "")}
      aria-hidden="true"
    >
      <TemplatePreview design={design} />
    </div>
  );
});
function Template({ item, apply, active }) {
  const { design: t } = item;
  return (
    <button
      type="button"
      ref={(button) => {
        if (button && active && !button.parentElement.dataset.ready) {
          const list = button.parentElement;
          list.dataset.ready = "true";
          list.scrollTop = button.offsetTop - 6;
        }
      }}
      aria-pressed={active}
      className={"template line " + (active ? "current" : "")}
      onClick={apply}
    >
      <Sample design={t} />
      {item.name}
      {active && <Check size={15} />}
    </button>
  );
}
function TemplateBrowser({ library, value, change, children }) {
  const matches = (t) =>
    value &&
    value.layout === t.design.layout &&
    Object.keys(base).every((k) => value[k] === t.design[k]);
  const size = value ? 6 : 12;
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(() =>
    Math.max(0, Math.floor(library.findIndex(matches) / size)),
  );
  const results = library.filter((t) =>
    t.name.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const pages = Math.ceil(results.length / size);
  const current = Math.max(0, Math.min(page, pages - 1));
  return (
    <div className="stack template-browser">
      <label className="search">
        <Search size={18} />
        <input
          type="search"
          aria-label="Find a template"
          placeholder="Find a template"
          value={query}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.preventDefault();
          }}
          onChange={(e) => {
            setQuery(e.target.value);
            setPage(0);
          }}
        />
      </label>
      {pages > 0 ? (
        <>
          <div className="row between template-pages">
            <button
              type="button"
              className="link"
              disabled={!current}
              onClick={() => setPage(current - 1)}
            >
              Previous
            </button>
            <small aria-live="polite">
              {current * size + 1}–
              {Math.min((current + 1) * size, results.length)} of{" "}
              {results.length}
            </small>
            <button
              type="button"
              className="link"
              disabled={current + 1 >= pages}
              onClick={() => setPage(current + 1)}
            >
              Next
            </button>
          </div>
          <div
            className={value ? "template-list" : "gallery"}
            key={query + ":" + current}
            role="group"
            aria-label="Templates"
          >
            {results
              .slice(current * size, (current + 1) * size)
              .map((t) =>
                children ? (
                  children(t)
                ) : (
                  <Template
                    key={t.id || t.name}
                    item={t}
                    active={matches(t)}
                    apply={() => change(t.design)}
                  />
                ),
              )}
          </div>
        </>
      ) : (
        <p role="status">No matching templates.</p>
      )}
    </div>
  );
}
function Thumb({ draft }) {
  return (
    <span
      className="thumb"
      aria-hidden="true"
      style={{ fontFamily: draft.design.font, textAlign: draft.design.align }}
    >
      {draft.children.map((s) => (
        <React.Fragment key={s.id}>
          <b style={{ color: draft.design.color }}>{s.text}</b>
          {s.children?.map((n) => (
            <span key={n.id}>{n.text}</span>
          ))}
        </React.Fragment>
      ))}
    </span>
  );
}
export default function App(props) {
  return (
    <MotionConfig reducedMotion="user" transition={spring}>
      <Workspace {...props} />
    </MotionConfig>
  );
}
function Workspace({ state, call, user, logout, owner }) {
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
    [tab, setTab] = useState(restored.tab);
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
  const [collapsedGroups, setCollapsedGroups] = useState(() => new Set());
  const [modal, setModal] = useState(null),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [error, setError] = useState("");
  const [filter, setFilter] = useState(""),
    [template, setTemplate] = useState(base),
    [history, setHistory] = useState(null),
    [grants, setGrants] = useState(null);
  const [pending, setPending] = useState(restored.pending),
    [saving, setSaving] = useState(false),
    [saveError, setSaveError] = useState(
      restored.conflict ? "A newer revision was saved while this tab was away." : "",
    ),
    [dragging, setDragging] = useState(false);
  const [undo, setUndo] = useState([]);
  const current = drafts.find((d) => d.id === draftId);
  const draft = pending || current;
  const folder = folders.find((f) => f.id === folderId) || folders[0];
  const editor = page === "Editor" && !!draft;
  const section = sectionOf(draft, selected),
    node = find(draft, selected);
  const library = templates.length ? templates : defaults;
  const items = drafts.filter((d) => d.folderId === folder?.id);
  const matches = (v) => v.toLowerCase().includes(filter.toLowerCase());
  const openRequests = requests.filter((r) => r.draftId === draftId);
  const [copied, setCopied] = useState(false);
  const pane = useRef(null),
    previousEdit = useRef({}),
    messages = useRef();
  const dirty = !!pending || saving;
  useLayoutEffect(() => {
    writeWorkspaceSession(owner, {
      view: { draftId, folderId, page, tab, selected, mobilePreview },
      draft: pending ? draftInput(pending) : null,
    });
  }, [owner, draftId, folderId, page, tab, selected, mobilePreview, pending]);
  function toast(s) {
    clearTimeout(messages.current);
    setMessage(s);
    messages.current = setTimeout(() => setMessage(""), 3200);
  }
  function show(kind, data = {}) {
    setError("");
    setModal({ kind, ...data });
    setDrawer(false);
    setCopied(false);
  }
  function close() {
    if (!busy) {
      setModal(null);
      setError("");
    }
  }
  function go(next, id = folder?.id) {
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
  function open(d) {
    go("Editor", d.folderId);
    setDraftId(d.id);
    setUndo([]);
    setTab("Content");
    setSelected(
      d.children.find((s) => s.text === "Experience")?.id || d.children[0]?.id,
    );
    window.history.replaceState(null, "", "?draft=" + encodeURIComponent(d.id));
  }
  function edit(fn, key) {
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
  useEffect(() => {
    if (!pending || saving || dragging || saveError) return;
    const timer = setTimeout(async () => {
      setSaving(true);
      try {
        const result = await call("draft_save", draftInput(pending));
        const saved = result.drafts.find((d) => d.id === pending.id);
        setPending((local) =>
          afterWorkspaceSave(local, pending, saved),
        );
      } catch (e) {
        setSaveError(e.message);
      } finally {
        setSaving(false);
      }
    }, 450);
    return () => clearTimeout(timer);
  }, [pending, saving, dragging, saveError]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e) => {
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
    if (tab !== "History" || !editor) return;
    let stale = false;
    call("history", { id: draftId })
      .then((x) => {
        if (!stale) setHistory(x);
      })
      .catch((e) => {
        if (!stale) toast(e.message);
      });
    return () => {
      stale = true;
    };
  }, [tab, editor, draftId, current?.revision]);
  useEffect(() => {
    if (page !== "Agent access") return;
    let stale = false;
    call("grants")
      .then((x) => {
        if (!stale) setGrants(x);
      })
      .catch((e) => {
        if (!stale) toast(e.message);
      });
    return () => {
      stale = true;
    };
  }, [page]);
  useEffect(() => {
    if (!drawer) return;
    const opener = document.querySelector(".top .menu");
    const wide = matchMedia("(min-width: 1171px)");
    const close = () => setDrawer(false);
    wide.addEventListener("change", close);
    document.querySelector(".rail.visible .phone")?.focus();
    const fn = (e) => {
      if (e.key === "Escape") close();
    };
    document.addEventListener("keydown", fn);
    return () => {
      document.removeEventListener("keydown", fn);
      wide.removeEventListener("change", close);
      opener?.focus();
    };
  }, [drawer]);
  function select(id) {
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
  function move(id, delta) {
    const i = draft.children.findIndex((s) => s.id === id),
      j = i + delta;
    if (j < 0 || j >= draft.children.length) return;
    edit((d) => d.children.splice(j, 0, d.children.splice(i, 1)[0]));
    toast("Section moved to position " + (j + 1));
  }
  function addNode(parentId, type, text = "", fact) {
    const n = field(type, text);
    if (fact) n.factId = fact.id;
    if (isExperienceSection(n)) n.kind = "experience";
    if (["section", "experience", "role", "list"].includes(type)) n.children = [];
    if (type === "list") n.children.push(field("bullet"));
    if (type === "experience") {
      n.children.push({ ...field("list"), children: [field("bullet")] });
    }
    const parent = parentId && find(draft, parentId);
    if (parentId && (!parent || !allowedEditorChildren(parent).includes(type))) return;
    edit((d) => {
      if (parentId) {
        const p = find(d, parentId);
        (p.children ??= []).push(n);
      } else d.children.push(n);
    });
    select(n.id);
    const target = type === "list" ? n.children[0].id : n.id;
    setTimeout(() => document.getElementById("field-" + target)?.focus(), 300);
  }
  async function copy(value) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      toast("Copied");
    } catch {
      setError("Select the text and copy it manually.");
    }
  }
  async function act(tool, args, after, notice = "Saved") {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await call(tool, args);
      after?.(result);
      setModal(null);
      if (notice) toast(notice);
    } catch (e) {
      if (modal) setError(e.message);
      else toast(e.message);
    } finally {
      setBusy(false);
    }
  }
  const anchor = (d) => ({ id: d.id, revision: d.revision });
  const modalDraft = modal?.draft || draft;
  const createDraft = () => {
    setTemplate(library[0].design);
    show("New draft");
  };
  const remove = (collection, item) =>
    show(
      "Delete " +
        {
          drafts: "resume",
          folders: "folder",
          templates: "template",
          facts: "fact",
        }[collection],
      { collection, item },
    );
  function submit(data) {
    const {
      name,
      folderId: destination,
      text,
      category,
      slug,
      instruction,
    } = Object.fromEntries(data);
    const item = modal.item;
    switch (modal.kind) {
      case "New folder":
      case "Rename folder":
        return act("folder_save", { id: item?.id, name }, (s) =>
          go("Resumes", item?.id || s.folders.at(-1).id),
        );
      case "New draft":
        return act(
          "draft_save",
          {
            name,
            folderId: folder.id,
            children: startContent(),
            design: template,
          },
          (s) => open(s.drafts.at(-1)),
          "Draft created",
        );
      case "Fork resume":
        return act(
          "draft_fork",
          { ...anchor(modalDraft), name },
          (s) => open(s.drafts.at(-1)),
          "Private variation created",
        );
      case "Resume settings":
        return act(
          "draft_save",
          { ...draftInput(modalDraft), name, folderId: destination },
          () => setFolderId(destination),
        );
      case "Save template":
        return act("template_save", { id: item?.id, name, design: template });
      case "Save fact":
        return act("fact_save", { id: item?.id, text, category });
      case "Publish resume":
        return act(
          "publish",
          { ...anchor(modalDraft), slug },
          null,
          "Published at /r/" + slug,
        );
      case "Restore revision":
        return act(
          "restore",
          { ...anchor(modalDraft), fromRevision: item.revision },
          () => setUndo([]),
          "Restored as a new revision",
        );
      case "New section":
        addNode(null, "section", name);
        close();
        return;
      case "Rename section": {
        const label = name.trim();
        if (!label) return setError("Enter a section name.");
        edit((d) => {
          const node = find(d, item.id);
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
          { ...modal.args, blockIds: data.getAll("merge").map(JSON.parse) },
          () => setTab("Content"),
          "Merged selected changes",
        );
      case "Revoke access":
        return act(
          "revoke",
          { id: item.id },
          () => setGrants((gs) => gs.filter((g) => g.id !== item.id)),
          "Access revoked",
        );
      default:
        if (modal.collection)
          return act(
            "remove",
            { collection: modal.collection, id: item.id },
            (s) => {
              if (modal.collection === "folders")
                go("Resumes", s.folders[0]?.id);
              if (modal.collection === "drafts" && item.id === draftId) {
                setDraftId(null);
                go("Resumes");
              }
            },
            "Removed",
          );
    }
  }
  function renderDialog() {
    if (!modal) return;
    const { kind, item } = modal,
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
      if (modal.collection)
        return (
          <>
            <p>
              Delete {item.name || item.category}? This cannot be undone.
              {modal.collection === "facts"
                ? " Text already copied into resumes will stay in place."
                : ""}
            </p>
            {save("Confirm deletion")}
          </>
        );
      switch (kind) {
        case "New folder":
        case "Rename folder":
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
              {nameInput(item.text, "Work experience")}
              {save("Rename section")}
            </>
          );
        case "Resume settings":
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
              {nameInput(item?.name, "Template name")}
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
                  defaultValue={item?.category || modal.category}
                  placeholder="Research"
                />
              </label>
              <label>
                Fact or story
                <textarea
                  name="text"
                  rows="5"
                  required
                  defaultValue={item?.text || modal.text}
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
                Restore revision {item.revision} as a new revision? Your current
                revision stays in history.
              </p>
              <div className="snippet">
                {nodes(item).map((n) => (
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
                Disconnect {item.client_name}? This stops future access through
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
                      <del>{c.localRichText ? serializeInlineMarkdown(c.localRichText) : String(c.local)}</del>
                      <ins>{c.incomingRichText ? serializeInlineMarkdown(c.incomingRichText) : String(c.incoming)}</ins>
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
  async function copyBlock(id) {
    if (dirty) {
      toast("Wait for this edit to save before copying.");
      return;
    }
    const value = blockReference(draft, id);
    try {
      await navigator.clipboard.writeText(value);
      toast("Block ID copied · Paste into your connected agent");
    } catch {
      window.prompt("Copy this resume block ID", value);
    }
  }
  function editField(s, n, siblings, i, hidden = false) {
    const child = i !== undefined,
      active = selected === n.id,
      textLabel = itemLabel(n.type);
    const props = {
      id: "field-" + n.id,
      "aria-label": textLabel,
      maxLength: 10000,
      placeholder: n.type === "role" ? "Software Engineer" : "Add " + textLabel.toLowerCase(),
      onFocus: () => setSelected(n.id),
    };
    function change(key, value) {
      edit((d) => {
        const node = find(d, n.id);
        if (value === undefined) delete node[key];
        else node[key] = value;
      }, n.id + ":" + key);
    }
    return (
      <div key={n.id} className={"edit-field " + (active ? "chosen" : "")} id={n.type === "list" ? props.id : undefined} tabIndex={n.type === "list" ? -1 : undefined}>

        <div className="row between">
          <label htmlFor={n.type === "list" ? undefined : props.id}>
            {textLabel}
            {n.hidden && " · Hidden"}
          </label>
          <div className="row controls">
            {n.type === "section" && (
              <button type="button" className="link" onClick={() => show("Rename section", { item: n })}>
                Rename section
              </button>
            )}
            {!active && !hidden && (
              <Icon icon={Clipboard} label="Copy block ID" disabled={dirty} onClick={() => copyBlock(n.id)} />
            )}
            {child &&
              [-1, 1].map((delta) => (
                <Icon
                  key={delta}
                  icon={delta < 0 ? ArrowUp : ArrowDown}
                  label={"Move " + textLabel.toLowerCase() + (delta < 0 ? " up" : " down")}
                  disabled={!siblings[i + delta]}
                  onClick={() => edit((d) => moveSibling(d.children, n.id, delta))}
                />
              ))}
            <Icon
              icon={Trash2}
              label={"Remove " + textLabel.toLowerCase() + (n.children?.length ? " and its contents" : "")}
              onClick={() => {
                const path = nodePath(draft.children, n.id);
                const parentId = path.at(-2)?.id;
                edit((d) => {
                  const list = parentId ? find(d, parentId).children : d.children;
                  const index = list.findIndex((x) => x.id === n.id);
                  if (index >= 0) list.splice(index, 1);
                });
                setSelected(parentId || null);
                toast("Removed. Undo to bring it back.");
              }}
            />
          </div>
        </div>
        {n.type === "section" ? (
          <button id={props.id} type="button" className="editor-section-name" onClick={() => show("Rename section", { item: n })}>
            {n.text || "Untitled section"}
          </button>
        ) : n.type !== "list" || n.text ? (
          <InlineField
            {...props}
            node={n}
            active={active}
            rows={n.type === "role" ? 1 : 2}
            multiline={["paragraph", "bullet", "role"].includes(n.type)}
            onText={(plain, richText) => edit((d) => {
              const node = find(d, n.id);
              node.text = plain;
              node.richText = richText;
            }, n.id)}
          />
        ) : null}
        {n.type === "role" && nodePath(draft.children, n.id).at(-2)?.type === "experience" && (
          <label className="editor-role-dates">
            Dates
            <input aria-label="Role dates" maxLength={100} value={n.dates ?? ""} onChange={(event) => change("dates", event.target.value || undefined)} placeholder="Jan 2025 – Present" />
          </label>
        )}
        {active && (
          <>
            <StyleOverrides node={n} change={change} />
            <div className="row between field-tools">
              {n.type !== "list" && (
                <button className="link" disabled={!n.text.trim()} onClick={() => show("Save fact", { text: n.text, category: s.text })}>
                  Add to knowledge base
                </button>
              )}
              <button
                className="primary"
                disabled={dirty || hidden}
                title="Copy resume, revision and block ID for your agent"
                onClick={() => copyBlock(n.id)}
              >
                <Clipboard size={14} />
                Copy block ID
              </button>
            </div>
          </>
        )}
      </div>
    );
  }

  function addChildControls(s, parent) {
    const allowed = allowedEditorChildren(parent);
    if (!allowed.length) return null;
    return (
      <div className="row editor-add-child">
        {allowed.length === 1 ? (
          <button type="button" className="link" onClick={() => addNode(parent.id, allowed[0])}>
            + Add {itemLabel(allowed[0]).toLowerCase()}
          </button>
        ) : (
          <select aria-label={parent.id === s.id ? "Add item" : "Add item to " + itemLabel(parent.type).toLowerCase()} value="" onChange={(event) => addNode(parent.id, event.target.value)}>
            <option value="" disabled>+ Add item</option>
            {allowed.map((type) => (
              <option key={type} value={type}>{itemLabel(type)}</option>
            ))}
          </select>
        )}
        {allowed.includes("bullet") && (
          <button type="button" className="link" onClick={() => show("Insert fact", { section: parent.id })}>
            Insert fact
          </button>
        )}
      </div>
    );
  }

  function renderBranch(s, parent, inheritedHidden) {
    const siblings = parent.children || [];
    return siblings.map((n, i) => {
      const hidden = inheritedHidden || n.hidden;
      const group = ["experience", "list"].includes(n.type) || n.type === "role" && parent.type === "experience" || n.children?.length;
      if (!group) return editField(s, n, siblings, i, hidden);
      const expanded = !collapsedGroups.has(n.id);
      return (
        <section key={n.id} className="editor-branch">
          <button
            type="button"
            className="row editor-branch-toggle"
            aria-expanded={expanded}
            aria-controls={"branch-" + n.id}
            onClick={() => {
              setSelected(n.id);
              setCollapsedGroups((previous) => {
                const next = new Set(previous);
                if (next.has(n.id)) next.delete(n.id);
                else next.add(n.id);
                return next;
              });
            }}
          >
            {expanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
            <span className="truncate">
              {n.type === "list"
                ? "Bullet list · " + (n.children?.length ?? 0)
                : richTextForNode(n).map((run) => run.text).join("") || itemLabel(n.type)}
            </span>
          </button>
          <div id={"branch-" + n.id} className="editor-branch-body" hidden={!expanded}>
            {editField(s, n, siblings, i, hidden)}
            {renderBranch(s, n, hidden)}
            {(n.type !== "role" || parent.type === "experience") && addChildControls(s, n)}
          </div>
        </section>
      );
    });
  }

  function content() {
    const suggestions = new Set(
      experienceGroupingSuggestions(draft.children).map(({ sectionId }) => sectionId),
    );
    return (
      <>
        <Reorder.Group
          axis="y"
          values={draft.children.map((n) => n.id)}
          onReorder={(order) =>
            edit(
              (d) => (d.children = order.map((id) => find(d, id))),
              "reorder",
            )
          }
          className="outline"
        >
          {draft.children.map((s, i) => (
            <Block
              key={s.id}
              id={s.id}
              dragging={setDragging}
              first={i === 0}
              last={i === draft.children.length - 1}
              label={s.type === "header" ? "Contact details" : s.text || "Untitled section"}
              open={section?.id === s.id}
              toggle={() => setSelected(section?.id === s.id ? null : s.id)}
              move={(delta) => move(s.id, delta)}
            >
              {editField(s, s, undefined, undefined, s.hidden)}
              {suggestions.has(s.id) && (
                <details className="editor-grouping">
                  <summary>Grouping suggestion</summary>
                  <p>Group the clearly labeled employers, roles and bullet lists. Unclear blocks stay where they are.</p>
                  <button
                    type="button"
                    className="link"
                    onClick={() => {
                      edit((d) => { d.children = normalizeExperienceTree(d.children, { sectionId: s.id }); });
                      toast("Grouped work experience. Undo to revert.");
                    }}
                  >
                    Apply grouping
                  </button>
                </details>
              )}
              {renderBranch(s, s, s.hidden)}
              {addChildControls(s, s)}
            </Block>
          ))}
        </Reorder.Group>
        <button className="line" onClick={() => show("New section")}>
          <Plus size={16} />
          Add section
        </button>
      </>
    );
  }
  function historyPane() {
    return (
      <>
        {draft.origin && (
          <small>
            Forked from{" "}
            {drafts.find((d) => d.id === draft.origin.draftId)?.name ||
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
                  toast(e.message);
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
  function designPane() {
    return (
      <>
        <h3>Template</h3>
        <TemplateBrowser
          library={library}
          value={draft.design}
          change={(v) =>
            edit((d) => {
              d.design = { ...v };
            })
          }
        />
        <Portrait
          draft={draft}
          change={(photo) =>
            edit((d) => {
              d.photo = photo;
            })
          }
        />
        <Design
          value={draft.design}
          change={(patch) =>
            edit((d) => Object.assign(d.design, patch), "design")
          }
        />
        <button
          className="line"
          onClick={() => {
            setTemplate(draft.design);
            show("Save template");
          }}
        >
          Save as new template
        </button>
        <button
          className="line"
          onClick={async () => {
            const { latex } = await import("../packages/latex/index.mjs");
            const link = document.createElement("a");
            link.href = URL.createObjectURL(
              new Blob([latex(draft)], { type: "application/x-tex" }),
            );
            link.download = draft.name + ".tex";
            link.click();
            setTimeout(() => URL.revokeObjectURL(link.href), 5000);
          }}
        >
          Export LaTeX
        </button>
        <label>
          Import design from a Resume AI .tex file
          <input
            type="file"
            accept=".tex"
            onChange={async (e) => {
              const file = e.target.files[0];
              if (!file) return;
              try {
                const { importTemplate } =
                  await import("../packages/latex/index.mjs");
                const design = importTemplate(await file.slice(0, 4096).text());
                edit((d) => {
                  d.design = design;
                });
              } catch (err) {
                toast(err.message);
              }
            }}
          />
        </label>
        {node && (
          <div className="snippet stack">
            <h3 className="truncate">Override · {node.text || node.type}</h3>
            <label>
              Type size
              <input
                type="range"
                min="8"
                max="20"
                value={
                  node.style?.size ?? section.style?.size ?? draft.design.size
                }
                onChange={(e) =>
                  edit((d) => {
                    const x = find(d, node.id);
                    x.style = { ...x.style, size: +e.target.value };
                  }, "size")
                }
              />
              {node.style?.size ?? section.style?.size ?? draft.design.size} pt
            </label>
            <button
              className="line"
              onClick={() => edit((d) => delete find(d, node.id).style)}
            >
              Reset override
            </button>
          </div>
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
                      onClick={() => remove("templates", t)}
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
            <button
              className="line export"
              onClick={async () => {
                await document.fonts.ready;
                window.print();
              }}
              aria-label="Export PDF"
            >
              <FileDown size={16} />
              <span>Export PDF</span>
            </button>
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
      {saveError && (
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
                  setDraftId(s.drafts.at(-1).id);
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
                {["Content", "Design", "History"].map((k) => (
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
                    ? designPane()
                    : historyPane()}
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
