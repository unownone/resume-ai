import {
  Button,
  Dialog as DestinyDialog,
  DialogContent,
  DialogTitle,
  FieldSet,
} from "@unownone/destiny";
import { useRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import {
  AnimatePresence,
  motion,
  Reorder,
  useDragControls,
} from "motion/react";
import type { Transition } from "motion/react";
import { ArrowDown, ArrowUp, ChevronDown, GripVertical, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";

export const spring = {
  type: "spring",
  stiffness: 390,
  damping: 36,
} satisfies Transition;
export function Icon({
  icon: Glyph,
  label,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  icon: LucideIcon;
  label: string;
}) {
  return (
    <Button
      variant="ghost"
      size="icon"
      type="button"
      className="icon"
      aria-label={label}
      title={label}
      {...rest}
    >
      <Glyph size={17} />
    </Button>
  );
}
export function Dialog({
  title,
  close,
  onSubmit,
  children,
  busy,
}: {
  title: string;
  close: () => void;
  onSubmit: (data: FormData) => void;
  children: ReactNode;
  busy: boolean;
}) {
  const opener = useRef<HTMLElement | null>(null);
  return (
    <DestinyDialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent
        showCloseButton={false}
        aria-describedby={undefined}
        onOpenAutoFocus={(event) => {
          opener.current =
            document.activeElement instanceof HTMLElement
              ? document.activeElement
              : null;
          const field = (
            event.target as HTMLElement
          ).querySelector<HTMLElement>("[data-focus]");
          if (field) {
            event.preventDefault();
            field.focus();
          }
        }}
        onCloseAutoFocus={(event) => {
          // Dialogs are opened programmatically from multiple locations.
          if (opener.current?.isConnected) {
            event.preventDefault();
            opener.current.focus();
          }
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
            <DialogTitle>{title}</DialogTitle>
            <Icon icon={X} label="Close" onClick={close} />
          </div>
          <FieldSet disabled={busy} className="stack">
            {children}
          </FieldSet>
        </motion.form>
      </DialogContent>
    </DestinyDialog>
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
}: {
  id: string;
  label: string;
  open: boolean;
  toggle: () => void;
  children: ReactNode;
  move: (delta: number) => void;
  first: boolean;
  last: boolean;
  dragging: (active: boolean) => void;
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
        <Button
          variant="ghost"
          aria-expanded={open}
          className="grow between"
          onClick={toggle}
        >
          <span className="truncate">{label}</span>
          <motion.span animate={{ rotate: open ? 180 : 0 }} transition={spring}>
            <ChevronDown size={16} />
          </motion.span>
        </Button>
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
