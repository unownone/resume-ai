import { useEffect, useMemo, useState } from "react";
import { Badge, Button, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, RevisionTimeline } from "@unownone/destiny";
import { ArrowLeft, Clipboard, ExternalLink, FileDown, FileText, MoreHorizontal, RotateCcw } from "lucide-react";
import type { ResumeDraft } from "../packages/domain/types.ts";
import type { RevisionTimestamp } from "./workspace-actions.ts";
import { historyGroups, publicationIsCurrent, publicationPaths, publicationTarget, type VerifiedPublication } from "./history-timeline.ts";
import { workspacePath } from "./routes.ts";
import "./workspace-history.css";

/** Verify the current publication via status and media type before presenting
 * actions. The server checks identity and revision again at click time. */
export function useVerifiedPublication(current?: ResumeDraft | null): VerifiedPublication | undefined {
  const target = publicationTarget(current);
  const key = target ? target.draftId + ":" + target.slug + ":" + target.revision : "";
  const [verified, setVerified] = useState<{ key: string; publication: VerifiedPublication } | null>(null);
  useEffect(() => {
    if (!target) { setVerified(null); return; }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    const paths = publicationPaths(target);
    const check = async (url: string, type: string) => {
      const response = await fetch(url, {
        method: "HEAD", cache: "no-store", credentials: "same-origin",
        signal: controller.signal,
      });
      return response.ok && !response.redirected && response.headers.get("content-type")?.toLowerCase().includes(type);
    };
    void Promise.allSettled([check(paths.metadataHref, "application/json"), check(paths.pdfHref, "application/pdf")]).then(([publicResult, pdfResult]) => {
      if (controller.signal.aborted) return;
      if (publicResult.status !== "fulfilled" || !publicResult.value) {
        setVerified(null);
        return;
      }
      setVerified({
        key, publication: {
          ...target, href: paths.href,
          ...(pdfResult.status === "fulfilled" && pdfResult.value && { pdfHref: paths.pdfHref }),
        },
      });
    }).finally(() => clearTimeout(timeout));
    return () => { clearTimeout(timeout); controller.abort(); };
  }, [key]);
  // Return only results associated with the current target, even before a new
  // effect runs. Old publication actions never flash on another resume.
  return verified?.key === key ? verified.publication : undefined;
}

export type WorkspaceHistoryProps = {
  current: ResumeDraft;
  history: readonly ResumeDraft[] | null;
  metadata?: readonly RevisionTimestamp[];
  publishedSnapshot?: ResumeDraft | null;
  publication?: VerifiedPublication;
  selectedRevision?: number;
  onSelectRevision: (snapshot: ResumeDraft) => void;
  onRestore: (snapshot: ResumeDraft) => void;
  restoreDisabled?: boolean;
  busy?: boolean;
  copy?: (value: string) => void | Promise<void>;
  /** Guest workspaces do not have durable revision links. */
  guest?: boolean;
};

function PublicationActions({ publication, revision }: { publication: VerifiedPublication; revision: number }) {
  return <>
    <Button asChild variant="ghost" size="icon-sm" className="history-action">
      <a href={publication.href} target="_blank" rel="noopener noreferrer" aria-label={"Open published revision " + revision} title="Open published link">
        <ExternalLink size={15} aria-hidden="true" />
      </a>
    </Button>
    {publication.pdfHref && <Button asChild variant="ghost" size="icon-sm" className="history-action">
      <a href={publication.pdfHref} type="application/pdf" download={"resume-r" + revision + ".pdf"} aria-label={"Download published revision " + revision} title="Download published PDF">
        <FileDown size={15} aria-hidden="true" />
      </a>
    </Button>}
  </>;
}

export function WorkspaceHistory({
  current, history, metadata, publishedSnapshot, publication,
  selectedRevision, onSelectRevision, onRestore, restoreDisabled, busy, copy, guest,
}: WorkspaceHistoryProps) {
  const groups = useMemo(() => historyGroups(current, history, metadata, publishedSnapshot),
    [current, history, metadata, publishedSnapshot]);
  const versions = groups.flatMap(group => group.entries);
  if (guest) return <div className="workspace-history"><div className="history-heading"><h2>History</h2></div>
    <p>Sign in to keep your saved versions.</p></div>;
  return <div className="workspace-history">
    <div className="history-heading">
      <h2>History</h2>
      <small>{history === null ? "Loading…" : versions.length + (versions.length === 1 ? " version" : " versions")}</small>
    </div>
    <RevisionTimeline
      selected={String(selectedRevision ?? current.revision)}
      onSelect={id => {
        const snapshot = versions.find(entry => String(entry.snapshot.revision) === id)?.snapshot;
        if (snapshot) onSelectRevision(snapshot);
      }}
      groups={groups.map(group => ({
        label: group.label,
        entries: group.entries.map(entry => {
          const snapshot = entry.snapshot;
          const revision = snapshot.revision;
          const live = publicationIsCurrent(publication, current, revision) ? publication : undefined;
          return {
            id: String(revision), title: "v" + revision, time: entry.time, status: entry.status, tone: entry.tone,
            actions: <>
              {live && <PublicationActions publication={live} revision={revision} />}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button size="icon-sm" variant="ghost" type="button" className="history-action" aria-label={"Actions for revision " + revision} title={"Actions for revision " + revision}>
                    <MoreHorizontal size={16} aria-hidden="true" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="history-menu">
                  <DropdownMenuItem onSelect={() => onSelectRevision(snapshot)}>
                    <FileText size={16} aria-hidden="true" />Review revision
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <a href={workspacePath("Editor", current.id) + "/revisions/" + revision} target="_blank" rel="noopener noreferrer">
                      <ExternalLink size={16} aria-hidden="true" />Open private preview / export
                    </a>
                  </DropdownMenuItem>
                  {live && copy && <DropdownMenuItem onSelect={() => copy(location.origin + live.href)}>
                    <Clipboard size={16} aria-hidden="true" />Copy published link
                  </DropdownMenuItem>}
                  {revision !== current.revision && <DropdownMenuItem disabled={restoreDisabled || busy} onSelect={() => onRestore(snapshot)}>
                    <RotateCcw size={16} aria-hidden="true" />Restore as draft
                  </DropdownMenuItem>}
                </DropdownMenuContent>
              </DropdownMenu>
            </>,
          };
        }),
      }))}
    />
    {history !== null && versions.length === 1 && <small className="history-empty">Earlier versions appear after saving changes.</small>}
  </div>;
}

export function WorkspaceHistoryPreviewBar({
  snapshot, current, publication, onBack, onRestore, restoreDisabled,
}: {
  snapshot: ResumeDraft;
  current: ResumeDraft;
  publication?: VerifiedPublication;
  onBack: () => void;
  onRestore: (snapshot: ResumeDraft) => void;
  restoreDisabled?: boolean;
}) {
  const live = publicationIsCurrent(publication, current, snapshot.revision) ? publication : undefined;
  const published = publicationTarget(current)?.revision === snapshot.revision;
  return <div className="history-preview-bar" aria-label="Saved revision preview">
    <div className="history-preview-title">
      <Button variant="ghost" size="icon-sm" className="history-back" type="button" onClick={onBack} aria-label="Back to history" title="Back to history">
        <ArrowLeft size={18} aria-hidden="true" />
      </Button>
      <div className="history-preview-text">
        <div><strong>Revision {snapshot.revision}</strong>{published && <Badge variant="secondary">Published</Badge>}</div>
        <small>Read only</small>
      </div>
    </div>
    <div role="group" aria-label="Revision actions" className="history-preview-actions">
      {live && <PublicationActions publication={live} revision={snapshot.revision} />}
      {snapshot.revision !== current.revision && <Button variant="outline" size="sm" className="history-restore" type="button" disabled={restoreDisabled} onClick={() => onRestore(snapshot)}>
        <RotateCcw size={14} aria-hidden="true" />Restore
      </Button>}
    </div>
  </div>;
}
