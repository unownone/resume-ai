import { OwnerReviewReadout } from "./OwnerReviewReadout.tsx";
import { ReviewComparison } from "./ReviewReadout.tsx";
import { useReviewBinding } from "./review-binding.ts";
import { Badge, Button } from "@unownone/destiny";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ResumeDraft } from "../packages/domain/types.ts";
import type { ReviewTransport } from "./hosted-review-api.ts";
import {
  deleteReviewHistory,
  fetchReviewHistory,
  fetchReviewHistoryResult,
  type ReviewHistoryItem,
} from "./review-history-api.ts";
import type { VerifiedReview } from "./hosted-review-api.ts";

type Loaded = {
  item: ReviewHistoryItem;
  result?: VerifiedReview;
  error?: string;
  busy?: boolean;
};
const stamp = (n: number) =>
  new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(n);
const score = (n: number | null | undefined) => (n == null ? "—" : String(n));
export function ReviewHistory({
  draft,
  dirty,
  selectBlock,
  transport,
  owner,
}: {
  draft: ResumeDraft;
  dirty: boolean;
  selectBlock: (id: string) => void;
  transport: ReviewTransport;
  owner: string;
}) {
  const { isBound, currentHash } = useReviewBinding(draft, dirty);
  const [next, setNext] = useState<{ createdAt: number; jobId: string }>();
  const [items, setItems] = useState<Loaded[]>([]),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [confirm, setConfirm] = useState<string | null>(null),
    [compare, setCompare] = useState<string[]>([]);
  // Fence every pending response to the exact committed owner/draft/revision/
  // transport. Clear previous rows and confirmations before the new scope
  // paints, including when this component is reused rather than remounted.
  const scope = useRef(0);
  useLayoutEffect(() => {
    const token = ++scope.current;
    const live = () => token === scope.current;
    setBusy(true);
    setError("");
    setItems([]);
    setNext(undefined);
    setCompare([]);
    setConfirm(null);
    if (!owner) { setBusy(false); return; }
    fetchReviewHistory(transport, { id: draft.id, revision: draft.revision })
      .then((page) => {
        if (live()) {
          setNext(page.next);
          setItems(page.items.map((item) => ({ item })));
        }
      })
      .catch(() => {
        if (live()) setError("Private review history could not be loaded.");
      })
      .finally(() => {
        if (live()) setBusy(false);
      });
    return () => {
      scope.current++;
    };
  }, [transport, owner, draft.id, draft.revision]);
  const load = async (jobId: string) => {
    const row = items.find((x) => x.item.jobId === jobId);
    if (!row || row.result || row.busy) return;
    const token = scope.current;
    setItems((old) =>
      old.map((x) =>
        x.item.jobId === jobId ? { ...x, busy: true, error: undefined } : x,
      ),
    );
    try {
      const result = await fetchReviewHistoryResult(transport, row.item, {
        id: draft.id,
        revision: draft.revision,
      });
      if (token !== scope.current) return;
      setItems((old) =>
        old.map((x) =>
          x.item.jobId === jobId ? { ...x, result, busy: false } : x,
        ),
      );
    } catch {
      if (token !== scope.current) return;
      setItems((old) =>
        old.map((x) =>
          x.item.jobId === jobId
            ? {
                ...x,
                busy: false,
                error:
                  "This result could not be verified or is no longer available.",
              }
            : x,
        ),
      );
    }
  };
  const remove = async (jobId: string) => {
    const token = scope.current;
    try {
      await deleteReviewHistory(transport, jobId);
      if (token !== scope.current) return;
      setItems((old) => old.filter((x) => x.item.jobId !== jobId));
      setCompare((old) => old.filter((id) => id !== jobId));
      setConfirm(null);
    } catch {
      if (token !== scope.current) return;
      setError("The review could not be deleted.");
      setConfirm(null);
    }
  };
  const pair = useMemo(
    () =>
      compare.length === 2
        ? compare
            .map((id) => items.find((x) => x.item.jobId === id))
            .filter((x): x is Loaded => !!x && !!x.result)
        : [],
    [compare, items],
  );
  const compatible =
    pair.length === 2 &&
    pair[0].result!.rubricVersion === pair[1].result!.rubricVersion &&
    pair[0].result!.parserVersion === pair[1].result!.parserVersion &&
    pair[0].result!.providerId === pair[1].result!.providerId &&
    pair[0].result!.modelId === pair[1].result!.modelId &&
    pair[0].result!.promptVersion === pair[1].result!.promptVersion;
  async function more() {
    if (!next || busy) return;
    const token = scope.current;
    setBusy(true);
    setError("");
    try {
      const page = await fetchReviewHistory(transport, draft, next);
      if (token !== scope.current) return;
      setNext(page.next);
      setItems((old) => [
        ...old,
        ...page.items
          .filter((item) => !old.some((r) => r.item.jobId === item.jobId))
          .map((item) => ({ item })),
      ]);
    } catch {
      if (token === scope.current) setError("Could not load older reviews.");
    } finally {
      if (token === scope.current) setBusy(false);
    }
  }
  if (!owner)
    return (
      <section aria-label="Review history">
        <p>Sign in to view private review history.</p>
      </section>
    );
  return (
    <section aria-label="Review history" className="stack">
      <header>
        <h2>Review history</h2>
        <p>
          Private hosted reviews for this resume. History is tied to the exact
          saved revision.
        </p>
      </header>
      {busy && <p role="status">Loading review history…</p>}
      {error && <p role="alert">{error}</p>}
      {!busy && !error && !items.length && (
        <p>No hosted reviews for this resume yet.</p>
      )}
      {items.map(({ item, result, error: rowError, busy: rowBusy }) => (
        <article key={item.jobId} className="review-history-item">
          <div className="row wrap">
            <strong>{stamp(item.createdAt)}</strong>
            <Badge variant="outline">
              Revision {item.revisionId.split(":").at(-1)}
            </Badge>
            {item.revisionId === `${draft.id}:${draft.revision}` ? (
              <Badge variant={dirty ? "secondary" : "outline"}>
                {dirty ? "Unsaved edits" : "Current revision"}
              </Badge>
            ) : (
              <Badge variant="secondary">Stale revision</Badge>
            )}
          </div>
          <div className="row wrap">
            <Badge variant="outline">Quality {score(item.qualityScore)}</Badge>
            <Badge variant="outline">Match {score(item.matchScore)}</Badge>
            <small>
              Rubric {item.rubric} · {item.model}
            </small>
          </div>
          <div className="row wrap">
            <Button
              size="sm"
              variant="outline"
              type="button"
              disabled={rowBusy}
              onClick={() =>
                result
                  ? (setCompare((old) => old.filter((id) => id !== item.jobId)),
                    setItems((old) =>
                      old.map((x) =>
                        x.item.jobId === item.jobId
                          ? { ...x, result: undefined }
                          : x,
                      ),
                    ))
                  : void load(item.jobId)
              }
            >
              {rowBusy ? "Loading…" : result ? "Hide evidence" : "Open result"}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              type="button"
              aria-pressed={compare.includes(item.jobId)}
              onClick={() => {
                if (!result) void load(item.jobId);
                setCompare((old) =>
                  old.includes(item.jobId)
                    ? old.filter((id) => id !== item.jobId)
                    : old.length < 2
                      ? [...old, item.jobId]
                      : [old[1], item.jobId],
                );
              }}
            >
              Compare
            </Button>
            <Button
              size="sm"
              variant="ghost"
              type="button"
              onClick={() => setConfirm(item.jobId)}
            >
              Delete
            </Button>
          </div>
          {rowError && <p role="alert">{rowError}</p>}
          {confirm === item.jobId && (
            <div role="group" aria-label="Confirm review deletion">
              <p>Delete this private review result? This cannot be undone.</p>
              <Button
                size="sm"
                type="button"
                variant="destructive"
                onClick={() => void remove(item.jobId)}
              >
                Delete result
              </Button>
              <Button
                size="sm"
                type="button"
                variant="ghost"
                onClick={() => setConfirm(null)}
              >
                Keep result
              </Button>
            </div>
          )}
          {result && (
            <OwnerReviewReadout
              owner={owner} transport={transport} draft={draft} dirty={dirty} review={{source:"hosted",id:item.jobId}}
              state="complete"
              result={result}
              currentRevision={{
                id: draft.id + ":" + draft.revision,
                hash: isBound(result) ? (currentHash ?? "") : "",
              }}
              source="hosted"
              receipt="cached"
              onEvidence={(id) => selectBlock(id.split(":")[0])}
            />
          )}
        </article>
      ))}
      {next && (
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          onClick={() => void more()}
        >
          Load older reviews
        </Button>
      )}
      {pair.length === 2 && (
        <div className="stack">
          <h3>Compare selected reviews</h3>
          {compatible ? (
            <ReviewComparison
              first={pair[0].result!}
              second={pair[1].result!}
            />
          ) : (
            <p>
              Different rubric, parser, provider, model or prompt versions. No
              delta is calculated.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
