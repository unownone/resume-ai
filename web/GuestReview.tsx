import {
  Button,
  Checkbox,
  Label,
  NativeSelect,
  NativeSelectOption,
  Textarea,
} from "@unownone/destiny";
import { useRef, useState } from "react";
import type { ResumeDraft } from "../packages/domain/types.ts";
import {
  proposeReviewCriteria,
  reviewDimensions,
  type ReviewCriterion,
  type ReviewDimension,
} from "./hosted-review-api.ts";
import {
  guestPost,
  guestQuote,
  guestRequest,
  guestUsage,
  parseGuestJob,
  type GuestJob,
  type GuestQuote,
  type GuestRequest,
} from "./guest-review-api.ts";
import { ReviewCreditReadout, ReviewReadout } from "./ReviewReadout.tsx";

type Props = {
  draft: ResumeDraft;
  dirty: boolean;
  selectBlock: (id: string) => void;
  signIn?: () => void;
};
type Run = { request: GuestRequest; quote: GuestQuote; started: boolean };
const messages: Record<string, string> = {
  HOSTED_REVIEW_DISABLED:
    "Guest reviews are currently unavailable. Local evidence checks remain free.",
  GUEST_TRIAL_RATE_LIMIT:
    "A trial has already been issued on this network today.",
  GUEST_TRIAL_REQUIRED: "Allow the trial cookie and request a new quote.",
  QUOTE_EXPIRED_OR_CHANGED:
    "This quote changed or expired. Refresh it before starting.",
  INVALID_INPUT:
    "Check the draft and shorten the job description before trying again.",
  INSUFFICIENT_CREDITS: "No guest trial is available.",
};

export function GuestReview({ draft, dirty, selectBlock, signIn }: Props) {
  const [jd, setJd] = useState("");
  const [criteria, setCriteria] = useState<ReviewCriterion[]>([]);
  const [consent, setConsent] = useState("");
  const signature = JSON.stringify([
    draft.id,
    draft.revision,
    draft.children,
    jd,
    criteria,
  ]);
  const accepted = signature === consent;
  const [run, setRun] = useState<Run>();
  const [job, setJob] = useState<GuestJob>();
  const [available, setAvailable] = useState<number>();
  const [reserved, setReserved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const generation = useRef(0);
  const terminal = job && job.status !== "reserved";
  const pending = run?.started && !terminal;
  const valid = !jd.trim() || (criteria.length > 0 && criteria.length <= 32);
  function fail(reason: unknown) {
    const key = reason instanceof Error ? reason.message : "";
    setError(
      Object.hasOwn(messages, key)
        ? messages[key]
        : "Could not verify the review. Check its status or refresh the quote.",
    );
  }
  async function action(task: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await task();
    } catch (reason) {
      fail(reason);
    } finally {
      setBusy(false);
    }
  }
  function settle(next: GuestJob) {
    setJob(next);
    setAvailable(next.balance.available);
    setReserved(!!next.balance.reserved);
  }
  async function usage() {
    const data = guestUsage.parse(await guestPost("usage", {}));
    setAvailable(data.balance.available);
    setReserved(!!data.balance.reserved);
  }
  async function quote() {
    if (!accepted || !valid) return;
    const request =
      run?.request ??
      guestRequest(
        draft.children,
        jd.trim() ? { text: jd, confirmed: true, criteria } : undefined,
      );
    const session = guestUsage.parse(
      await guestPost("session", { consent: true }),
    );
    setAvailable(session.balance.available);
    setReserved(!!session.balance.reserved);
    const q = guestQuote.parse(await guestPost("quote", request));
    setAvailable(q.available);
    setRun({ request, quote: q, started: !!q.jobId });
    if (q.jobId)
      settle(
        await parseGuestJob(
          await guestPost("status", { jobId: q.jobId }),
          request,
          q.jobId,
        ),
      );
  }
  // Start may wait for completion. Recover its reservation by quoting the
  // identical key, without ever automatically resubmitting a start.
  async function check(cancel: boolean) {
    if (!run) return;
    const token = generation.current;
    let id = job?.jobId ?? run.quote.jobId;
    if (!id && accepted)
      id = guestQuote.parse(await guestPost("quote", run.request)).jobId;
    if (token !== generation.current) return;
    if (!id) {
      setError("Reservation not confirmed. Check again shortly.");
      return;
    }
    const next = await parseGuestJob(
      await guestPost(cancel ? "cancel" : "status", { jobId: id }),
      run.request,
      id,
    );
    if (token !== generation.current) return;
    if (next.status !== "reserved") generation.current++;
    settle(next);
  }
  async function start() {
    if (
      !run ||
      run.started ||
      !accepted ||
      run.quote.available < run.quote.cost
    )
      return;
    const { quote: q, request } = run;
    if (q.expiresAt <= Date.now()) {
      fail(Error("QUOTE_EXPIRED_OR_CHANGED"));
      return;
    }
    const token = ++generation.current;
    setRun({ ...run, started: true });
    setError("");
    try {
      const raw = await guestPost("start", {
        ...request,
        expiresAt: q.expiresAt,
        quoteDigest: q.quoteDigest,
      });
      const next = await parseGuestJob(raw, request, q.jobId);
      if (token === generation.current) {
        if (next.status !== "reserved") generation.current++;
        settle(next);
        setError("");
      }
    } catch (reason) {
      if (token !== generation.current) return;
      fail(reason);
      if (
        reason instanceof Error &&
        [
          "QUOTE_EXPIRED_OR_CHANGED",
          "INVALID_INPUT",
          "HOSTED_REVIEW_DISABLED",
          "GUEST_TRIAL_REQUIRED",
          "INSUFFICIENT_CREDITS",
        ].includes(reason.message)
      )
        setRun(undefined);
    }
  }
  function clear() {
    generation.current++;
    setRun(undefined);
    setJob(undefined);
    setConsent("");
    setError("");
  }
  return (
    <div className="job-review-fields">
      <div className="job-review-section-heading">
        <strong>Guest review</strong>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={busy || !!pending}
          onClick={() => void action(usage)}
        >
          Check trial
        </Button>
      </div>
      {reserved ? (
        <p role="status">Trial reserved for a review in progress.</p>
      ) : available !== undefined ? (
        <ReviewCreditReadout
          kind="guest"
          available={available}
          resetAt={null}
          now={Date.now()}
          onSignIn={signIn}
        />
      ) : (
        <p className="job-review-note">
          One free trial, subject to availability. Use the local checker to keep
          everything on this device.
        </p>
      )}
      {job?.result ? (
        <ReviewReadout
          state="complete"
          result={job.result}
          source="hosted"
          receipt={run?.quote.cost === 0 ? "cached" : "guest-trial"}
          currentRevision={{
            id: accepted ? job.result.revisionId : "changed",
            hash: accepted ? job.result.resumeRevisionHash : "",
          }}
          onEvidence={(id) => selectBlock(id.split(":")[0])}
        />
      ) : (
        <ReviewReadout
          state={pending ? "pending" : "unavailable"}
          status={
            pending
              ? "Checking guest review"
              : job?.resultUnavailable
                ? "Result expired"
                : job?.status === "released"
                  ? "Trial released"
                  : "Not reviewed"
          }
        />
      )}
      {!run && (
        <>
          <Label>Job description (optional)</Label>
          <Textarea
            aria-label="Job description (optional)"
            maxLength={50000}
            value={jd}
            disabled={busy}
            onChange={(e) => {
              setJd(e.target.value);
              setCriteria([]);
              setConsent("");
            }}
          />
          {jd.trim() && (
            <>
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => {
                  setCriteria(proposeReviewCriteria(jd));
                  setConsent("");
                }}
              >
                Find job criteria
              </Button>
              <small>
                Confirm 1–32 exact criteria. Remove irrelevant lines and check
                each category.
              </small>
              <div className="job-review-criteria">
                {criteria.map((c) => (
                  <div key={c.id} className="job-review-hosted-criterion">
                    <span>{jd.slice(c.start, c.end)}</span>
                    <NativeSelect
                      disabled={busy}
                      aria-label="Criterion category"
                      value={c.dimension}
                      onChange={(e) => {
                        const dimension = e.currentTarget
                          .value as ReviewDimension;
                        setCriteria(
                          criteria.map((row) =>
                            row === c ? { ...row, dimension } : row,
                          ),
                        );
                        setConsent("");
                      }}
                    >
                      {Object.entries(reviewDimensions).map(([id, label]) => (
                        <NativeSelectOption key={id} value={id}>
                          {label}
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      onClick={() => {
                        setCriteria(criteria.filter((row) => row !== c));
                        setConsent("");
                      }}
                    >
                      Remove
                    </Button>
                  </div>
                ))}
              </div>
            </>
          )}
          <Label className="job-review-criterion">
            <Checkbox
              checked={accepted}
              disabled={busy || !valid}
              onCheckedChange={(v) => setConsent(v === true ? signature : "")}
            />
            I agree to a 30-day trial cookie and sending the visible draft
            {dirty ? " including unsaved edits" : ""}
            {jd.trim() ? " and job text with these confirmed criteria" : ""} for
            a quote. Starting sends review evidence to Jev. Private results are
            temporary.
          </Label>
        </>
      )}
      {run && !accepted && (
        <p role="status">
          The draft changed. Request a new quote for the current snapshot.
        </p>
      )}
      {run && !pending && !terminal && (
        <p role="status">
          {run.quote.cost === 1
            ? "Uses one trial on completion."
            : "No additional charge."}{" "}
          Quote expires at {new Date(run.quote.expiresAt).toLocaleTimeString()}.
        </p>
      )}
      {error && (
        <p role="alert" className="job-review-note">
          {error}
        </p>
      )}
      {!run || (!terminal && !pending && accepted) ? (
        <Button
          type="button"
          variant="outline"
          disabled={busy || !accepted || !valid}
          onClick={() => void action(quote)}
        >
          {run ? "Refresh quote" : "Get guest quote"}
        </Button>
      ) : null}
      {run &&
        !terminal &&
        !pending &&
        accepted &&
        run.quote.available >= run.quote.cost && (
          <Button type="button" disabled={busy} onClick={() => void start()}>
            Start guest review
          </Button>
        )}
      {pending && (
        <>
          <Button
            type="button"
            disabled={busy}
            onClick={() => void action(() => check(false))}
          >
            Check status
          </Button>
          <Button
            type="button"
            disabled={busy}
            variant="outline"
            onClick={() => void action(() => check(true))}
          >
            Cancel review
          </Button>
        </>
      )}
      {run && (
        <Button type="button" variant="ghost" disabled={busy} onClick={clear}>
          {pending ? "Leave review running" : "Back to guest setup"}
        </Button>
      )}
      {signIn && available !== 0 && (
        <Button type="button" variant="outline" onClick={signIn}>
          Sign in for daily reviews
        </Button>
      )}
    </div>
  );
}
