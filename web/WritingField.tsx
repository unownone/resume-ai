import { flushSync } from "react-dom";
import { useLayoutEffect, useRef } from "react";
import type { ResumeNode, RichTextRun } from "../packages/domain/types.ts";
import {
  richTextForNode,
  plainInlineText,
} from "../packages/domain/rich-text.ts";
import { itemLabel } from "./editor-tree.ts";

import {
  FormattingToolbar,
  writeSurface as surface,
  offsets,
  restore,
  type InlineStyle,
  type PendingStyle,
} from "./formatting-toolbar.tsx";
export { surface, offsets };

export function focusWriting(id: string) {
  requestAnimationFrame(() => {
    const el = surface(id);
    el?.focus({ preventScroll: true });
    el?.scrollIntoView({ block: "nearest" });
  });
}
type Actions = {
  nodes: ResumeNode[];
  change: (id: string, value: string, pos: number, style?: InlineStyle) => void;
  enter: (id: string, start: number, end: number) => void;
  format: (id: string, runs: RichTextRun[]) => void;
  undo?: () => void;
  redo?: () => void;
};

// Attach only to visible, complete text runs. Never touch measurement sheets,
// export portals, split fragments, or source-vector reconstructions.
export function usePageEditing(actions: Actions) {
  const bar = useRef<HTMLDivElement>(null);
  const latest = useRef(actions);
  const typingStyle = useRef<PendingStyle | null>(null);
  const composing = useRef(false);
  useLayoutEffect(() => {
    latest.current = actions;
  });
  useLayoutEffect(() => {
    const root = bar.current!.parentElement!;
    let insertionStyle: InlineStyle | undefined;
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
          if (span.dataset.writeId && !composing.current) {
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
      if (!el || composing.current) return;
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
      if (insertionStyle && typingStyle.current?.id === id) {
        typingStyle.current.offset = pos;
      }
      flushSync(() => latest.current.change(id, value, pos, insertionStyle));
      insertionStyle = undefined;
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
      const selection = offsets(el);
      const pending = typingStyle.current;
      if (!composing.current || !insertionStyle) {
        insertionStyle =
          kind?.startsWith("insert") &&
          pending &&
          pending.id === el.dataset.writeId &&
          selection &&
          selection[0] === pending.offset &&
          selection[1] === pending.offset
            ? pending.style
            : undefined;
      }
      if (!insertionStyle && !composing.current) typingStyle.current = null;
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
      if (e.key === "Enter") {
        e.preventDefault();
        typingStyle.current = null;
        enter(el);
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        typingStyle.current = null;
        (e.shiftKey ? latest.current.redo : latest.current.undo)?.();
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
    const start = () => {
        composing.current = true;
      },
      end = (e: Event) => {
        composing.current = false;
        input(e);
      };
    const listeners = {
      beforeinput: before,
      input,
      compositionstart: start,
      compositionend: end,
      keydown: key,
      click,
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
  return {
    bar,
    formattingToolbar: (
      <FormattingToolbar
        bar={bar}
        actions={latest}
        pending={typingStyle}
        composing={composing}
      />
    ),
  };
}
