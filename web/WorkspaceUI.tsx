import { useEffect, useRef } from "react";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { AnimatePresence, motion, Reorder, useDragControls } from "motion/react";
import type { Transition } from "motion/react";
import { ArrowDown, ArrowUp, ChevronDown, GripVertical, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";

export const spring = { type: "spring", stiffness: 390, damping: 36 } satisfies Transition;
export function Icon({ icon: Glyph, label, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { icon: LucideIcon; label: string }) {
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
export function Dialog({ title, close, onSubmit, children, busy }: { title: string; close: () => void; onSubmit: (data: FormData) => void; children: ReactNode; busy: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.showModal();
    el.querySelector<HTMLElement>("[data-focus]")?.focus();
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
export function Block({
  id,
  label,
  open,
  toggle,
  children,
  move,
  first,
  last,
  dragging,
}: { id: string; label: string; open: boolean; toggle: () => void; children: ReactNode; move: (delta: number) => void; first: boolean; last: boolean; dragging: (active: boolean) => void }) {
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
