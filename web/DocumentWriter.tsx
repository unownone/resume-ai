import { useState, useRef } from "react";
import { Button, Input } from "@unownone/destiny";
import { ArrowDown, ArrowUp, Plus, GripVertical } from "lucide-react";
import type {
  ResumeNode,
  ResumeDraft,
  InlineMark,
} from "../packages/domain/types.ts";
import {
  richTextForNode,
  sliceInlineRuns,
} from "../packages/domain/rich-text.ts";
import {
  itemLabel,
  nodePath,
  walkNodes,
  moveSibling,
  allowedEditorChildren,
} from "./editor-tree.ts";
import { field } from "./workspace-content.ts";
import { compose } from "./Preview.tsx";
import { WritingField, offsets } from "./WritingField.tsx";
import { decorate, replaceText, relocate, putRuns } from "./document-edit.ts";
import "./writer.css";

export function focusWriting(id: string) {
  requestAnimationFrame(() => {
    const el = document.querySelector<HTMLElement>(
      '[data-write-id="' + CSS.escape(id) + '"]',
    );
    el?.focus({ preventScroll: true });
    el?.scrollIntoView({ block: "nearest" });
  });
}
export function DocumentWriter({
  draft,
  edit,
  exit,
  preview,
  undo,
  redo,
  review,
}: {
  draft: ResumeDraft;
  edit: (fn: (d: ResumeDraft) => void, key?: string) => void;
  exit: (id?: string) => void;
  preview: () => void;
  undo?: () => void;
  redo?: () => void;
  review: boolean;
}) {
  const [menu, setMenu] = useState(""),
    [active, setActive] = useState(""),
    [outline, setOutline] = useState(false);
  const [selection, setSelection] = useState(false);
  const drag = useRef("");
  // Give empty slots their real template typography without storing placeholders.
  function slots(nodes: ResumeNode[]): ResumeNode[] {
    return nodes.map((n) => ({
      ...n,
      ...(!n.text.trim() && n.type !== "list"
        ? { text: "…", richText: undefined }
        : {}),
      children: n.children && slots(n.children),
    }));
  }
  const rows = new Map(
    compose(slots(draft.children), {
      font: "Instrument Sans",
      gap: 14,
      size: 11,
      color: "#006b58",
      align: "left",
      margin: 16,
      paper: "A4",
      ...draft.design,
    })
      .groups.flatMap((group) =>
        group.flatMap((row) =>
          row.inlineHeading ? [row, row.inlineHeading] : [row],
        ),
      )
      .map((row) => [row.id, row]),
  );
  const all = walkNodes(draft.children);
  const get = (d: ResumeDraft, id: string) => nodePath(d.children, id).at(-1)!;
  function mark(m: InlineMark) {
    const el = document.querySelector<HTMLElement>(
      '[data-write-id="' + CSS.escape(active) + '"]',
    );
    const range = el && offsets(el);
    if (range && range[0] < range[1])
      edit((d) => decorate(get(d, active), range[0], range[1], m));
  }
  function insert(
    parent: ResumeNode | undefined,
    type: ResumeNode["type"],
    text = "",
  ) {
    const child = field(type, text);
    if (type === "section") {
      child.children =
        text === "Experience"
          ? [
              {
                ...field("experience"),
                children: [{ ...field("list"), children: [field("bullet")] }],
              },
            ]
          : [field("paragraph")];
      if (text === "Experience") child.kind = "experience";
    }
    if (type === "list") child.children = [field("bullet")];
    if (type === "role")
      child.children = [{ ...field("list"), children: [field("bullet")] }];
    if (type === "experience")
      child.children = [
        {
          ...field("role"),
          children: [{ ...field("list"), children: [field("bullet")] }],
        },
      ];
    edit((d) => {
      if (parent) {
        const target = get(d, parent.id);
        if (
          type === "role" &&
          target.type === "experience" &&
          target.children?.length === 1 &&
          target.children[0].type === "list" &&
          !target.children[0].hidden &&
          target.children[0].children?.length === 1 &&
          !target.children[0].children[0].text &&
          !target.children[0].children[0].hidden
        ) {
          child.children = target.children;
          target.children = [child];
        } else (target.children ??= []).push(child);
      } else d.children.push(child);
    });
    setMenu("");
    setOutline(false);
    focusWriting(
      type === "list" || (type === "section" && text !== "Custom section")
        ? child.children![0].id
        : child.id,
    );
  }
  function render(n: ResumeNode): React.ReactNode {
    if (n.hidden) return null;
    if (n.type === "list")
      return (
        <div key={n.id}>
          {n.children?.map(render)}
          {!n.children?.length && (
            <Button onClick={() => insert(n, "bullet")}>Add bullet</Button>
          )}
        </div>
      );
    const id = n.id,
      row = rows.get(id);
    const path = nodePath(draft.children, id),
      parent = path.at(-2),
      siblings = parent?.children ?? draft.children;
    const i = siblings.indexOf(n);
    const hint =
      n.type === "paragraph"
        ? "Write about " + (parent?.text.toLowerCase() || "your experience")
        : n.type === "bullet"
          ? "Describe an achievement"
          : n.type === "contact"
            ? "Email · Phone · Location"
            : itemLabel(n.type);
    function next() {
      const el = document.querySelector<HTMLElement>(
        '[data-write-id="' + CSS.escape(id) + '"]',
      );
      if (!el) return;
      if (
        n.type === "experience" &&
        n.text.trim() &&
        !n.children?.some((c) => c.type === "role")
      ) {
        insert(n, "role");
        return;
      }
      if (n.type === "bullet" && n.text.trim()) {
        const [start, end] = offsets(el) ?? [n.text.length, n.text.length];
        const child = field("bullet"),
          runs = richTextForNode(n);
        putRuns(child, sliceInlineRuns(runs, end));
        edit((d) => {
          putRuns(get(d, id), sliceInlineRuns(runs, 0, start));
          (parent ? get(d, parent.id).children! : d.children).splice(
            i + 1,
            0,
            child,
          );
        });
        focusWriting(child.id);
        return;
      }
      const fields = Array.from(
        document.querySelectorAll<HTMLElement>(".writing-field,.writing-dates"),
      );
      (
        fields[fields.indexOf(el) + 1] ?? document.getElementById("write-add")
      )?.focus();
    }
    return (
      <div className="write-group" key={id}>
        <div
          className="write-row"
          data-kind={n.type}
          onDragOver={(e) => {
            if (
              drag.current &&
              all.find((x) => x.id === drag.current)?.type === n.type
            ) {
              e.preventDefault();
              const b = e.currentTarget.getBoundingClientRect();
              e.currentTarget.dataset.drop =
                e.clientY > b.top + b.height / 2 ? "after" : "before";
            }
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node))
              delete e.currentTarget.dataset.drop;
          }}
          onDrop={(e) => {
            e.preventDefault();
            const after = e.currentTarget.dataset.drop === "after";
            delete e.currentTarget.dataset.drop;
            const from = drag.current;
            if (from) edit((d) => relocate(d.children, from, id, after));
          }}
        >
          <Button
            size="icon-sm"
            variant="ghost"
            type="button"
            className="write-handle"
            aria-label={itemLabel(n.type) + " actions"}
            title={"Move or edit " + itemLabel(n.type)}
            draggable
            aria-expanded={menu === id}
            onDragStart={(e) => {
              drag.current = id;
              e.dataTransfer.setData("application/x-resume-block", id);
              e.dataTransfer.effectAllowed = "move";
            }}
            onDragEnd={() => {
              drag.current = "";
              document
                .querySelectorAll(".write-row[data-drop]")
                .forEach((x) => x.removeAttribute("data-drop"));
            }}
            onClick={() => setMenu(menu === id ? "" : id)}
          >
            <GripVertical aria-hidden="true" />
          </Button>
          <div className="write-line" style={row?.style}>
            {n.type === "bullet" && <span>{row?.marker ?? "•"}</span>}
            <WritingField
              node={n}
              hint={hint}
              activate={() => {
                setActive(id);
                setSelection(false);
                setMenu("");
              }}
              selection={() =>
                setSelection(!!window.getSelection()?.toString())
              }
              change={(value, caret) =>
                edit((d) => replaceText(get(d, id), value, caret), id)
              }
              mark={mark}
              next={next}
            />
            {n.type === "role" && (
              <Input
                className="writing-dates"
                aria-label="Role dates"
                placeholder="Dates"
                value={n.dates ?? ""}
                maxLength={100}
                onChange={(e) =>
                  edit((d) => {
                    get(d, id).dates = e.target.value;
                  }, id + "dates")
                }
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    const list = Array.from(
                      document.querySelectorAll<HTMLElement>(
                        ".writing-field,.writing-dates",
                      ),
                    );
                    list[list.indexOf(e.currentTarget) + 1]?.focus();
                  }
                }}
              />
            )}
            {n.trailingDetail?.text && <span>{n.trailingDetail.text}</span>}
          </div>
        </div>
        {menu === id && (
          <div className="write-actions">
            {[-1, 1].map((delta) => (
              <Button
                key={delta}
                size="icon-sm"
                variant="ghost"
                aria-label={delta < 0 ? "Move up" : "Move down"}
                disabled={!siblings[i + delta]}
                onClick={() => edit((d) => moveSibling(d.children, id, delta))}
              >
                {delta < 0 ? <ArrowUp /> : <ArrowDown />}
              </Button>
            ))}
            {allowedEditorChildren(n).map((t) => (
              <Button
                key={t}
                size="sm"
                variant="ghost"
                onClick={() => insert(n, t)}
              >
                <Plus />
                {itemLabel(t)}
              </Button>
            ))}
            <Button
              variant="ghost"
              size="sm"
              onClick={() => exit(id)}
              disabled={review}
            >
              More options
            </Button>
          </div>
        )}
        {n.type === "experience" &&
          !n.children?.some((c) => c.type === "role") && (
            <Button size="sm" variant="ghost" onClick={() => insert(n, "role")}>
              <Plus />
              Job title and dates
            </Button>
          )}
        {n.children?.map(render)}
        {n.kind === "experience" && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => insert(n, "experience")}
          >
            <Plus />
            Add employer
          </Button>
        )}
      </div>
    );
  }
  return (
    <div
      className="writer"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          setMenu("");
          setOutline(false);
        }
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
          e.preventDefault();
          (e.shiftKey ? redo : undo)?.();
        }
      }}
    >
      <div className="write-tools">
        {selection && (
          <div onMouseDown={(e) => e.preventDefault()}>
            {(["bold", "italic", "underline", "strike"] as const).map((m) => (
              <Button key={m} variant="ghost" size="sm" onClick={() => mark(m)}>
                {m}
              </Button>
            ))}
          </div>
        )}
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setOutline(!outline)}
          aria-expanded={outline}
        >
          Sections
        </Button>
        <Button variant="ghost" size="sm" disabled={!undo} onClick={undo}>
          Undo
        </Button>
        <Button variant="ghost" size="sm" disabled={!redo} onClick={redo}>
          Redo
        </Button>
        {!review && (
          <>
            <Button variant="ghost" size="sm" onClick={() => exit(active)}>
              Fields
            </Button>
            <Button size="sm" onClick={preview}>
              Preview
            </Button>
          </>
        )}
      </div>
      {outline && (
        <div className="write-options">
          {draft.children
            .filter((x) => !x.hidden)
            .map((x) => (
              <Button
                variant="ghost"
                key={x.id}
                onClick={() => {
                  setOutline(false);
                  focusWriting(x.id);
                }}
              >
                {x.text || itemLabel(x.type)}
              </Button>
            ))}
          {["Experience", "Education", "Skills", "Projects", "Custom section"]
            .filter((t) => !draft.children.some((x) => x.text === t))
            .map((t) => (
              <Button
                key={t}
                variant="ghost"
                onClick={() => insert(undefined, "section", t)}
              >
                <Plus />
                {t}
              </Button>
            ))}
        </div>
      )}
      <div className="write-scroll">
        <div className="write-page">
          {draft.children.map(render)}
          <Button
            id="write-add"
            variant="ghost"
            onClick={() => setOutline(true)}
          >
            <Plus />
            Add section
          </Button>
        </div>
      </div>
    </div>
  );
}
