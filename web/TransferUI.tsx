import { Button, Dialog, DialogContent, DialogTitle, Label, NativeSelect, NativeSelectOption } from "@unownone/destiny";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import "./transfer-ui.css";

export type TransferState = "loading" | "empty" | "selected" | "warning" | "blocked" | "retry" | "success";
const stateLabel: Record<TransferState,string> = {
  loading: "Working", empty: "No file selected", selected: "File selected", warning: "Needs review",
  blocked: "Cannot continue", retry: "Try again", success: "Ready",
};

export function TransferDialog({ open, onClose, title, stage, state, preview, children, actions, appearance, className }: {
  open: boolean; onClose: () => void; title: string; stage: string; state: TransferState;
  preview: ReactNode; children: ReactNode; actions: ReactNode; className?:string; appearance?: {dark?: boolean; scheme?: string};
}) {
  const opener = useRef<HTMLElement | null>(null);
  const heading = useRef<HTMLDivElement>(null);
  const [announcement, setAnnouncement] = useState("");
  useEffect(() => {
    setAnnouncement(open ? `${stage}: ${stateLabel[state]}` : "");
  }, [open, stage, state]);
  return <Dialog open={open} onOpenChange={(value) => { if (!value) onClose(); }}>
    <DialogContent showCloseButton={false} className={`transfer-dialog destiny ${className??""}${appearance?.dark ? " dark" : ""}`} data-scheme={appearance?.scheme} aria-describedby={undefined}
      onOpenAutoFocus={(event) => {
        opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        event.preventDefault();
        heading.current?.focus();
      }}
      onCloseAutoFocus={(event) => {
        if (opener.current?.isConnected) { event.preventDefault(); opener.current.focus(); }
      }}>
      <header className="transfer-header" tabIndex={-1} ref={heading}>
        <DialogTitle>{title}</DialogTitle>
        <Button type="button" variant="ghost" size="icon" aria-label="Close" title="Close" onClick={onClose}><X size={18} aria-hidden="true"/></Button>
      </header>
      <span role="status" aria-atomic="true" className="transfer-sr">{announcement}</span>
      <div className="transfer-body">
        <aside className="transfer-preview" aria-label="Page preview">{preview}</aside>
        <section className="transfer-controls" aria-label="Transfer controls">
          <p className="transfer-state" data-state={state}>{stateLabel[state]}{state === "loading" && <span className="transfer-sparkle" aria-hidden="true"> ✦</span>}</p>
          {children}
        </section>
      </div>
      <footer className="transfer-actions">{actions}</footer>
    </DialogContent>
  </Dialog>;
}

export function TransferFileTile({ name, detail }: { name: string; detail: string }) {
  return <div className="transfer-tile"><strong>{name}</strong><small>{detail}</small></div>;
}
export function TransferSteps({ labels, current }: { labels: readonly string[]; current: number }) {
  return <ol className="transfer-steps" aria-label="Transfer steps">
    {labels.map((label, index) => <li key={index} aria-current={index === current ? "step" : undefined}>{label}</li>)}
  </ol>;
}
export function TransferPaper({ working = false, children }: { working?: boolean; children?: ReactNode }) {
  return <div className="transfer-paper" aria-busy={working}>
    {working ? <div className="transfer-skeleton" aria-hidden="true"><i/><i/><i/><i/></div> : children}
  </div>;
}
export function TransferFinding({ title, severity, children }: { title: string; severity: "warning" | "blocked" | "info"; children: ReactNode }) {
  return <article className="transfer-finding" data-state={severity}>
    <strong>{severity === "blocked" ? "Blocked" : severity==="info"?"Info":"Warning"}: {title}</strong><div>{children}</div>
  </article>;
}
export function TransferFormatPicker({ value, options, onChange }: {
  value: string; options: readonly { value: string; label: string; disabled?: boolean }[]; onChange: (value: string) => void;
}) {
  return <Label className="transfer-format">Format
    <NativeSelect value={value} onChange={(event) => onChange(event.currentTarget.value)}>
      {options.map((option) => <NativeSelectOption key={option.value} disabled={option.disabled} value={option.value}>{option.label}</NativeSelectOption>)}
    </NativeSelect>
  </Label>;
}
export function TransferSummary({ items }: { items: readonly { label: string; value: string }[] }) {
  return <dl className="transfer-summary">{items.map(({label,value},index) => <div key={index}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;
}
