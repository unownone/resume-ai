import { Button } from "@unownone/destiny";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { ExternalLink, FileDown } from "lucide-react";
import "./pdf-actions.css";
import type { ReactNode } from "react";
import type { ResumePdfDraft } from "./resume-pdf.tsx";
import { resumePdfFilename } from "./pdf-filename.ts";
import { captureAnalyticsEvent } from "./analytics.ts";
import { ExportAction } from "./ExportAction.tsx";

/** Prepare a real PDF locally. The final download is an explicit user tap,
 * so Safari need not retain transient user activation through rendering.
 * The options dialog pre-prepares its selected snapshot; a standalone reader
 * retains the explicit preparation step. Neither path writes to storage. */
export default function ResumePdfExport({
  draft,
  children,
  className,
  notify,
  filename,
  autoPrepare = false,
  disabled = false,
  actionTarget,
  viewTarget,
}: {
  draft: ResumePdfDraft;
  children?: ReactNode;
  className?: string;
  filename?: string;
  notify?: (message: string) => void;
  autoPrepare?: boolean;
  disabled?: boolean;
  actionTarget?: HTMLElement | null;
  viewTarget?: HTMLElement | null;
}) {
  const [file, setFile] = useState<{
    url: string;
    draft: ResumePdfDraft;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<ResumePdfDraft | null>(null);
  const alive = useRef(true);
  const preparing = useRef(false);
  const generation = useRef(0);
  const objectUrl = useRef<string | null>(null);
  const current = useRef(draft);
  current.current = draft;
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      ++generation.current;
      preparing.current = false;
      if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
      objectUrl.current = null;
    };
  }, []);
  useEffect(() => {
    if (file && file.draft !== draft) {
      URL.revokeObjectURL(file.url);
      if (objectUrl.current === file.url) objectUrl.current = null;
      setFile(null);
    }
  }, [draft, file]);

  const prepare = useCallback(async () => {
    if (preparing.current || disabled) return;
    preparing.current = true;
    const request = ++generation.current;
    const isCurrent = () =>
      alive.current && generation.current === request && current.current === draft;
    setBusy(true);
    setFailed(null);
    try {
      const { resumePdfBlob } = await import("./resume-pdf.tsx");
      if (!isCurrent()) return;
      const blob = await resumePdfBlob(draft);
      if (
        blob.type !== "application/pdf" ||
        blob.size < 10 ||
        (await blob.slice(0, 5).text()) !== "%PDF-"
      ) {
        throw new Error("Invalid PDF");
      }
      if (!isCurrent()) return;
      if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
      const url = (objectUrl.current = URL.createObjectURL(blob));
      setFile({ url, draft });
    } catch {
      if (isCurrent()) {
        setFailed(draft);
        notify?.("Could not prepare your PDF. Try again.");
      }
    } finally {
      if (generation.current === request) {
        preparing.current = false;
        if (alive.current) setBusy(false);
      }
    }
  }, [draft, disabled, notify]);

  // Delay preparation until the selected projection settles. While another
  // snapshot is rendering, wait for it to finish rather than starting a
  // concurrent PDF renderer. A failed snapshot only retries explicitly.
  useEffect(() => {
    if (!autoPrepare || disabled || busy || file?.draft === draft || failed === draft) return;
    const timer = window.setTimeout(() => void prepare(), 180);
    return () => window.clearTimeout(timer);
  }, [autoPrepare, disabled, busy, draft, failed, file, prepare]);

  if (file?.draft === draft) {
    const view = <Button asChild variant="outline" className={className}>
      <a href={file.url} type="application/pdf" target="_blank" rel="noopener"
       aria-label="View final PDF" aria-description="Opens in a new tab"
       title="View final PDF in a new tab">
      <ExternalLink size={16} aria-hidden="true" /><span>View final PDF</span>
      </a>
    </Button>;
    const download = disabled
      ? <Button variant={autoPrepare ? "default" : "outline"} type="button" disabled>Download PDF</Button>
      : <Button asChild variant={autoPrepare ? "default" : "outline"} className={autoPrepare ? "resume-export-download" : className}>
          <a href={file.url} type="application/pdf" download={filename ?? resumePdfFilename(draft.name)}
           aria-label="Download PDF" title="Download PDF"
           onClick={() => captureAnalyticsEvent("resume_exported", { format: "pdf" })}>
          {children ?? (autoPrepare && <FileDown size={16} aria-hidden="true"/>)}<span>Download PDF</span>
          </a>
        </Button>;
    if (autoPrepare) return <>
      <ExportAction target={actionTarget}>{download}</ExportAction>
      {viewTarget && <ExportAction target={viewTarget}>{view}</ExportAction>}
    </>;
    return <div className="resume-pdf-actions" role="group" aria-label="Final PDF">{view}{download}</div>;
  }
  const label = failed === draft
    ? "Retry PDF export"
    : busy || autoPrepare
      ? "Preparing PDF…"
      : "Export PDF";
  const action = <Button
    variant={autoPrepare ? "default" : "outline"}
    type="button"
    className={autoPrepare ? "resume-export-download" : className}
    aria-label={label}
    title={label}
    disabled={disabled || busy || (autoPrepare && failed !== draft)}
    aria-busy={busy || (autoPrepare && failed !== draft)}
    onClick={() => void prepare()}
  >
    {children}
    <span>{label}</span>
  </Button>;
  return <>
    <ExportAction target={actionTarget}>{action}</ExportAction>
    {autoPrepare && failed === draft && <p role="alert" className="resume-export-note">Could not prepare your PDF. Retry, or review the selected content and fonts.</p>}
  </>;
}
