import {
  Button,
  Checkbox,
  DestinyPortalProvider,
  Dialog,
  DialogContent,
  DialogTitle,
  DialogTrigger,
  Input,
  Label,
  Sheet,
  SheetContent,
  SheetTitle,
  SheetTrigger,
  Textarea,
  ToggleGroup,
  ToggleGroupItem,
} from "@unownone/destiny";
import { ArrowRight, MessageSquare, SlidersHorizontal, X } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import type { WorkspacePage } from "./workspace-state.ts";
import "./workspace-feedback.css";

const prompts = {
  feedback: "What could we improve?",
  bug: "What went wrong?",
  support: "What can we help with?",
};
type Kind = keyof typeof prompts;

export function WorkspaceFeedback({
  page,
  portal,
  compact,
  phone = false,
  toolbar = false,
}: {
  page: WorkspacePage;
  portal?: HTMLElement | null;
  compact?: boolean;
  phone?: boolean;
  toolbar?: boolean;
}) {
  const input = useRef<HTMLTextAreaElement>(null);
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<Kind>("feedback");
  const [message, setMessage] = useState("");
  const [email, setEmail] = useState("");
  const [options, setOptions] = useState(false);
  const [diagnostics, setDiagnostics] = useState(false);
  const [status, setStatus] = useState<"idle" | "sending" | "sent" | "failed">(
    "idle",
  );
  const screen =
    page === "Editor" ? "editor" : page === "Resumes" ? "resumes" : "other";
  const sending = status === "sending";
  function changeOpen(next: boolean) {
    setOpen(next);
    if (!next) {
      setDiagnostics(false);
      if (status === "sent") setStatus("idle");
    }
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (sending || !message.trim()) return;
    setStatus("sending");
    try {
      const response = await fetch("/api/feedback", {
        method: "POST",
        mode: "same-origin",
        credentials: "omit",
        redirect: "error",
        referrerPolicy: "origin",
        cache: "no-store",
        signal: AbortSignal.timeout(15000),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind,
          message: message.trim(),
          ...(email.trim() ? { email: email.trim() } : {}),
          ...(diagnostics
            ? { diagnostics: { screen, build: "workspace-v1" } }
            : {}),
        }),
      });
      if (!response.ok || (await response.json()).ok !== true)
        throw new Error();
      setMessage("");
      setEmail("");
      setDiagnostics(false);
      setOptions(false);
      setStatus("sent");
    } catch {
      setStatus("failed");
    }
  }
  const title = "Help & feedback";
  const trigger = (
    <Button
      type="button"
      variant="ghost"
      aria-label={title}
      title={title}
      className={
        toolbar ? "feedback-trigger" : "workspace-nav-item feedback-trigger"
      }
    >
      <MessageSquare size={16} aria-hidden="true" />
      {!compact && !toolbar && (
        <span className="workspace-nav-label">{title}</span>
      )}
    </Button>
  );
  const Title = phone ? SheetTitle : DialogTitle;
  const body = (
    <div className="feedback-body ph-no-capture ph-no-autocapture">
      <div className="feedback-row">
        <Title>{title}</Title>
        <Button
          variant="ghost"
          type="button"
          aria-label="Close feedback"
          onClick={() => changeOpen(false)}
        >
          <X />
        </Button>
      </div>
      {status === "sent" ? (
        <p role="status">Message received. Thank you!</p>
      ) : (
        <form className="feedback-form" onSubmit={submit}>
          <ToggleGroup
            type="single"
            aria-label="Message type"
            value={kind}
            disabled={sending}
            onValueChange={(value) => {
              if (value) setKind(value as Kind);
            }}
          >
            <ToggleGroupItem value="feedback">Feedback</ToggleGroupItem>
            <ToggleGroupItem value="bug">Bug</ToggleGroupItem>
            <ToggleGroupItem value="support">Support</ToggleGroupItem>
          </ToggleGroup>
          <Textarea
            ref={input}
            aria-label="Message"
            rows={phone ? 3 : 5}
            maxLength={1500}
            required
            disabled={sending}
            value={message}
            onChange={(event) => setMessage(event.target.value)}
            placeholder={
              kind === "feedback" && screen !== "other"
                ? screen === "resumes"
                  ? "How could we improve Resumes?"
                  : "How could we improve the editor?"
                : prompts[kind]
            }
          />
          {(options || kind === "support" || email) && (
            <Input
              type="email"
              aria-label="Reply email"
              value={email}
              maxLength={254}
              disabled={sending}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="Reply email (optional)"
            />
          )}
          {options && (
            <div className="feedback-details">
              <Label>
                <Checkbox
                  checked={diagnostics}
                  disabled={sending}
                  onCheckedChange={(value) => setDiagnostics(value === true)}
                />
                Include diagnostics
              </Label>
              <small>Screen ({screen}) and build (workspace-v1) only.</small>
            </div>
          )}
          {status === "failed" && (
            <p role="alert">Couldn’t send. Your message is still here.</p>
          )}
          <div className="feedback-row">
            <Button
              type="button"
              variant="ghost"
              aria-expanded={options}
              disabled={sending}
              onClick={() => setOptions(!options)}
            >
              <SlidersHorizontal />
              {options ? "Less" : diagnostics ? "Options (1)" : "Options"}
            </Button>
            <Button type="submit" disabled={sending || !message.trim()}>
              {sending ? "Sending…" : status === "failed" ? "Retry" : "Send"}
              <ArrowRight />
            </Button>
          </div>
        </form>
      )}
    </div>
  );
  return (
    <DestinyPortalProvider value={portal ?? undefined}>
      {phone ? (
        <Sheet open={open} onOpenChange={changeOpen}>
          <SheetTrigger asChild>{trigger}</SheetTrigger>
          <SheetContent
            className="feedback-panel"
            side="bottom"
            overlayClassName="feedback-backdrop"
            showCloseButton={false}
            aria-describedby={undefined}
          >
            {body}
          </SheetContent>
        </Sheet>
      ) : (
        <Dialog open={open} onOpenChange={changeOpen}>
          <DialogTrigger asChild>{trigger}</DialogTrigger>
          <DialogContent
            className="feedback-panel feedback-desktop"
            showCloseButton={false}
            aria-describedby={undefined}
            onOpenAutoFocus={(event) => {
              if (input.current) {
                event.preventDefault();
                input.current.focus();
              }
            }}
          >
            {body}
          </DialogContent>
        </Dialog>
      )}
    </DestinyPortalProvider>
  );
}
