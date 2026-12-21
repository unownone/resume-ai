import React, { useEffect, useRef, useState } from "react";
import { Button } from "@unownone/destiny";
import type { selectResumeExport } from "../packages/domain/export-selection.ts";

type Snapshot = ReturnType<typeof selectResumeExport>;

export function ResumeLatexExport({ snapshot }: { snapshot: Snapshot }) {
  const [file, setFile] = useState<{ snapshot: Snapshot; url: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<Snapshot | null>(null);
  const generation = useRef(0);
  const alive = useRef(true);
  const current = useRef(snapshot);
  const objectUrl = useRef<string | null>(null);
  current.current = snapshot;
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
    if (file && file.snapshot !== snapshot) {
      URL.revokeObjectURL(file.url);
      if (objectUrl.current === file.url) objectUrl.current = null;
      setFile(null);
    }
  }, [file, snapshot]);

  async function prepare() {
    const request = ++generation.current;
    const isCurrent = () => alive.current && generation.current === request && current.current === snapshot;
    setBusy(true);
    setFailed(null);
    try {
      const { latexZip } = await import("../packages/latex/index.ts");
      if (!isCurrent()) return;
      const bytes = latexZip(snapshot.draft);
      const zipHeader = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0, true);
      if (zipHeader !== 0x04034b50) throw new Error("Invalid LaTeX archive");
      if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
      const url = (objectUrl.current = URL.createObjectURL(new Blob([bytes], { type: snapshot.mime })));
      setFile({ snapshot, url });
    } catch {
      if (isCurrent()) setFailed(snapshot);
    } finally {
      if (alive.current && generation.current === request) setBusy(false);
    }
  }

  if (file?.snapshot === snapshot) {
    return <Button asChild variant="outline">
      <a href={file.url} download={snapshot.filename} type={snapshot.mime}>Download LaTeX ZIP</a>
    </Button>;
  }
  return <Button type="button" variant="outline" disabled={busy} aria-busy={busy} onClick={prepare}>
    {busy ? "Preparing LaTeX ZIP…" : failed === snapshot ? "Retry LaTeX export" : "Export LaTeX ZIP"}
  </Button>;
}
