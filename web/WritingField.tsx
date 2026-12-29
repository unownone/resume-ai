import { flushSync } from "react-dom";
import { useLayoutEffect, useRef } from "react";
import type { ResumeNode, InlineMark } from "../packages/domain/types.ts";
import {
  richTextForNode,
  plainInlineText,
} from "../packages/domain/rich-text.ts";
import { itemLabel } from "./editor-tree.ts";

export function offsets(el: HTMLElement) {
  const selection = window.getSelection();
  if (!selection?.rangeCount) return;
  const r = selection.getRangeAt(0);
  if (!el.contains(r.commonAncestorContainer)) return;
  const prefix = r.cloneRange();
  prefix.selectNodeContents(el);
  prefix.setEnd(r.startContainer, r.startOffset);
  const start = prefix.toString().length;
  return [start, start + r.toString().length] as const;
}
export function surface(id: string) {
  return document.querySelector<HTMLElement>(
    '.preview-frame [data-write-id="' + CSS.escape(id) + '"]',
  );
}
export function focusWriting(id: string) {
  requestAnimationFrame(() => {
    const el = surface(id);
    el?.focus({ preventScroll: true });
    el?.scrollIntoView({ block: "nearest" });
  });
}
function restore(el: HTMLElement, start: number, end: number) {
  const locate = (offset: number): [Node, number] => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const n = walker.currentNode,
        len = n.textContent?.length ?? 0;
      if (offset <= len) return [n, offset];
      offset -= len;
    }
    return [el, el.childNodes.length];
  };
  el.focus({ preventScroll: true });
  const r = document.createRange();
  r.setStart(...locate(start));
  r.setEnd(...locate(end));
  const s = window.getSelection();
  s?.removeAllRanges();
  s?.addRange(r);
}

type Actions = {
  nodes: ResumeNode[];
  change: (id: string, value: string, pos: number) => void;
  enter: (id: string, start: number, end: number) => void;
  mark: (id: string, m: InlineMark) => void;

  undo?: () => void;
  redo?: () => void;
  drag: () => string;
  accepts: (id: string, target: string) => boolean;
  move: (id: string, target: string, after: boolean) => void;
};

// Attach only to visible, complete text runs. Never touch measurement sheets,
// export portals, split fragments, or source-vector reconstructions.
export function usePageEditing(actions: Actions) {
  const bar = useRef<HTMLDivElement>(null);
  const latest = useRef(actions);
  useLayoutEffect(() => {
    latest.current = actions;
  });
  useLayoutEffect(() => {
    const root = bar.current!.parentElement!;
    let composing = false;
    let editing: HTMLElement | null = null;
    const selector = ".preview-frame .sheet-block[data-block-id]";
    const editor = (e: Event) =>
      e.target instanceof HTMLElement
        ? e.target.closest<HTMLElement>("[data-write-id]")
        : null;
    function refresh() {
      const nodes = new Map(latest.current.nodes.map((n) => [n.id, n]));
      const blocks = Array.from(root.querySelectorAll<HTMLElement>(selector));
      const seen = new Set<string>(),
        split = new Set<string>();
      for (const b of blocks) {
        const id = b.dataset.blockId!;
        if (seen.has(id)) split.add(id);
        seen.add(id);
      }
      for (const b of blocks) {
        const id = b.dataset.blockId!,
          n = nodes.get(id),
          span = b.firstElementChild;
        if (!(span instanceof HTMLSpanElement) || span === editing) continue;
        if (
          !n ||
          split.has(id) ||
          !span.textContent ||
          span.textContent !== plainInlineText(richTextForNode(n))
        ) {
          if (span.dataset.writeId && !composing) {
            delete span.dataset.writeId;
            span.removeAttribute("contenteditable");
            span.removeAttribute("aria-label");
          }
          continue;
        }
        if (span.dataset.writeId !== id) {
          span.dataset.writeId = id;
          span.setAttribute("contenteditable", "plaintext-only");
          span.setAttribute("aria-label", itemLabel(n.type));
        }
      }
    }
    const watch = new MutationObserver(refresh);
    watch.observe(root, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    refresh();

    // Capture browser edits before React reconciles the same runs. Revert the
    // native mutations synchronously, then commit once through the draft store.
    const pending: MutationRecord[] = [];
    const mutations = new MutationObserver((records) => {
      if (editing) pending.push(...records);
    });
    function input(e: Event) {
      const el = editor(e);
      if (!el || composing) return;
      const id = el.dataset.writeId!,
        value = el.innerText.replace(/\n$/, ""),
        pos = offsets(el)?.[0] ?? value.length;
      for (const rec of [
        ...pending.splice(0),
        ...mutations.takeRecords(),
      ].reverse()) {
        if (!el.contains(rec.target)) continue;
        if (rec.type === "characterData") rec.target.nodeValue = rec.oldValue;
        else {
          rec.addedNodes.forEach((n) => {
            if (n.parentNode === rec.target) rec.target.removeChild(n);
          });
          rec.removedNodes.forEach((n) =>
            rec.target.insertBefore(n, rec.nextSibling),
          );
        }
      }
      mutations.disconnect();
      editing = null;
      flushSync(() => latest.current.change(id, value, pos));
      refresh();
      {
        const next = surface(id);
        if (
          next &&
          (document.activeElement === el ||
            document.activeElement === document.body) &&
          next.textContent === value
        )
          restore(next, pos, pos);
      }
    }
    function before(e: Event) {
      const el = editor(e);
      if (!el) return;
      const kind = (e as InputEvent).inputType;
      if (kind === "insertParagraph" || kind === "insertLineBreak") {
        e.preventDefault();
        enter(el);
        return;
      }
      if (kind === "historyUndo" || kind === "historyRedo") {
        e.preventDefault();
        (kind === "historyUndo"
          ? latest.current.undo
          : latest.current.redo)?.();
        return;
      }
      editing = el;
      mutations.observe(el, {
        subtree: true,
        childList: true,
        characterData: true,
        characterDataOldValue: true,
      });
    }
    function enter(el: HTMLElement) {
      const range = offsets(el);
      if (range) latest.current.enter(el.dataset.writeId!, ...range);
    }
    function key(e: KeyboardEvent) {
      const el = editor(e);
      if (!el || e.isComposing) return;
      const id = el.dataset.writeId!;
      if (e.key === "Enter") {
        e.preventDefault();
        enter(el);
      }
      if (e.metaKey || e.ctrlKey) {
        const m = ({ b: "bold", i: "italic", u: "underline" } as const)[
          e.key.toLowerCase() as "b" | "i" | "u"
        ];
        if (m) {
          e.preventDefault();
          latest.current.mark(id, m);
        }
        if (e.key.toLowerCase() === "z") {
          e.preventDefault();
          (e.shiftKey ? latest.current.redo : latest.current.undo)?.();
        }
      }
    }
    function click(e: MouseEvent) {
      const el = editor(e);
      if (el) {
        if ((e.target as HTMLElement).closest("a")) e.preventDefault();
        return;
      }
      const b = (e.target as HTMLElement).closest<HTMLElement>(selector);
      const target = b?.querySelector<HTMLElement>("[data-write-id]");
      if (target && e.target === b) {
        const len = target.textContent?.length ?? 0;
        restore(target, len, len);
      }
    }
    function drag(e: DragEvent) {
      const id = latest.current.drag();
      if (!id) return;
      e.preventDefault();
      const block = (e.target as HTMLElement).closest<HTMLElement>(selector);
      root
        .querySelectorAll("[data-write-drop]")
        .forEach((x) => x.removeAttribute("data-write-drop"));
      const target = block?.dataset.blockId;
      if (!block || !target || !latest.current.accepts(id, target)) {
        if (e.dataTransfer) e.dataTransfer.dropEffect = "none";
        return;
      }
      const rect = block.getBoundingClientRect(),
        after = e.clientY > rect.top + rect.height / 2;
      if (e.type === "drop") latest.current.move(id, target, after);
      else {
        if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
        block.dataset.writeDrop = after ? "after" : "before";
      }
    }
    const start = () => {
        composing = true;
      },
      end = (e: Event) => {
        composing = false;
        input(e);
      };
    const listeners = {
      beforeinput: before,
      input,
      compositionstart: start,
      compositionend: end,
      keydown: key,
      click,
      dragover: drag,
      drop: drag,
    };
    for (const [type, fn] of Object.entries(listeners))
      root.addEventListener(type, fn as EventListener, true);
    return () => {
      watch.disconnect();
      mutations.disconnect();
      for (const [type, fn] of Object.entries(listeners))
        root.removeEventListener(type, fn as EventListener, true);
      root.querySelectorAll("[data-write-id]").forEach((el) => {
        for (const key of ["contenteditable", "data-write-id", "aria-label"])
          el.removeAttribute(key);
      });
    };
  }, []);
  return bar;
}
