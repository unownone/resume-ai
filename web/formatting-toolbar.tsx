import { Button, Input } from "@unownone/destiny";
import {
  Bold,
  Italic,
  Link2,
  MoreHorizontal,
  Palette,
  RemoveFormatting,
  Strikethrough,
  Type,
  Underline,
} from "lucide-react";
import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { flushSync } from "react-dom";
import {
  richTextForNode,
  safeHref,
  safeInlineColor,
  safeInlineSize,
  sliceInlineRuns,
} from "../packages/domain/rich-text.ts";
import type {
  InlineMark,
  ResumeNode,
  RichTextRun,
} from "../packages/domain/types.ts";
import "./formatting-toolbar.css";

export type InlineStyle = Partial<Omit<RichTextRun, "text" | "spacePt">>;
export type PendingStyle = { id: string; offset: number; style: InlineStyle };

type SelectionSnapshot = {
  id: string;
  start: number;
  end: number;
  backward: boolean;
  runs: RichTextRun[];
};
type Property = "href" | "color" | "sizePt";
const properties = {
  href: {
    label: "Link",
    placeholder: "https://example.com",
    parse: (s: string) => safeHref(s.trim()) ?? undefined,
  },
  color: {
    label: "Text color",
    placeholder: "#123456",
    parse: (s: string) => safeInlineColor(s.trim()),
  },
  sizePt: {
    label: "Text size (pt)",
    placeholder: "12",
    parse: (s: string) => safeInlineSize(Number(s)),
  },
};
const markControls = [
  { mark: "bold", label: "Bold", icon: Bold, key: "b" },
  { mark: "italic", label: "Italic", icon: Italic, key: "i" },
  { mark: "underline", label: "Underline", icon: Underline, key: "u" },
  {
    mark: "strike",
    label: "Strikethrough",
    icon: Strikethrough,
    key: undefined,
  },
] as const;
const clearStyle: InlineStyle = {
  bold: undefined,
  italic: undefined,
  underline: undefined,
  strike: undefined,
  href: undefined,
  color: undefined,
  sizePt: undefined,
};

export function writeSurface(id: string) {
  return document.querySelector<HTMLElement>(
    '.preview-frame [data-write-id="' + CSS.escape(id) + '"]',
  );
}

export function offsets(element: HTMLElement) {
  const selection = window.getSelection();
  if (!selection?.rangeCount) return;
  const range = selection.getRangeAt(0);
  if (!element.contains(range.commonAncestorContainer)) return;
  const prefix = range.cloneRange();
  prefix.selectNodeContents(element);
  prefix.setEnd(range.startContainer, range.startOffset);
  const start = prefix.toString().length;
  return [start, start + range.toString().length] as const;
}

function textPoint(element: HTMLElement, offset: number): [Node, number] {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const length = node.textContent?.length ?? 0;
    if (offset <= length) return [node, offset];
    offset -= length;
  }
  return [element, element.childNodes.length];
}

export function restore(
  element: HTMLElement,
  start: number,
  end: number,
  backward = false,
) {
  element.focus({ preventScroll: true });
  const selection = window.getSelection();
  selection?.setBaseAndExtent(
    ...textPoint(element, backward ? end : start),
    ...textPoint(element, backward ? start : end),
  );
}

export function FormattingToolbar({
  bar,
  actions,
  pending,
  composing,
}: {
  bar: RefObject<HTMLDivElement | null>;
  actions: RefObject<{
    nodes: ResumeNode[];
    format: (id: string, runs: RichTextRun[]) => void;
  }>;
  pending: RefObject<PendingStyle | null>;
  composing: RefObject<boolean>;
}) {
  const toolbar = useRef<HTMLDivElement>(null);
  const saved = useRef<SelectionSnapshot | null>(null);
  const dismissed = useRef(false);
  const [snapshot, setSnapshot] = useState<SelectionSnapshot | null>(null);
  const [idle, setIdle] = useState(false);
  const [more, setMore] = useState(false);
  const [prompt, setPrompt] = useState<{
    property: Property;
    value: string;
  } | null>(null);

  function closeOptions() {
    setMore(false);
    setPrompt(null);
  }

  function applyStyle(style: InlineStyle) {
    const current = saved.current;
    if (!current) return;
    const { id, start, end, backward, runs } = current;
    const node = actions.current.nodes.find((entry) => entry.id === id);
    const element = writeSurface(id);
    if (
      !node ||
      !element ||
      JSON.stringify(richTextForNode(node)) !== JSON.stringify(runs)
    ) {
      closeOptions();
      return;
    }
    closeOptions();
    if (start === end) {
      const old = pending.current;
      pending.current = {
        id,
        offset: start,
        style: {
          ...(old?.id === id && old.offset === start ? old.style : {}),
          ...style,
        },
      };
      restore(element, start, end);
      // Updating the pending style does not rerender the draft.
      setSnapshot({ ...current });
      return;
    }
    const result = [
      ...sliceInlineRuns(runs, 0, start),
      ...sliceInlineRuns(runs, start, end).map((run) => ({ ...run, ...style })),
      ...sliceInlineRuns(runs, end),
    ];
    flushSync(() => actions.current.format(id, result));
    const next = writeSurface(id);
    if (next) restore(next, start, end, backward);
  }

  function selectionRuns(current: SelectionSnapshot) {
    const { id, start, end, runs } = current;
    if (start !== end) return sliceInlineRuns(runs, start, end);
    const next = pending.current;
    const offset = Math.max(0, start - 1);
    return [
      {
        ...sliceInlineRuns(runs, offset, offset + 1)[0],
        ...(next?.id === id && next.offset === start ? next.style : {}),
      },
    ];
  }

  function useMark(mark: InlineMark) {
    if (!saved.current) return;
    const runs = selectionRuns(saved.current);
    applyStyle({
      [mark]: runs.length && runs.every((run) => run[mark]) ? undefined : true,
    });
  }

  const callbacks = useRef({ useMark, closeOptions });
  useLayoutEffect(() => {
    callbacks.current = { useMark, closeOptions };
  });
  useLayoutEffect(() => {
    let raf = 0;
    let idleTimer = 0;
    let selecting = false;
    function update() {
      const container = bar.current?.parentElement;
      const active = document.activeElement;
      if (
        !container ||
        selecting ||
        dismissed.current ||
        composing.current ||
        document.body.classList.contains("writer-dragging")
      ) {
        setSnapshot(null);
        return;
      }
      if (toolbar.current?.contains(active)) return;
      const element =
        active instanceof HTMLElement && active.hasAttribute("data-write-id")
          ? active
          : null;
      const range = element && container.contains(element) && offsets(element);
      const id = element?.dataset.writeId;
      const node = id && actions.current.nodes.find((entry) => entry.id === id);
      if (!range || !node) {
        if (saved.current) callbacks.current.closeOptions();
        saved.current = null;
        pending.current = null;
        setSnapshot(null);
        return;
      }
      if (
        pending.current &&
        (pending.current.id !== node.id ||
          pending.current.offset !== range[0] ||
          range[0] !== range[1])
      )
        pending.current = null;
      const selection = window.getSelection();
      const backward =
        !!selection &&
        !selection.isCollapsed &&
        selection.focusNode === selection.getRangeAt(0).startContainer &&
        selection.focusOffset === selection.getRangeAt(0).startOffset;
      const runs = richTextForNode(node);
      const next = {
        id: node.id,
        start: range[0],
        end: range[1],
        backward,
        runs,
      };
      const old = saved.current;
      saved.current = next;
      if (
        !old ||
        old.id !== next.id ||
        old.start !== next.start ||
        old.end !== next.end ||
        old.backward !== next.backward ||
        JSON.stringify(old.runs) !== JSON.stringify(runs)
      ) {
        callbacks.current.closeOptions();
        setSnapshot(next);
      } else {
        setSnapshot((visible) => visible ?? next);
      }
    }
    function schedule() {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(update);
    }
    function awake() {
      dismissed.current = false;
      setIdle(false);
      window.clearTimeout(idleTimer);
      idleTimer = window.setTimeout(() => setIdle(true), 2200);
      schedule();
    }
    function key(event: KeyboardEvent) {
      const target = event.target;
      const inEditor =
        target instanceof HTMLElement &&
        bar.current?.parentElement?.contains(target) &&
        !!target.closest("[data-write-id]");
      const inToolbar =
        target instanceof Node && toolbar.current?.contains(target);
      if (!inEditor && !inToolbar) return;
      if (event.isComposing || composing.current) return;
      if (event.key === "Escape") {
        const current = saved.current;
        if (!current) return;
        dismissed.current = true;
        callbacks.current.closeOptions();
        const element = writeSurface(current.id);
        if (element)
          restore(element, current.start, current.end, current.backward);
        setSnapshot(null);
        event.preventDefault();
        return;
      }
      if (inEditor && event.altKey && event.key === "F10") {
        event.preventDefault();
        awake();
        flushSync(update);
        toolbar.current?.querySelector("button")?.focus();
        return;
      }
      const control = markControls.find(
        (item) => item.key === event.key.toLowerCase(),
      );
      if (inEditor && (event.ctrlKey || event.metaKey) && control) {
        event.preventDefault();
        dismissed.current = false;
        update();
        callbacks.current.useMark(control.mark);
      }
    }
    function pickingText(event: PointerEvent) {
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        target.closest("[data-write-id]") &&
        bar.current?.parentElement?.contains(target)
      ) {
        selecting = true;
        setSnapshot(null);
      }
    }
    function pointerDone() {
      const wasSelecting = selecting;
      selecting = false;
      if (wasSelecting) awake();
      else schedule();
    }
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, {
      attributes: true,
      attributeFilter: ["class"],
    });
    document.addEventListener("selectionchange", schedule);
    document.addEventListener("focusin", schedule);
    document.addEventListener("focusout", schedule);
    document.addEventListener("input", awake);
    document.addEventListener("pointerdown", pickingText);
    document.addEventListener("pointerup", pointerDone);
    document.addEventListener("pointercancel", pointerDone);
    document.addEventListener("keydown", key, true);
    document.addEventListener("keyup", schedule);
    document.addEventListener("compositionstart", schedule);
    document.addEventListener("compositionend", awake);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(raf);
      window.clearTimeout(idleTimer);
      document.removeEventListener("selectionchange", schedule);
      document.removeEventListener("focusin", schedule);
      document.removeEventListener("focusout", schedule);
      document.removeEventListener("input", awake);
      document.removeEventListener("pointerdown", pickingText);
      document.removeEventListener("pointerup", pointerDone);
      document.removeEventListener("pointercancel", pointerDone);
      document.removeEventListener("keydown", key, true);
      document.removeEventListener("keyup", schedule);
      document.removeEventListener("compositionstart", schedule);
      document.removeEventListener("compositionend", awake);
    };
  }, [actions, bar, composing, pending]);

  useLayoutEffect(() => {
    const element = toolbar.current;
    const canvas = bar.current?.parentElement;
    if (!snapshot || !element || !canvas) return;
    function position() {
      if (!element || !snapshot || !canvas) return;
      const field = writeSurface(snapshot.id);
      if (!field) {
        element.style.visibility = "hidden";
        return;
      }
      const selection = document.createRange();
      const offset = snapshot.backward ? snapshot.start : snapshot.end;
      selection.setStart(...textPoint(field, offset));
      selection.collapse(true);
      const caret =
        selection.getClientRects()[0] ?? field.getBoundingClientRect();
      const boundary = (
        field.closest(".preview-scroll") ?? canvas
      ).getBoundingClientRect();
      const viewport = window.visualViewport;
      const viewportLeft = viewport?.offsetLeft ?? 0;
      const viewportTop = viewport?.offsetTop ?? 0;
      const left = Math.max(boundary.left, viewportLeft) + 6;
      const right =
        Math.min(
          boundary.right,
          viewportLeft + (viewport?.width ?? window.innerWidth),
        ) - 6;
      const top = Math.max(boundary.top, viewportTop) + 6;
      const bottom =
        Math.min(
          boundary.bottom,
          viewportTop + (viewport?.height ?? window.innerHeight),
        ) - 6;
      element.style.maxWidth = Math.max(0, right - left) + "px";
      const { offsetWidth: width, offsetHeight: height } = element;
      const above = caret.top - height - 8;
      const below = caret.bottom + 8;
      const placement =
        above >= top ? above : below + height <= bottom ? below : undefined;
      const caretVisible =
        caret.bottom >= top &&
        caret.top <= bottom &&
        caret.left >= left - 6 &&
        caret.left <= right + 6;
      // A prompt remains usable when the software keyboard scrolls its field out of view.
      const promptFocused =
        element.contains(document.activeElement) &&
        document.activeElement instanceof HTMLInputElement;
      const visible =
        getComputedStyle(field).visibility !== "hidden" &&
        ((caretVisible && placement !== undefined) ||
          (promptFocused && height <= bottom - top));
      element.style.visibility = visible ? "visible" : "hidden";
      element.style.left =
        Math.max(left, Math.min(caret.left - 12, right - width)) + "px";
      element.style.top =
        (caretVisible && placement !== undefined ? placement : top) + "px";
    }
    position();
    const observer = new ResizeObserver(position);
    observer.observe(canvas);
    observer.observe(element);
    window.addEventListener("scroll", position, true);
    window.addEventListener("resize", position);
    window.visualViewport?.addEventListener("resize", position);
    window.visualViewport?.addEventListener("scroll", position);
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", position, true);
      window.removeEventListener("resize", position);
      window.visualViewport?.removeEventListener("resize", position);
      window.visualViewport?.removeEventListener("scroll", position);
    };
  }, [bar, snapshot]);

  if (!snapshot) return null;
  const runs = selectionRuns(snapshot);
  const open = (property: Property) => {
    const current = runs[0]?.[property];
    setMore(false);
    setPrompt({
      property,
      value:
        current !== undefined && runs.every((run) => run[property] === current)
          ? String(current)
          : "",
    });
  };
  const parsed = prompt && properties[prompt.property].parse(prompt.value);
  return (
    <div
      ref={toolbar}
      className="page-formatting"
      data-idle={idle && snapshot.start === snapshot.end && !more && !prompt}
      onMouseDown={(event) => {
        if (event.target instanceof Element && event.target.closest("button"))
          event.preventDefault();
      }}
    >
      <div
        role="group"
        aria-label="Format resume text"
        aria-keyshortcuts="Alt+F10"
        className="page-formatting-actions"
      >
        {markControls.map(({ mark, label, icon: Icon }) => {
          const count = runs.filter((run) => run[mark]).length;
          return (
            <Button
              key={mark}
              type="button"
              variant="ghost"
              size="icon-sm"
              title={label}
              aria-label={label}
              aria-pressed={
                count > 0 && (count === runs.length ? true : "mixed")
              }
              onClick={() => useMark(mark)}
            >
              <Icon aria-hidden="true" />
            </Button>
          );
        })}
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Link"
          aria-expanded={prompt?.property === "href"}
          title="Link"
          onClick={() => open("href")}
        >
          <Link2 aria-hidden="true" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Text color"
          aria-expanded={prompt?.property === "color"}
          title="Text color"
          onClick={() => open("color")}
        >
          <Palette aria-hidden="true" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="More formatting"
          aria-expanded={more}
          title="More formatting"
          onClick={() => {
            setPrompt(null);
            setMore(!more);
          }}
        >
          <MoreHorizontal aria-hidden="true" />
        </Button>
      </div>
      {more && (
        <div
          role="group"
          aria-label="More formatting options"
          className="page-formatting-actions"
        >
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => open("sizePt")}
          >
            <Type aria-hidden="true" /> Size
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => applyStyle(clearStyle)}
          >
            <RemoveFormatting aria-hidden="true" /> Clear formatting
          </Button>
        </div>
      )}
      {prompt && (
        <form
          className="page-formatting-properties"
          onSubmit={(event) => {
            event.preventDefault();
            if (parsed !== undefined && parsed !== null)
              applyStyle({ [prompt.property]: parsed });
          }}
        >
          <Input
            key={prompt.property}
            autoFocus
            type={prompt.property === "sizePt" ? "number" : "text"}
            min={prompt.property === "sizePt" ? 6 : undefined}
            max={prompt.property === "sizePt" ? 60 : undefined}
            step={prompt.property === "sizePt" ? "any" : undefined}
            aria-label={properties[prompt.property].label}
            placeholder={properties[prompt.property].placeholder}
            value={prompt.value}
            onChange={(event) =>
              setPrompt({ ...prompt, value: event.target.value })
            }
          />
          <Button
            type="submit"
            size="sm"
            disabled={parsed === undefined || parsed === null}
          >
            Apply
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => applyStyle({ [prompt.property]: undefined })}
          >
            Remove
          </Button>
        </form>
      )}
    </div>
  );
}
