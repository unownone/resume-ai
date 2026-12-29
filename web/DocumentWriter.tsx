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
import {
  surface,
  offsets,
  focusWriting,
  usePageEditing,
} from "./WritingField.tsx";
export { focusWriting } from "./WritingField.tsx";
import { decorate, replaceText, relocate, putRuns } from "./document-edit.ts";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import "./writer.css";

export function DocumentWriter({
  draft,
  edit,
  hidden,
  phone,
  toggle,
  active,
  select,
  review,
  undo,
  redo,
}: {
  draft: ResumeDraft;
  edit: (fn: (d: ResumeDraft) => void, key?: string) => void;
  active: string;
  select: (id: string) => void;
  hidden: boolean;
  phone: boolean;
  toggle: () => void;
  review: boolean;
  undo?: () => void;
  redo?: () => void;
}) {
  const [menu, setMenu] = useState(false),
    [outline, setOutline] = useState(false),
    [entry, setEntry] = useState("");
  const drag = useRef("");
  const all = walkNodes(draft.children);
  const get = (d: ResumeDraft, id: string) => nodePath(d.children, id).at(-1)!;
  const path = nodePath(draft.children, active),
    n = path.at(-1),
    siblings = path.at(-2)?.children ?? draft.children;
  const visible = all.filter(
    (x) =>
      x.type !== "list" &&
      !nodePath(draft.children, x.id).some((a) => a.hidden),
  );
  const entryNode = visible.find((x) => x.id === entry);
  const blank = visible.filter((x) => !x.text.trim());
  function jump(id: string) {
    setOutline(false);
    setMenu(false);
    select(id);
    if (surface(id)) {
      setEntry("");
      focusWriting(id);
    } else {
      setEntry(id);
      requestAnimationFrame(() =>
        document.getElementById("write-entry")?.focus(),
      );
    }
  }
  function mark(id: string, m: InlineMark) {
    const el = surface(id),
      range = el && offsets(el);
    if (range && range[0] < range[1])
      edit((d) => decorate(get(d, id), range[0], range[1], m));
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

    const target =
      type === "list" || (type === "section" && text !== "Custom section")
        ? child.children![0].id
        : child.id;
    setMenu(false);
    setOutline(false);
    setEntry(target);
    select(target);
    requestAnimationFrame(() =>
      document.getElementById("write-entry")?.focus(),
    );
  }
  function enter(id: string, start: number, end: number) {
    const current = get(draft, id),
      parent = nodePath(draft.children, id).at(-2);
    if (
      current.type === "experience" &&
      !current.children?.some((c) => c.type === "role")
    ) {
      insert(current, "role");
      return;
    }
    if (current.type === "bullet" && current.text.trim()) {
      const child = field("bullet"),
        runs = richTextForNode(current);
      putRuns(child, sliceInlineRuns(runs, end));
      edit((d) => {
        putRuns(get(d, id), sliceInlineRuns(runs, 0, start));
        const group = parent ? get(d, parent.id).children! : d.children;
        group.splice(group.findIndex((x) => x.id === id) + 1, 0, child);
      });
      select(child.id);
      setEntry(child.id);
      requestAnimationFrame(() =>
        document.getElementById("write-entry")?.focus(),
      );
      return;
    }
    const following = visible[visible.indexOf(current) + 1];
    if (following) jump(following.id);
    else setOutline(true);
  }
  const bar = usePageEditing({
    nodes: all,
    undo,
    redo,
    enter,
    mark,
    drag: () => drag.current,
    move: (id, target, after) =>
      edit((d) => relocate(d.children, id, target, after)),
    change: (id, value, pos) => {
      edit((d) => replaceText(get(d, id), value, pos), id);
      if (!value.trim()) jumpEmpty(id);
    },
  });
  function jumpEmpty(id: string) {
    setEntry(id);
    requestAnimationFrame(() =>
      document.getElementById("write-entry")?.focus(),
    );
  }
  const label = (x: ResumeNode) =>
    x.type === "paragraph"
      ? nodePath(draft.children, x.id).at(-2)?.text || "Paragraph"
      : itemLabel(x.type);
  return (
    <div ref={bar} className="write-tools">
      <div className="write-bar">
        <Button
          size="sm"
          variant="ghost"
          onClick={toggle}
          aria-expanded={!hidden && !review}
        >
          {hidden || review ? <PanelLeftOpen /> : <PanelLeftClose />}
          {hidden || review ? "Show fields" : "Hide fields"}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          aria-expanded={outline}
          onClick={() => {
            setOutline(!outline);
            setMenu(false);
            setEntry("");
          }}
        >
          <Plus />
          Add
        </Button>
        {n && visible.includes(n) && (
          <Button
            size="sm"
            variant="ghost"
            title="Drag onto a matching block or click for actions"
            draggable
            onDragStart={(e) => {
              drag.current = active;
              e.dataTransfer.setData("application/x-resume-block", active);
            }}
            onDragEnd={() => {
              drag.current = "";
              document
                .querySelectorAll("[data-write-drop]")
                .forEach((el) => el.removeAttribute("data-write-drop"));
            }}
            aria-expanded={menu}
            onClick={() => {
              setMenu(!menu);
              setOutline(false);
              setEntry("");
            }}
          >
            <GripVertical />
            {itemLabel(n.type)}
          </Button>
        )}
        {hidden && !phone && (
          <>
            <Button variant="ghost" size="sm" disabled={!undo} onClick={undo}>
              Undo
            </Button>
            <Button variant="ghost" size="sm" disabled={!redo} onClick={redo}>
              Redo
            </Button>
          </>
        )}
      </div>
      {entryNode ? (
        <div className="write-options">
          <Input
            id="write-entry"
            value={richTextForNode(entryNode)
              .map((r) => r.text)
              .join("")}
            aria-label={"Enter " + label(entryNode)}
            placeholder={label(entryNode)}
            onChange={(e) =>
              edit(
                (d) =>
                  replaceText(
                    get(d, entry),
                    e.target.value,
                    e.target.selectionStart ?? undefined,
                  ),
                entry,
              )
            }
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                e.preventDefault();
                enter(
                  entry,
                  e.currentTarget.selectionStart ?? 0,
                  e.currentTarget.selectionEnd ?? 0,
                );
              }
              if (e.key === "Escape") setEntry("");
            }}
          />
          <Button
            size="sm"
            onClick={() => {
              setEntry("");
              focusWriting(entry);
            }}
          >
            Done
          </Button>
        </div>
      ) : outline ? (
        <div className="write-options">
          {blank.map((x) => (
            <Button
              size="sm"
              variant="ghost"
              key={x.id}
              onClick={() => jump(x.id)}
            >
              {label(x)}
            </Button>
          ))}
          {["Experience", "Education", "Skills", "Projects", "Custom section"]
            .filter((t) => !draft.children.some((x) => x.text === t))
            .map((t) => (
              <Button
                size="sm"
                variant="ghost"
                key={t}
                onClick={() => insert(undefined, "section", t)}
              >
                <Plus />
                {t}
              </Button>
            ))}
        </div>
      ) : menu && n ? (
        <div className="write-options">
          {[-1, 1].map((delta) => (
            <Button
              key={delta}
              variant="ghost"
              size="icon-sm"
              disabled={!siblings[siblings.indexOf(n) + delta]}
              aria-label={delta < 0 ? "Move up" : "Move down"}
              onClick={() =>
                edit((d) => moveSibling(d.children, active, delta))
              }
            >
              {delta < 0 ? <ArrowUp /> : <ArrowDown />}
            </Button>
          ))}
          {allowedEditorChildren(n).map((t) => (
            <Button
              variant="ghost"
              size="sm"
              key={t}
              onClick={() => insert(n, t)}
            >
              <Plus />
              {itemLabel(t)}
            </Button>
          ))}
          {n.type === "role" && (
            <Input
              aria-label="Role dates"
              placeholder="Dates"
              value={n.dates ?? ""}
              maxLength={100}
              onChange={(e) =>
                edit((d) => {
                  get(d, active).dates = e.target.value;
                }, active + "dates")
              }
            />
          )}
        </div>
      ) : (
        hidden &&
        blank.length > 0 &&
        !visible.some((x) => x.type !== "section" && x.text.trim()) && (
          <div className="write-options">
            {blank.slice(0, 3).map((x) => (
              <Button
                key={x.id}
                variant="ghost"
                size="sm"
                onClick={() => jump(x.id)}
              >
                <Plus />
                {label(x)}
              </Button>
            ))}
          </div>
        )
      )}
    </div>
  );
}
