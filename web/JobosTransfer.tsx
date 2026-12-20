import { Button } from "@unownone/destiny";
import { useEffect, useRef, useState } from "react";
import { jsonObject, requiredString } from "./api-contract.ts";
import type { ResumePdfDraft } from "./resume-pdf.tsx";

const token = /^[A-Za-z0-9_-]{16,128}$/u;
const maxPdfBytes = 8 * 1024 * 1024;

function receive(
  opener: Window, origin: string, id: string, type: string,
  signal: AbortSignal, send: () => void, nonce?: string,
): Promise<string> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const timeout = window.setTimeout(() => fail(new Error("The jobOS transfer timed out.")), 30_000);
    function cleanup() {
      window.clearTimeout(timeout);
      window.removeEventListener("message", onMessage);
      signal.removeEventListener("abort", onAbort);
    }
    function fail(error: unknown) {
      cleanup();
      reject(error);
    }
    function onAbort() {
      fail(signal.reason);
    }
    function onMessage(event: MessageEvent) {
      if (event.source !== opener || event.origin !== origin) return;
      const message = jsonObject(event.data);
      if (message?.id !== id || message.type !== type ||
        typeof message.nonce !== "string" || !token.test(message.nonce) ||
        (nonce !== undefined && message.nonce !== nonce)) return;
      cleanup();
      resolve(message.nonce);
    }
    window.addEventListener("message", onMessage);
    signal.addEventListener("abort", onAbort, { once: true });
    try {
      send();
    } catch (error) {
      fail(error);
    }
  });
}

export default function JobosTransfer({ draft, api }: {
  draft: ResumePdfDraft & { id: string; revision: number };
  api: (path: string, body?: Record<string, unknown>) => Promise<unknown>;
}) {
  const params = new URLSearchParams(location.hash.slice(1));
  const origin = params.get("jobos") ?? "";
  const id = params.get("transfer") ?? "";
  const opener: Window | null = window.opener;
  const [allowedOrigin, setAllowedOrigin] = useState("");
  const available = Boolean(origin && allowedOrigin === origin);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [status, setStatus] = useState("");
  const active = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!origin || !opener || !token.test(id)) return;
    let live = true;
    void api("/api/jobos-transfer-config").then(response => {
      const origins = jsonObject(response)?.origins;
      if (live && Array.isArray(origins) && origins.includes(origin)) setAllowedOrigin(origin);
    }).catch(() => {});
    return () => {
      live = false;
      active.current?.abort();
    };
  }, [api, id, opener, origin]);

  async function transfer() {
    if (!available || active.current || !opener) return;
    const controller = new AbortController();
    const { signal } = controller;
    active.current = controller;
    setBusy(true);
    setStatus("");
    try {
      if (opener.closed) throw new Error("The jobOS tab is closed.");
      const nonce = await receive(opener, origin, id, "jobos:nonce", signal, () => {
        opener.postMessage({ type: "resume-ai:ready", id }, origin);
      });
      const { resumePdfBlob } = await import("./resume-pdf.tsx");
      const blob = await resumePdfBlob(draft);
      signal.throwIfAborted();
      if (blob.type !== "application/pdf" || blob.size > maxPdfBytes ||
        (await blob.slice(0, 5).text()) !== "%PDF-") throw new Error("Could not prepare the PDF.");
      const pdf = await blob.arrayBuffer();
      const hash = await crypto.subtle.digest("SHA-256", pdf);
      const digest = Array.from(new Uint8Array(hash), value => value.toString(16).padStart(2, "0")).join("");
      signal.throwIfAborted();
      const receipt = requiredString(await api("/api/jobos-transfer", {
        jobosOrigin: origin, transferId: id, nonce, draftId: draft.id, revisionId: draft.revision, digest,
      }), "receipt");
      signal.throwIfAborted();
      await receive(opener, origin, id, "jobos:received", signal, () => {
        opener.postMessage({ type: "resume-ai:pdf", id, nonce, pdf, receipt }, origin, [pdf]);
      }, nonce);
      setSent(true);
      setStatus("PDF sent to jobOS.");
    } catch {
      if (!signal.aborted) setStatus("Could not transfer the PDF. Restart the transfer in jobOS or export the PDF for manual upload.");
    } finally {
      active.current = null;
      if (!signal.aborted) setBusy(false);
    }
  }

  if (!available) return null;
  return (
    <div>
      <Button variant="outline" type="button" disabled={busy || sent} aria-busy={busy} onClick={transfer}>
        {busy ? "Sending PDF…" : "Use this version in jobOS"}
      </Button>
      {status && <p role="status">{status}</p>}
    </div>
  );
}
