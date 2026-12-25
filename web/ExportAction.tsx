import type { ReactNode } from "react";
import { createPortal } from "react-dom";

/** Render the writer-owned action in the existing dialog footer without moving
 * its preflight/error controls or remounting writer state across breakpoints. */
export function ExportAction({ target, children }: {
  target?: HTMLElement | null;
  children: ReactNode;
}) {
  return target === undefined ? children : target ? createPortal(children, target) : null;
}
