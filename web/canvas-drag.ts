import type { ResumeDraft, ResumeNode } from "../packages/domain/types.ts";
import { canNest, canRelocate, nest, relocate } from "./document-edit.ts";
import { itemLabel, nodePath, walkNodes } from "./editor-tree.ts";

type Placement = "before" | "after" | "inside";
export type CanvasProjection = { base: ResumeDraft; preview: ResumeDraft };
export function startCanvasDrag(
  down: PointerEvent,
  grip: HTMLElement,
  draft: ResumeDraft,
  source: ResumeNode,
  project: (value?: CanvasProjection) => void,
  commit: (move: (d: ResumeDraft) => void) => void,
  finish: (moved: boolean) => void,
) {
  const scroll = grip.closest<HTMLElement>(".preview-scroll")!;
  const initial = scroll.scrollTop,
    left = scroll.scrollLeft;
  const tree = draft.children;
  // Measure once. Animated siblings must never move the hit regions underneath a stationary pointer.
  const boxes = Array.from(
    scroll.querySelectorAll<HTMLElement>(
      ".preview-frame .sheet-block[data-block-id]",
    ),
    (el) => ({
      rect: el.getBoundingClientRect(),
      path: nodePath(tree, el.dataset.blockId!),
    }),
  );
  const ghost = document.createElement("div");
  ghost.className = "writer-ghost";
  ghost.setAttribute("role", "status");
  const title = (n: ResumeNode) =>
    n.text.trim().slice(0, 36) || itemLabel(n.type);
  const count = walkNodes(source.children).length;
  const label = title(source) + (count ? " + " + count : "");
  let running = false,
    timer = 0,
    raf = 0,
    point = down,
    key = "",
    apply: ((d: ResumeDraft) => void) | undefined;
  const listeners = new AbortController();
  const { signal } = listeners;
  const rows = () =>
    Array.from(
      scroll.querySelectorAll<HTMLElement>(
        ".preview-frame .sheet-block[data-block-id]",
      ),
    );
  let animationFrame = 0;
  const animations = new Set<Animation>();
  function render(value?: CanvasProjection) {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      project(value);
      return;
    }
    const previous = new Map<string, DOMRect | null>();
    for (const row of rows()) {
      const id = row.dataset.blockId!;
      previous.set(id, previous.has(id) ? null : row.getBoundingClientRect());
    }
    animations.forEach((a) => a.cancel());
    animations.clear();
    project(value);
    cancelAnimationFrame(animationFrame);
    animationFrame = requestAnimationFrame(() => {
      for (const row of rows()) {
        const before = previous.get(row.dataset.blockId!);
        if (!before || !row.offsetWidth) continue;
        const after = row.getBoundingClientRect();
        const scale = after.width / row.offsetWidth;
        const dy = before.top - after.top;
        if (
          !scale ||
          Math.abs(dy) < 1 ||
          Math.abs(dy) > scroll.clientHeight ||
          Math.abs(before.left - after.left) > 4
        )
          continue;
        animations.add(
          row.animate(
            [{ translate: "0 " + dy / scale + "px" }, { translate: "0 0" }],
            { duration: 165, easing: "ease-out" },
          ),
        );
      }
    });
  }
  function show(target: ResumeNode, placement: Placement) {
    const change = (d: ResumeDraft) =>
      placement === "inside"
        ? nest(d.children, source.id, target.id)
        : relocate(d.children, source.id, target.id, placement === "after");
    const preview = { ...draft, children: structuredClone(tree) };
    if (!change(preview)) return;
    apply = change;
    ghost.dataset.state = "ready";
    ghost.textContent = label + " → " + placement + " " + title(target);
    render({ base: draft, preview });
  }
  function update() {
    const bounds = scroll.getBoundingClientRect();
    const x = point.clientX + scroll.scrollLeft - left,
      y = point.clientY + scroll.scrollTop - initial;
    const inside =
      point.clientY >= bounds.top &&
      point.clientY <= bounds.bottom &&
      point.clientX >= bounds.left &&
      point.clientX <= bounds.right;
    // Keep narrow whitespace between adjacent rows droppable.
    let box: (typeof boxes)[number] | undefined;
    let nearest = 13;
    if (inside)
      for (const candidate of boxes) {
        const r = candidate.rect;
        if (x < r.left - 26 || x > r.right) continue;
        const distance = Math.max(0, r.top - y, y - r.bottom);
        if (distance < nearest) {
          box = candidate;
          nearest = distance;
        }
        if (!distance) break;
      }
    let target: ResumeNode | undefined, placement: Placement | undefined;
    if (box && !box.path.includes(source)) {
      const ratio = (y - box.rect.top) / box.rect.height;
      const direct = box.path.at(-1);
      if (
        direct &&
        ratio >= 0.25 &&
        ratio <= 0.75 &&
        canNest(tree, source.id, direct.id)
      ) {
        target = direct;
        placement = "inside";
      } else {
        target = box.path.findLast((n) => canRelocate(tree, source.id, n.id));
        if (target)
          placement = target !== direct || ratio > 0.5 ? "after" : "before";
      }
    }
    const next = target ? placement + "-" + target.id : "";
    if (next === key) return;
    key = next;
    clearTimeout(timer);
    apply = undefined;
    if (target && placement && placement !== "inside") show(target, placement);
    else {
      render();
      ghost.dataset.state = target ? "waiting" : "";
      ghost.textContent = target
        ? label + " → Hold to move inside " + title(target)
        : label;
      if (target) timer = window.setTimeout(() => show(target, "inside"), 400);
    }
  }
  function autoScroll() {
    const r = scroll.getBoundingClientRect();
    const delta =
      point.clientY > r.bottom - 40 ? 12 : point.clientY < r.top + 40 ? -12 : 0;
    if (delta) {
      scroll.scrollTop += delta;
      update();
    }
    raf = requestAnimationFrame(autoScroll);
  }
  function move(e: PointerEvent) {
    if (e.pointerId !== down.pointerId) return;
    point = e;
    if (!running) {
      if (Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) < 5)
        return;
      running = true;
      document.body.classList.add("writer-dragging");
      ghost.textContent = label;
      document.body.append(ghost);
      autoScroll();
    }
    ghost.style.left =
      Math.max(
        4,
        Math.min(innerWidth - ghost.offsetWidth - 6, e.clientX + 12),
      ) + "px";
    ghost.style.top = Math.max(4, e.clientY - 44) + "px";
    update();
  }
  function stop(drop = false) {
    if (signal.aborted) return;
    listeners.abort();
    clearTimeout(timer);
    cancelAnimationFrame(raf);
    cancelAnimationFrame(animationFrame);
    animations.forEach((a) => a.cancel());
    ghost.remove();
    document.body.classList.remove("writer-dragging");
    if (running) {
      project();
      if (drop && apply) commit(apply);
      else scroll.scrollTo(left, initial);
    }
    finish(running);
  }
  const cancel = () => stop();
  window.addEventListener("pointermove", move, { signal });
  window.addEventListener(
    "pointerup",
    (e) => {
      if (e.pointerId === down.pointerId) {
        if (running) move(e);
        stop(true);
      }
    },
    { signal },
  );
  window.addEventListener("pointercancel", cancel, { signal });
  window.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        cancel();
      }
    },
    { signal, capture: true },
  );
  window.addEventListener("blur", cancel, { signal });
  window.addEventListener("resize", cancel, { signal });
  return cancel;
}
