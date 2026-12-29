import { Button, Card, Spinner } from "@unownone/destiny";
import { Surface } from "./Surface.tsx";
import React, { useEffect, useState } from "react";
import Preview, { PublicResumeDocument } from "./Preview.tsx";
import ResumePdfExport from "./ResumePdfExport.tsx";
import { jsonObject, previewData } from "./api-contract.ts";
import { ExternalLink, FileDown } from "lucide-react";
import "./public-reader.css";
import { PublicReaderFooter } from "./Attribution.tsx";
import { captureAnalyticsEvent } from "./analytics.ts";
import { publicRevisionMatches, publicRevisionQuery } from "./routes.ts";

const validSlug = /^[a-z0-9-]{1,60}$/u;

type ReaderResult =
  | { status: "loading" | "missing" | "unavailable" }
  | { status: "ready"; draft: ReturnType<typeof previewData>; pdfUrl?: string };

export default function PublicResumeReader({ slug, revision, draftId }: {
  slug: string; revision?: number; draftId?: string;
}) {
  const [paperOnPhone, setPaperOnPhone] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<ReaderResult>(() => ({
    status: validSlug.test(slug) ? "loading" : "missing",
  }));

  useEffect(() => {
    document.title = "Resume · Resume AI";
    if (!validSlug.test(slug)) return;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    let active = true;
    async function load() {
      try {
        const response = await fetch("/api/public/" + encodeURIComponent(slug) + publicRevisionQuery(revision, draftId), {
          // The resume itself is public, but the preview host may require its
          // same-origin Cloudflare Access cookie before the Worker can serve it.
          credentials: "same-origin",
          cache: "no-store",
          signal: controller.signal,
        });
        if (!active) return;
        if (response.status === 404) {
          setResult({ status: "missing" });
          return;
        }
        if (!response.ok) throw Error("Unable to load the resume");
        const payload: unknown = await response.json();
        const draft = previewData(payload);
        if (!publicRevisionMatches({ revision, draftId }, draft)) {
          if (active) setResult({ status: "missing" });
          return;
        }
        const publishedPath = "/api/public/" + encodeURIComponent(slug) + "/pdf";
        const legacyPdf = publishedPath + publicRevisionQuery(draft.revision);
        const exactPdf = publishedPath + publicRevisionQuery(draft.revision, draft.id);
        // Preserve the ordinary server response contract, but bind downloads
        // to the observed draft ID as well, so slug reuse can't swap documents.
        const authorized = jsonObject(payload)?.pdfUrl;
        const pdfUrl = authorized === legacyPdf || authorized === exactPdf ? exactPdf : undefined;
        if (active) setResult({ status: "ready", draft, pdfUrl });
      } catch {
        if (active) setResult({ status: "unavailable" });
      } finally {
        clearTimeout(timer);
      }
    }
    load();
    return () => {
      active = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [slug, revision, draftId, attempt]);

  if (result.status === "loading")
    return (
      <Surface className="public-reader" aria-busy="true">
        <Card className="public-message">
          <p role="status">
            <Spinner aria-hidden="true" /> Loading resume…
          </p>
        </Card>
        <PublicReaderFooter />
      </Surface>
    );

  if (result.status !== "ready") {
    const missing = result.status === "missing";
    return (
      <Surface className="public-reader">
        <Card className="public-message">
          <h1>{missing ? "Resume not found" : "Couldn’t load this resume"}</h1>
          <p>
            {missing
              ? "This link may have been removed or changed."
              : "Please try again in a moment."}
          </p>
          {!missing && (
            <Button
              variant="default"
              type="button"
              onClick={() => {
                setResult({ status: "loading" });
                setAttempt((value) => value + 1);
              }}
            >
              Try again
            </Button>
          )}
        </Card>
        <PublicReaderFooter />
      </Surface>
    );
  }

  return (
    <Surface className="public-reader">
      <div className="public-tools" role="group" aria-label="Resume view options" onClickCapture={(event) => {
        const target = event.target instanceof Element ? event.target.closest("a[download], button") : null;
        if (!target) return;
        const label = (target.getAttribute("aria-label") || target.textContent || "").toLowerCase();
        if (target instanceof HTMLAnchorElement && target.hasAttribute("download")) {
          captureAnalyticsEvent("published_resume_downloaded", { format: "pdf", actor: "viewer" });
        } else if (label.includes("retry")) {
          captureAnalyticsEvent("export_failed", { format: "pdf", actor: "viewer", reason: "prepare" });
        }
      }}>
        <Button variant="outline" type="button" className="reader-layout" aria-pressed={paperOnPhone}
          onClick={() => setPaperOnPhone((previous) => !previous)}>
          {paperOnPhone ? "Reading view" : "Page layout"}
        </Button>
        {result.pdfUrl ? (
          <div className="row" role="group" aria-label="Published PDF">
            <Button asChild variant="outline">
              <a href={result.pdfUrl} type="application/pdf" target="_blank" rel="noopener">
                <ExternalLink size={16} aria-hidden="true" /> View PDF
              </a>
            </Button>
            <Button asChild variant="outline">
              <a href={result.pdfUrl} type="application/pdf" download="resume.pdf"
                onClick={() => captureAnalyticsEvent("published_resume_downloaded", { format: "pdf", actor: "viewer" })}>
                <FileDown size={16} aria-hidden="true" /> Download PDF
              </a>
            </Button>
          </div>
        ) : <ResumePdfExport draft={result.draft} />}
      </div>
      <article aria-label="Published resume" data-phone-paper={paperOnPhone}>
        <div className="public-paper"><Preview draft={result.draft} readonly publicPages /></div>
        <div className="public-flow"><PublicResumeDocument draft={result.draft} /></div>
      </article>
      <PublicReaderFooter />
    </Surface>
  );
}
