import React, { useEffect, useState } from "react";
import Preview, { PublicResumeDocument } from "./Preview.tsx";
import ResumePdfExport from "./ResumePdfExport.tsx";
import { previewData } from "./api-contract.ts";
import "./public-reader.css";

const validSlug = /^[a-z0-9-]{1,60}$/u;

type ReaderResult = { status: "loading" | "missing" | "unavailable" }
  | { status: "ready"; draft: ReturnType<typeof previewData> };

export default function PublicResumeReader({ slug }: { slug: string }) {
  const [paperOnPhone, setPaperOnPhone] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<ReaderResult>(() => ({
    status: validSlug.test(slug) ? "loading" : "missing",
  }));

  useEffect(() => {
    document.title = "Resume · resume.ai";
    if (!validSlug.test(slug)) return;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    let active = true;
    async function load() {
      try {
        const response = await fetch("/api/public/" + encodeURIComponent(slug), {
          // The resume itself is public, but the preview host may require its
          // same-origin Cloudflare Access cookie before the Worker can serve it.
          credentials: "same-origin",
          signal: controller.signal,
        });
        if (!active) return;
        if (response.status === 404) {
          setResult({ status: "missing" });
          return;
        }
        if (!response.ok) throw Error("Unable to load the resume");
        const draft = previewData(await response.json());
        if (active) setResult({ status: "ready", draft });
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
  }, [slug, attempt]);

  if (result.status === "loading")
    return (
      <main className="public-reader" aria-busy="true">
        <div className="public-message">
          <p role="status">Loading resume…</p>
        </div>
      </main>
    );

  if (result.status !== "ready") {
    const missing = result.status === "missing";
    return (
      <main className="public-reader">
        <div className="public-message">
          <h1>{missing ? "Resume not found" : "Couldn’t load this resume"}</h1>
          <p>{missing ? "This link may have been removed or changed." : "Please try again in a moment."}</p>
          {!missing && (
            <button type="button" onClick={() => {
              setResult({ status: "loading" });
              setAttempt((value) => value + 1);
            }}>Try again</button>
          )}
        </div>
      </main>
    );
  }

  return (
    <main className="public-reader">
      <div className="public-tools" role="group" aria-label="Resume view options">
        <button type="button" className="reader-layout" aria-pressed={paperOnPhone}
          onClick={() => setPaperOnPhone((previous) => !previous)}>
          {paperOnPhone ? "Reading view" : "Page layout"}
        </button>
        <ResumePdfExport draft={result.draft} />
      </div>
      <article aria-label="Published resume" data-phone-paper={paperOnPhone}>
        <div className="public-paper"><Preview draft={result.draft} readonly publicPages /></div>
        <div className="public-flow"><PublicResumeDocument draft={result.draft} /></div>
      </article>
      <footer>
        Build your own at <a href="https://resumes.ikr.one/">resumes.ikr.one</a>
      </footer>
    </main>
  );
}
