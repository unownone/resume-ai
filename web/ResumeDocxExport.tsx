import React, { useEffect, useState } from "react";
import { Button } from "@unownone/destiny";
import { DOCX_MIME, encodeResumeDocx } from "../packages/word/export.ts";
import type { selectResumeExport } from "../packages/domain/export-selection.ts";

type Snapshot = ReturnType<typeof selectResumeExport>;
export default function ResumeDocxExport({ snapshot }: { snapshot: Snapshot }) {
  const [result, setResult] = useState<{ snapshot: Snapshot; url: string; warnings: string[] }>();
  const [failed, setFailed] = useState<Snapshot>();
  useEffect(() => {
    if (result) return () => URL.revokeObjectURL(result.url);
  }, [result, snapshot]);
  function prepare() {
    try {
      const { bytes, warnings } = encodeResumeDocx(snapshot.draft);
      const url = URL.createObjectURL(new Blob([Uint8Array.from(bytes)], {type: DOCX_MIME}));
      setResult({ snapshot, url, warnings });
      setFailed(undefined);
    } catch {
      setResult(undefined);
      setFailed(snapshot);
    }
  }
  return <>
    <Button type="button" onClick={prepare}>Prepare Word file</Button>
    {failed === snapshot && <p role="alert">Could not prepare Word file. You can retry.</p>}
    {result?.snapshot === snapshot && <>
      <Button asChild><a href={result.url} download={snapshot.filename} type={DOCX_MIME}>Download Word</a></Button>
      {!!result.warnings.length && <p>{result.warnings.join(" ")}</p>}
    </>}
  </>;
}
