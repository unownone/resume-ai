import type {SourceContinuation} from "./source-continuation.ts";
import { Button } from "@unownone/destiny";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { ExternalLink } from "lucide-react";
import "./pdf-actions.css";
import type { ReactNode } from "react";
import type { ResumePdfDraft } from "./resume-pdf.tsx";
import { resumePdfFilename } from "./pdf-filename.ts";

/** Prepare a real PDF locally. The final download is an explicit user tap,
 * so Safari need not retain transient user activation through rendering. */
export default function ResumePdfExport({
  draft,
  children,
  className,
  notify,
  filename,
  sourceContinuation,
}: {
  draft: ResumePdfDraft;
  children?: ReactNode;
  className?: string;
  filename?: string;
  sourceContinuation?: SourceContinuation;
  notify?: (message: string) => void;
}) {
  const request = useMemo(() => ({draft,sourceContinuation}), [draft,sourceContinuation]);
  const [file, setFile] = useState<{
    url: string;
    request: typeof request;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const alive = useRef(true);
  const preparing = useRef(false);
  const objectUrl = useRef<string | null>(null);
  const current = useRef(request);
  current.current = request;
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
    };
  }, []);
  useEffect(() => {
    if (file && file.request !== request) {
      URL.revokeObjectURL(file.url);
      objectUrl.current = null;
      setFile(null);
    }
  }, [request, file]);

  async function prepare() {
    if (preparing.current) return;
    preparing.current = true;
    setBusy(true);
    setError(false);
    try {
      const { resumePdfBlob } = await import("./resume-pdf.tsx");
      const blob = await resumePdfBlob(request.draft,request.sourceContinuation);
      if (
        blob.type !== "application/pdf" ||
        blob.size < 10 ||
        (await blob.slice(0, 5).text()) !== "%PDF-"
      ) {
        throw new Error("Invalid PDF");
      }
      if (!alive.current || current.current !== request) return;
      if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
      const url = (objectUrl.current = URL.createObjectURL(blob));
      setFile({ url, request });
    } catch {
      if (alive.current) {
        setError(true);
        notify?.("Could not prepare your PDF. Try again.");
      }
    } finally {
      preparing.current = false;
      if (alive.current) setBusy(false);
    }
  }

  if (file?.request === request) {
    return (
      <div className="resume-pdf-actions" role="group" aria-label="Final PDF">
        <Button asChild variant="outline" className={className}>
          <a href={file.url} type="application/pdf" target="_blank" rel="noopener"
           aria-label="View final PDF" aria-description="Opens in a new tab"
           title="View final PDF in a new tab">
          <ExternalLink size={16} aria-hidden="true" /><span>View final PDF</span>
          </a>
        </Button>
        <Button asChild variant="outline" className={className}>
          <a href={file.url} type="application/pdf" download={filename ?? resumePdfFilename(draft.name)}
           aria-label="Download PDF" title="Download PDF">
          {children}<span>Download PDF</span>
          </a>
        </Button>
      </div>
    );
  }
  const label = busy
    ? "Preparing PDF…"
    : error
      ? "Retry PDF export"
      : "Export PDF";
  return (
    <Button
      variant="outline"
      type="button"
      className={className}
      aria-label={label}
      title={label}
      disabled={busy}
      aria-busy={busy}
      onClick={prepare}
    >
      {children}
      <span>{label}</span>
    </Button>
  );
}
