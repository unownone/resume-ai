import { useLayoutEffect, useRef } from "react";
import type { ResumeNode, InlineMark } from "../packages/domain/types.ts";
import { richTextForNode } from "../packages/domain/rich-text.ts";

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

export function WritingField({
  node,
  hint,
  change,
  mark,
  next,
  activate,
  selection,
}: {
  node: ResumeNode;
  hint: string;
  change: (v: string, caret?: number) => void;
  mark: (m: InlineMark) => void;
  next: () => void;
  activate: () => void;
  selection: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null),
    composition = useRef(false);
  const runs = richTextForNode(node),
    signature = JSON.stringify(runs);
  useLayoutEffect(() => {
    const el = ref.current!;
    if (composition.current) return;
    const range = offsets(el);
    el.replaceChildren();
    // The editing surface never creates navigable anchors or parses user HTML.
    for (const run of runs) {
      const span = document.createElement("span");
      span.textContent = run.text;
      if (run.bold) span.style.fontWeight = "bold";
      if (run.italic) span.style.fontStyle = "italic";
      span.style.textDecorationLine = [
        run.underline || run.href ? "underline" : "",
        run.strike ? "line-through" : "",
      ]
        .join(" ")
        .trim();
      if (run.color) span.style.color = run.color;
      if (run.sizePt) span.style.fontSize = run.sizePt + "pt";
      if (run.spacePt) {
        span.style.display = "inline-block";
        span.style.width = run.spacePt + "pt";
      }
      el.append(span);
    }
    if (!range) return;
    const locate = (pos: number): [Node, number] => {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const n = walker.currentNode,
          len = n.textContent?.length ?? 0;
        if (pos <= len) return [n, pos];
        pos -= len;
      }
      return [el, el.childNodes.length];
    };
    const r = document.createRange();
    r.setStart(...locate(range[0]));
    r.setEnd(...locate(range[1]));
    const s = window.getSelection();
    s?.removeAllRanges();
    s?.addRange(r);
  }, [signature]);
  function sync() {
    const el = ref.current!;
    if (!composition.current)
      change(el.innerText.replace(/\n$/, ""), offsets(el)?.[0]);
  }
  return (
    <div
      className="writing-field"
      role="textbox"
      aria-label={itemLabel(node.type)}
      data-write-id={node.id}
      ref={ref}
      data-hint={hint}
      contentEditable="plaintext-only"
      onFocus={activate}
      onMouseUp={selection}
      onKeyUp={selection}
      onClick={(e) => {
        if ((e.target as HTMLElement).closest("a")) e.preventDefault();
      }}
      onCompositionStart={() => (composition.current = true)}
      onCompositionEnd={() => {
        composition.current = false;
        sync();
      }}
      onInput={sync}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          next();
        }
        const m = ({ b: "bold", i: "italic", u: "underline" } as const)[
          e.key.toLowerCase() as "b" | "i" | "u"
        ];
        if ((e.ctrlKey || e.metaKey) && m) {
          e.preventDefault();
          mark(m);
        }
      }}
    />
  );
}
