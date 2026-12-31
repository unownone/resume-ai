import { cleanFeedbackNote, NOTE_LIMIT } from "./feedback-note.ts";
import { feedbackOptedOut } from "./analytics.ts";
import {
  Button,
  Textarea,
  ToggleGroup,
  ToggleGroupItem,
} from "@unownone/destiny";
import { MessageSquare, Star, X } from "lucide-react";
import { useRef, useState, useId } from "react";
import { createPortal } from "react-dom";
import type { WorkspacePage } from "./workspace-state.ts";
import "./workspace-feedback.css";

async function send(path: string, data: unknown) {
  try {
    return (
      await fetch("/api/feedback" + path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
        credentials: "omit",
        referrerPolicy: "no-referrer",
        redirect: "error",
        signal: AbortSignal.timeout(30000),
      })
    ).status;
  } catch {
    return 0;
  }
}
const quiet = "ph-no-capture ph-no-autocapture";
export function WorkspaceFeedback({
  page,
  portal,
  compact,
  toolbar = false,
}: {
  page: WorkspacePage;
  portal?: HTMLElement | null;
  compact?: boolean;
  phone?: boolean;
  toolbar?: boolean;
}) {
  const [open, toggle] = useState(false),
    [details, expand] = useState(false),
    [note, write] = useState(""),
    [kind, choose] = useState("feedback");
  const [rating, setRating] = useState(0),
    [status, setStatus] = useState(""),
    [delivery, setDelivery] = useState("");
  const id = useId(),
    trigger = useRef<HTMLButtonElement>(null),
    panel = useRef<HTMLElement>(null);
  const event = useRef<{ id: string; rating: number; screen: string } | null>(
    null,
  );
  const submission = useRef<{
    id: string;
    kind: string;
    message: string;
  } | null>(null);
  const submitting = useRef(false);
  function close() {
    if (panel.current?.contains(document.activeElement))
      trigger.current?.focus({ preventScroll: true });
    toggle(false);
  }
  async function rate(value: number, retry = false) {
    if (event.current && !retry) return;
    event.current ??= {
      id: crypto.randomUUID(),
      rating: value,
      screen:
        page === "Editor" ? "editor" : page === "Resumes" ? "resumes" : "other",
    };
    setRating(value);
    setStatus("Sending…");
    expand(true);
    const code = feedbackOptedOut()
      ? 503
      : await send("/rating", event.current);
    setStatus(
      code === 201
        ? "Thanks for rating!"
        : code === 503
          ? "Analytics off · rating not sent"
          : "Rating not sent",
    );
  }
  const title = "Help & feedback";
  const card = (
    <section
      ref={panel}
      id={id}
      aria-label={title}
      className={"feedback-panel " + quiet}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          close();
        }
      }}
    >
      <div className="feedback-row">
        <strong>How’s Resume AI?</strong>
        <Button
          variant="ghost"
          type="button"
          aria-label="Close feedback"
          onMouseDown={(e) => e.preventDefault()}
          onClick={close}
        >
          <X size={16} />
        </Button>
      </div>
      <div
        className="feedback-stars"
        role="radiogroup"
        aria-label="Rate Resume AI"
      >
        {[1, 2, 3, 4, 5].map((n) => (
          <Button
            key={n}
            type="button"
            variant="ghost"
            role="radio"
            aria-label={n === 1 ? "1 star" : n + " stars"}
            aria-checked={rating === n}
            aria-disabled={!!rating}
            tabIndex={n === (rating || 1) ? 0 : -1}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => rate(n)}
            onKeyDown={(e) => {
              if (
                !rating &&
                ["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp"].includes(
                  e.key,
                )
              ) {
                e.preventDefault();
                const next = (n + (/Right|Down/.test(e.key) ? 0 : 3)) % 5;
                (
                  e.currentTarget.parentElement?.children[next] as HTMLElement
                ).focus();
                // Only Space or Enter submits. Arrow keys explore the scale.
              }
            }}
          >
            <Star
              aria-hidden
              size={21}
              fill={n <= rating ? "currentColor" : "none"}
            />
          </Button>
        ))}
      </div>
      <div className="feedback-row">
        <small role="status">{status || "Anonymous · PostHog"}</small>
        {status.endsWith("not sent") ? (
          <Button variant="ghost" onClick={() => rate(rating, true)}>
            Retry
          </Button>
        ) : (
          !details && (
            <Button variant="ghost" onClick={() => expand(true)}>
              Add a note
            </Button>
          )
        )}
      </div>
      {details &&
        (delivery === "sent" ? (
          <p role="status">Note received. Thank you!</p>
        ) : (
          <form
            className="feedback-form"
            onSubmit={async (e) => {
              e.preventDefault();
              if (submitting.current) return;
              const message = cleanFeedbackNote(note);
              if (!message) {
                setDelivery("invalid");
                return;
              }
              if (feedbackOptedOut()) {
                setDelivery("off");
                return;
              }
              if (
                submission.current?.message !== message ||
                submission.current.kind !== kind
              )
                submission.current = { id: crypto.randomUUID(), kind, message };
              submitting.current = true;
              setDelivery("pending");
              const code = await send("", submission.current);
              submitting.current = false;
              setDelivery(
                code === 201
                  ? "sent"
                  : code === 503
                    ? "off"
                    : code === 422
                      ? "invalid"
                      : "failed",
              );
              if (code === 201) {
                write("");
                submission.current = null;
              }
            }}
          >
            <ToggleGroup
              type="single"
              aria-label="Category"
              value={kind}
              onValueChange={(v) => v && choose(v)}
              disabled={delivery === "pending"}
            >
              {["Feedback", "Bug", "Support"].map((v) => (
                <ToggleGroupItem key={v} value={v.toLowerCase()}>
                  {v}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            <Textarea
              aria-label="Message"
              rows={2}
              maxLength={NOTE_LIMIT}
              autoComplete="off"
              spellCheck={false}
              placeholder="Optional note · Leave out personal details and resume text"
              value={note}
              readOnly={delivery === "pending"}
              onChange={(e) => {
                write(e.target.value);
                setDelivery("");
              }}
            />
            <div className="feedback-row">
              <small role="status">
                {delivery === "invalid"
                  ? "Remove private details or links"
                  : delivery === "off"
                    ? "Analytics off · note not sent"
                    : delivery === "failed"
                      ? "Note not sent"
                      : "PostHog · No personal details"}
              </small>
              <Button
                type="submit"
                disabled={!note.trim() || delivery === "pending"}
              >
                {delivery === "failed" || delivery === "off"
                  ? "Retry note"
                  : "Send"}
              </Button>
            </div>
          </form>
        ))}
    </section>
  );
  return (
    <>
      <Button
        ref={trigger}
        type="button"
        variant="ghost"
        aria-label={title}
        title={title}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        className={
          (toolbar ? "" : "workspace-nav-item ") + "feedback-trigger " + quiet
        }
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => (open ? close() : toggle(true))}
        onKeyDown={(e) => {
          if (open && e.key === "Escape") close();
          if (open && e.key === "Tab" && !e.shiftKey) {
            e.preventDefault();
            panel.current
              ?.querySelector<HTMLElement>('[role=radio][tabindex="0"]')
              ?.focus();
          }
        }}
      >
        <MessageSquare size={16} aria-hidden />
        {!compact && !toolbar && (
          <span className="workspace-nav-label">{title}</span>
        )}
      </Button>
      {open && portal && createPortal(card, portal)}
    </>
  );
}
