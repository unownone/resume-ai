import type { ResumeDraft } from "../packages/domain/types.ts";
import type { RevisionTimestamp } from "./workspace-actions.ts";
import { publicRevisionQuery } from "./routes.ts";

export type PublicationTarget = { draftId: string; revision: number; slug: string };
export type VerifiedPublication = PublicationTarget & { href: string; pdfHref?: string };
export type HistoryEntry = {
  snapshot: ResumeDraft;
  status?: string;
  tone?: "current" | "positive" | "neutral";
  time: string;
  published: boolean;
};
export type HistoryGroup = { label: string; entries: HistoryEntry[] };

const validSlug = /^[a-z0-9-]{1,60}$/u;
const validDraftId = /^[A-Za-z0-9_-]{1,128}$/u;
const validRevision = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 1 && value < 1e15;

export function publicationTarget(draft?: ResumeDraft | null): PublicationTarget | undefined {
  if (!draft || !draft.slug || !validSlug.test(draft.slug) || !validDraftId.test(draft.id) ||
      !validRevision(draft.publishedRevision) || draft.publishedRevision > draft.revision) return;
  return { draftId: draft.id, slug: draft.slug, revision: draft.publishedRevision };
}
export function publicationPaths(target: PublicationTarget) {
  const query = publicRevisionQuery(target.revision, target.draftId);
  return {
    href: "/r/" + target.slug + query,
    metadataHref: "/api/public/" + target.slug + query,
    pdfHref: "/api/public/" + target.slug + "/pdf" + query,
  };
}
export function publicationIsCurrent(publication: VerifiedPublication | undefined, current: ResumeDraft, revision: number): publication is VerifiedPublication {
  const target = publicationTarget(current);
  return !!publication && !!target && publication.draftId === target.draftId &&
    publication.revision === revision && publication.revision === target.revision && publication.slug === target.slug;
}

function dateKey(value: Date) {
  return value.getFullYear() + ":" + value.getMonth() + ":" + value.getDate();
}
function dayLabel(date: Date, now: Date) {
  const previous = new Date(now);
  previous.setDate(now.getDate() - 1);
  return dateKey(now) === dateKey(date) ? "Today" :
    dateKey(previous) === dateKey(date) ? "Yesterday" :
    date.toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" });
}

/** Owner snapshots are immutable content. The current head is authoritative for
 * whether a publication is live; a known prior publication is history, never
 * permission to construct an old public URL. Missing dates stay unknown. */
export function historyGroups(current: ResumeDraft, history: readonly ResumeDraft[] | null,
  metadata: readonly RevisionTimestamp[] = [], publishedSnapshot?: ResumeDraft | null,
  now = new Date()): HistoryGroup[] {
  const live = publicationTarget(current);
  const snapshots = new Map<number, ResumeDraft>([[current.revision, current]]);
  for (const item of history ?? []) {
    if (item.id === current.id && validRevision(item.revision) && item.revision < current.revision)
      snapshots.set(item.revision, item);
  }
  if (live && publishedSnapshot?.id === current.id && publishedSnapshot.revision === live.revision &&
      live.revision < current.revision && !snapshots.has(live.revision))
    snapshots.set(live.revision, publishedSnapshot);
  const publishedEarlier = new Set<number>();
  for (const snapshot of snapshots.values()) {
    const proof = publicationTarget(snapshot);
    if (proof) publishedEarlier.add(proof.revision);
  }
  const stamps = new Map(metadata.filter(item => validRevision(item.revision) &&
    Number.isSafeInteger(item.savedAt) && item.savedAt >= 0 && item.savedAt <= 8.64e15)
    .map(item => [item.revision, item.savedAt]));
  const groups = new Map<string, HistoryGroup>();
  const ordered = [...snapshots.values()].sort((a, b) => b.revision - a.revision);
  for (const snapshot of ordered) {
    const isCurrent = snapshot.revision === current.revision;
    const published = snapshot.revision === live?.revision;
    const date = stamps.has(snapshot.revision) ? new Date(stamps.get(snapshot.revision)!) : undefined;
    const label = date ? dayLabel(date, now) : isCurrent ? "Current revision" : "Earlier revisions";
    const key = date ? dateKey(date) : label;
    const entry: HistoryEntry = {
      snapshot, published,
      status: isCurrent ? published ? "Current · Published" : "Current" :
        published ? "Published" : publishedEarlier.has(snapshot.revision) ? "Previously published" : undefined,
      tone: isCurrent ? "current" : published ? "positive" : "neutral",
      time: date ? date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }) : "Date unavailable",
    };
    if (!groups.has(key)) groups.set(key, { label, entries: [] });
    groups.get(key)!.entries.push(entry);
  }
  return [...groups.values()];
}
