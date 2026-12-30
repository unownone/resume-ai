import { createPortal } from "react-dom";
import { useState, useRef, useLayoutEffect } from "react";
import { Button, Input, NativeSelect, NativeSelectOption } from "@unownone/destiny";
import { ArrowDown, ArrowUp, Plus, GripVertical } from "lucide-react";
import type { ResumeNode, ResumeDraft } from "../packages/domain/types.ts";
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
import { surface, focusWriting, usePageEditing } from "./WritingField.tsx";
export { focusWriting } from "./WritingField.tsx";
import { canNest, nest, replaceText, putRuns } from "./document-edit.ts";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { startCanvasDrag, type CanvasProjection } from "./canvas-drag.ts";
import "./writer.css";

export function DocumentWriter({
  draft,
  revision,
  project,
  edit,
  hidden,
  toggle,
  active,
  select,
  review,
  undo,
  redo,
}: {
  draft: ResumeDraft;
  revision?: number;
  project: (value?: CanvasProjection) => void;
  edit: (fn: (d: ResumeDraft) => void, key?: string) => void;
  active: string;
  select: (id: string) => void;
  hidden: boolean;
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
  const destinations =
    menu && n
      ? all.filter((dest) => canNest(draft.children, n.id, dest.id))
      : [];
  function destinationLabel(dest: ResumeNode) {
    if (dest.type !== "list") return dest.text || itemLabel(dest.type);
    const parent = nodePath(draft.children, dest.id).at(-2);
    const index =
      parent?.children?.filter((c) => c.type === "list").indexOf(dest) ?? 0;
    return (parent?.text || "") + " · Bullet list " + (index + 1);
  }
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
  const cancel = useRef<(() => void) | undefined>(undefined);
  const skipClick = useRef(false);
  useLayoutEffect(
    () => () => cancel.current?.(),
    [draft, revision, hidden, review],
  );
  const { bar, formattingToolbar } = usePageEditing({
    nodes: all,
    undo,
    redo,
    enter,
    format: (id, runs) => edit((d) => putRuns(get(d, id), runs)),
    change: (id, value, pos, style) => {
      edit((d) => replaceText(get(d, id), value, pos, style), id);
      if (!value.trim()) jumpEmpty(id);
    },
  });
  const [hover, setHover] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const canvas = bar.current!.parentElement!;
    function point(e: Event) {
      if (
        drag.current ||
        !(e.target instanceof Element) ||
        e.target.closest(".page-grip")
      )
        return;
      setHover(
        e.target.closest<HTMLElement>(
          ".preview-frame .sheet-block[data-block-id]",
        ),
      );
    }
    function clear() {
      if (!drag.current) setHover(null);
    }
    function dismiss(e: Event) {
      if (
        e.target instanceof Element &&
        !e.target.closest(".write-tools,.page-grip")
      ) {
        setOutline(false);
        setMenu(false);
        setEntry("");
      }
    }
    canvas.addEventListener("pointerover", point);
    canvas.addEventListener("focusin", point);
    canvas.addEventListener("pointerleave", clear);

    window.addEventListener("resize", clear);
    document.addEventListener("pointerdown", dismiss);
    return () => {
      canvas.removeEventListener("pointerover", point);
      canvas.removeEventListener("focusin", point);
      canvas.removeEventListener("pointerleave", clear);

      window.removeEventListener("resize", clear);
      document.removeEventListener("pointerdown", dismiss);
    };
  }, [bar]);
  const frame = hover?.closest<HTMLElement>(".preview-frame");
  const source = visible.find((x) => x.id === hover?.dataset.blockId);
  const rect = hover?.getBoundingClientRect(),
    paper = frame?.getBoundingClientRect();
  const closed = hidden || review;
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
    <div
      ref={bar}
      className="write-tools"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          setOutline(false);
          setMenu(false);
          setEntry("");
        }
      }}
    >
      {formattingToolbar}
      <Button
        className="fields-edge"
        size="icon-sm"
        variant="ghost"
        onClick={() => {
          setMenu(false);
          setEntry("");
          setOutline(false);
          toggle();
        }}
        title={closed ? "Show fields" : "Hide fields"}
        aria-label={closed ? "Show fields" : "Hide fields"}
        aria-expanded={!closed}
      >
        {closed ? <PanelLeftOpen /> : <PanelLeftClose />}
      </Button>
      {closed && (
        <Button
          size="icon-sm"
          variant="ghost"
          className="fields-add"
          title="Add content"
          aria-label="Add content"
          aria-expanded={outline}
          onClick={() => {
            setOutline(!outline);
            setMenu(false);
            setEntry("");
          }}
        >
          <Plus />
        </Button>
      )}
      {frame &&
        frame.isConnected &&
        source &&
        rect &&
        paper &&
        createPortal(
          <Button
            className="page-grip"
            size="icon-sm"
            variant="ghost"
            style={{
              left: Math.max(-10, rect.left - paper.left - 26),
              top: Math.max(0, rect.top - paper.top - 3),
            }}
            aria-label={"Move or edit " + itemLabel(source.type)}
            title={
              "Drag to reorder or click for " +
              itemLabel(source.type).toLowerCase() +
              " actions"
            }
            onPointerDown={(e) => {
              if (e.button !== 0 || !e.isPrimary) return;
              skipClick.current = false;
              drag.current = source.id;
              cancel.current = startCanvasDrag(
                e.nativeEvent,
                e.currentTarget,
                draft,
                source,
                project,
                (move) => {
                  edit(move);
                  select(source.id);
                  focusWriting(source.id);
                  setMenu(false);
                  setOutline(false);
                  setEntry("");
                },
                (moved) => {
                  drag.current = "";
                  cancel.current = undefined;
                  skipClick.current = moved;
                  if (moved) setHover(null);
                },
              );
            }}
            onClick={(event) => {
              if (skipClick.current && event.detail) return;
              select(source.id);
              setMenu(!menu || active !== source.id);
              setOutline(false);
              setEntry("");
            }}
          >
            <GripVertical />
          </Button>,
          frame,
        )}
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
          <strong>{itemLabel(n.type)}</strong>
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
          {path.length > 1 && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => select(path.at(-2)!.id)}
            >
              Select {itemLabel(path.at(-2)!.type)}
            </Button>
          )}
          {destinations.length > 0 && (
            <NativeSelect
              aria-label="Move into"
              value=""
              onChange={(e) => {
                const id = e.currentTarget.value;
                if (id) edit((d) => nest(d.children, n.id, id));
              }}
            >
              <NativeSelectOption value="">Move into…</NativeSelectOption>
              {destinations.map((dest) => (
                <NativeSelectOption key={dest.id} value={dest.id}>
                  {destinationLabel(dest)}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          )}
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
