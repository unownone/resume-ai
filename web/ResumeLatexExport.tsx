import React, { useEffect, useRef, useState } from "react";
import { Button } from "@unownone/destiny";
import type { selectResumeExport } from "../packages/domain/export-selection.ts";
import { captureAnalyticsEvent } from "./analytics.ts";

type Snapshot = ReturnType<typeof selectResumeExport>;

export function ResumeLatexExport({ snapshot, includeFonts=false,useReviewedMarkedSpacing=false }: { snapshot: Snapshot; includeFonts?:boolean; useReviewedMarkedSpacing?:boolean }) {
  const [file, setFile] = useState<{ snapshot: Snapshot; includeFonts:boolean; useReviewedMarkedSpacing:boolean; url: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<Snapshot | null>(null);
  const [spacingWarning,setSpacingWarning]=useState<{snapshot:Snapshot;message:string}|null>(null);
  const generation = useRef(0);
  const alive = useRef(true);
  const current = useRef({snapshot,includeFonts,useReviewedMarkedSpacing});
  const objectUrl = useRef<string | null>(null);
  current.current = {snapshot,includeFonts,useReviewedMarkedSpacing};
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      ++generation.current;
      if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
      objectUrl.current = null;
    };
  }, []);
  useEffect(() => {
    if (file && (file.snapshot !== snapshot || file.includeFonts!==includeFonts||file.useReviewedMarkedSpacing!==useReviewedMarkedSpacing)) {
      URL.revokeObjectURL(file.url);
      if (objectUrl.current === file.url) objectUrl.current = null;
      setFile(null);
    }
  }, [file, snapshot, includeFonts,useReviewedMarkedSpacing]);

  async function prepare() {
    const request = ++generation.current;
    const isCurrent = () => alive.current && generation.current === request && current.current.snapshot === snapshot && current.current.includeFonts===includeFonts&&current.current.useReviewedMarkedSpacing===useReviewedMarkedSpacing;
    setBusy(true);
    setFailed(null);setSpacingWarning(null);
    try {
      const { latexZip } = await import("../packages/latex/index.ts");
      if (!isCurrent()) return;
      const {loadPortableFonts,maxPortableFontProjectBytes}=await import("../packages/latex/portable-fonts.ts");
      const fonts=includeFonts?await loadPortableFonts(snapshot.draft):undefined;
      if (!isCurrent()) return;
      const bytes = latexZip(snapshot.draft,fonts,{useReviewedMarkedSpacing,onWarning:message=>{if(isCurrent())setSpacingWarning({snapshot,message});}});
      if(bytes.length>(includeFonts?maxPortableFontProjectBytes:1_000_000))throw Error("LaTeX export exceeds the bounded transfer limit");
      const zipHeader = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0, true);
      if (zipHeader !== 0x04034b50) throw new Error("Invalid LaTeX archive");
      if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
      const url = (objectUrl.current = URL.createObjectURL(new Blob([bytes], { type: snapshot.mime })));
      setFile({ snapshot, includeFonts,useReviewedMarkedSpacing, url });
      captureAnalyticsEvent("resume_exported", { format: "latex" });
    } catch {
      if (isCurrent()) setFailed(snapshot);
    } finally {
      if (alive.current && generation.current === request) setBusy(false);
    }
  }

  if (file?.snapshot === snapshot && file.includeFonts===includeFonts&&file.useReviewedMarkedSpacing===useReviewedMarkedSpacing) {
    return <>{spacingWarning?.snapshot===snapshot&&<p role="status">{spacingWarning.message}</p>}<Button asChild variant="outline">
      <a href={file.url} download={snapshot.filename} type={snapshot.mime}>Download LaTeX ZIP</a>
    </Button></>;
  }
  return <><Button type="button" variant="outline" disabled={busy} aria-busy={busy} onClick={prepare}>
    {busy ? "Preparing LaTeX ZIP…" : failed === snapshot ? "Retry LaTeX export" : "Export LaTeX ZIP"}
  </Button>{failed===snapshot&&<p role="alert">Could not prepare this project. Retry, or explicitly deselect licensed fonts or portrait before exporting with fallback assets.</p>}</>;
}
