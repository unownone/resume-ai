import React, { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@unownone/destiny";
import { FileDown } from "lucide-react";
import type { selectResumeExport } from "../packages/domain/export-selection.ts";
import { captureAnalyticsEvent } from "./analytics.ts";
import { ExportAction } from "./ExportAction.tsx";

type Snapshot = ReturnType<typeof selectResumeExport>;
type Selection = { snapshot: Snapshot; includeFonts: boolean; useReviewedMarkedSpacing: boolean };
function matches(a: Selection | null, b: Selection) {
  return !!a && a.snapshot === b.snapshot && a.includeFonts === b.includeFonts &&
    a.useReviewedMarkedSpacing === b.useReviewedMarkedSpacing;
}

export function ResumeLatexExport({
  snapshot, includeFonts = false, useReviewedMarkedSpacing = false,
  autoPrepare = false, disabled = false, actionTarget,
}: {
  snapshot: Snapshot; includeFonts?: boolean; useReviewedMarkedSpacing?: boolean;
  autoPrepare?: boolean; disabled?: boolean; actionTarget?: HTMLElement | null;
}) {
  const [file, setFile] = useState<(Selection & { url: string }) | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<Selection | null>(null);
  const [spacingWarning, setSpacingWarning] = useState<(Selection & { message: string }) | null>(null);
  const generation = useRef(0);
  const alive = useRef(true);
  const preparing = useRef(false);
  const current = useRef({ snapshot, includeFonts, useReviewedMarkedSpacing });
  const objectUrl = useRef<string | null>(null);
  current.current = { snapshot, includeFonts, useReviewedMarkedSpacing };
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
    if (file && !matches(file, current.current)) {
      URL.revokeObjectURL(file.url);
      if (objectUrl.current === file.url) objectUrl.current = null;
      setFile(null);
    }
  }, [file, snapshot, includeFonts, useReviewedMarkedSpacing]);

  const prepare = useCallback(async () => {
    if (preparing.current || disabled || snapshot.empty) return;
    preparing.current = true;
    const request = ++generation.current;
    const selection = { snapshot, includeFonts, useReviewedMarkedSpacing };
    const isCurrent = () => alive.current && generation.current === request && matches(selection, current.current);
    setBusy(true);
    setFailed(null);
    setSpacingWarning(null);
    try {
      const { latexZip } = await import("../packages/latex/index.ts");
      if (!isCurrent()) return;
      const { loadPortableFonts, maxPortableFontProjectBytes } = await import("../packages/latex/portable-fonts.ts");
      const fonts = includeFonts ? await loadPortableFonts(snapshot.draft) : undefined;
      if (!isCurrent()) return;
      const bytes = latexZip(snapshot.draft, fonts, {
        useReviewedMarkedSpacing,
        onWarning: message => { if (isCurrent()) setSpacingWarning({ ...selection, message }); },
      });
      if (bytes.length > (includeFonts ? maxPortableFontProjectBytes : 1_000_000)) throw Error("LaTeX export exceeds the bounded transfer limit");
      const zipHeader = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0, true);
      if (zipHeader !== 0x04034b50) throw new Error("Invalid LaTeX archive");
      if (!isCurrent()) return;
      if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
      const url = (objectUrl.current = URL.createObjectURL(new Blob([bytes], { type: snapshot.mime })));
      setFile({ ...selection, url });
    } catch {
      if (isCurrent()) setFailed(selection);
    } finally {
      if (generation.current === request) {
        preparing.current = false;
        if (alive.current) setBusy(false);
      }
    }
  }, [snapshot, includeFonts, useReviewedMarkedSpacing, disabled]);

  const ready = matches(file, current.current);
  const retry = matches(failed, current.current);
  useEffect(() => {
    if (!autoPrepare || disabled || busy || ready || retry || snapshot.empty) return;
    const timer = window.setTimeout(() => void prepare(), 180);
    return () => window.clearTimeout(timer);
  }, [autoPrepare, disabled, busy, ready, retry, prepare, snapshot.empty]);

  const action = ready && file && !disabled
    ? <Button asChild variant={autoPrepare ? "default" : "outline"} className={autoPrepare ? "resume-export-download" : undefined}>
        <a href={file.url} download={snapshot.filename} type={snapshot.mime}
          onClick={() => captureAnalyticsEvent("resume_exported", { format: "latex" })}>
          {autoPrepare && <FileDown size={16} aria-hidden="true"/>}Download LaTeX ZIP
        </a>
      </Button>
    : <Button type="button" variant={autoPrepare ? "default" : "outline"}
        className={autoPrepare ? "resume-export-download" : undefined}
        disabled={disabled || busy || snapshot.empty || (autoPrepare && !retry)}
        aria-busy={busy || (autoPrepare && !retry && !ready)}
        onClick={() => void prepare()}>
        {retry ? "Retry LaTeX export" : busy || autoPrepare ? "Preparing LaTeX ZIP…" : "Export LaTeX ZIP"}
      </Button>;
  return <>
    {spacingWarning && matches(spacingWarning, current.current) && <p role="status">{spacingWarning.message}</p>}
    {retry && <p role="alert">Could not prepare this project. Retry, or explicitly deselect licensed fonts or portrait before exporting with fallback assets.</p>}
    <ExportAction target={actionTarget}>{action}</ExportAction>
  </>;
}
