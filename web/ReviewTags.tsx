import {
  Accordion,
  AccordionItem,
  AccordionTrigger,
  AccordionContent,
  Badge,
  Button,
  Input,
  Label,
} from "@unownone/destiny";
import { useLayoutEffect, useRef, useState, useId } from "react";
import { z } from "zod";
import {
  skillProposals,
  type SkillProposal,
} from "../packages/review/skill-proposals.ts";
import type { ReviewResult } from "../server/review-engine.ts";
import type { ReviewTarget, ReviewTransport } from "./hosted-review-api.ts";
import type { ReviewFeedbackRef } from "./review-feedback-api.ts";

export type TagAccount = {
  owner: string;
  transport: ReviewTransport;
  target: ReviewTarget;
  review?: ReviewFeedbackRef;
  writable: boolean;
};
const targets = z
  .array(
    z
      .string()
      .trim()
      .min(1)
      .max(40)
      .regex(/^[^,\p{Cc}]+$/u),
  )
  .max(6)
  .refine(
    (list) =>
      new Set(list.map((t) => t.normalize("NFKC").toLowerCase())).size ===
      list.length,
  );
const snapshot = z.strictObject({
  available: z.literal(true),
  replayed: z.boolean().optional(),
  targets,
  targetEventId: z.string().uuid().nullable(),
  decisions: z
    .array(
      z.strictObject({
        proposalId: z.string(),
        eventId: z.string().uuid(),
        state: z.enum(["approved", "dismissed", "proposed"]),
      }),
    )
    .max(3),
});
type Snapshot = z.infer<typeof snapshot>;
type Action = "approve" | "dismiss" | "reset" | "targets" | "list";

export function ReviewTags({
  result,
  account,
}: {
  result?: ReviewResult;
  account?: TagAccount;
}) {
  const proposals = result ? skillProposals(result) : [];
  if (!account && !proposals.length) return null;
  // A new scope must never inherit a prior owner's response or edit buffer.
  return (
    <TagPanel
      key={JSON.stringify([
        account?.owner,
        account?.target.id,
        account?.target.revision,
        account?.review?.source,
        account?.review?.id,
        account?.writable,
        result?.resumeRevisionHash,
      ])}
      account={account}
      proposals={proposals}
    />
  );
}
function TagPanel({
  account,
  proposals,
}: {
  account?: TagAccount;
  proposals: SkillProposal[];
}) {
  const [data, setData] = useState<Snapshot>();
  const [editing, setEditing] = useState(false),
    [text, setText] = useState("");
  const [busy, setBusy] = useState(false),
    [note, setNote] = useState("");
  const field = useId(),
    generation = useRef(0),
    pending = useRef(false);
  useLayoutEffect(
    () => () => {
      generation.current++;
    },
    [account?.transport],
  );
  async function send(action: Action, p?: SkillProposal) {
    if (
      !account ||
      pending.current ||
      (action !== "list" && (!data || !account.writable))
    )
      return;
    const { review, target, transport } = account;
    const body: Record<string, unknown> = {
      target,
      action,
      ...(review ? { review } : {}),
    };
    if (action !== "list") {
      body.requestId = crypto.randomUUID();
      if (action === "targets") {
        const parsed = targets.safeParse(text.trim() ? text.split(",") : []);
        if (!parsed.success) {
          setNote("Use up to six distinct targets, 40 characters each.");
          return;
        }
        body.targets = parsed.data;
        body.expectedEventId = data?.targetEventId;
      } else {
        if (!p || !review) return;
        const { blockId, start, end } = p.span;
        body.proposalId = p.id;
        body.span = { blockId, start, end };
        body.expectedEventId =
          data?.decisions.find((d) => d.proposalId === p.id)?.eventId ?? null;
      }
    }
    const token = ++generation.current;
    pending.current = true;
    setBusy(true);
    setNote("");
    try {
      const next = snapshot.parse(await transport("feedback/tags", body));
      if (token !== generation.current) return;
      if (
        new Set(next.decisions.map((d) => d.proposalId)).size !==
          next.decisions.length ||
        next.decisions.some(
          (d) => !proposals.some((p) => p.id === d.proposalId),
        )
      )
        throw Error("INVALID_TAG_STATE");
      setData(next);
      setEditing(false);
      setText("");
    } catch {
      if (token !== generation.current) return;
      setData(undefined);
      setEditing(false);
      setText("");
      setNote(
        action === "list"
          ? "Private tags unavailable."
          : "Could not confirm changes. Reopen to refresh.",
      );
    } finally {
      if (token === generation.current) {
        pending.current = false;
        setBusy(false);
      }
    }
  }
  const writable = account?.writable && !!data;
  return (
    <Accordion
      type="single"
      collapsible
      onValueChange={(value) => {
        if (value) {
          setData(undefined);
          void send("list");
        } else {
          generation.current++;
          pending.current = false;
          setBusy(false);
          setEditing(false);
          setText("");
          setData(undefined);
          setNote("");
        }
      }}
    >
      <AccordionItem value="tags">
        <AccordionTrigger>
          {account && !account.review ? "My targets" : "Skills and targets"}
        </AccordionTrigger>
        <AccordionContent>
          <div className="review-tags ph-no-autocapture" aria-busy={busy}>
            {(!account || data) &&
              proposals.map((p) => {
                const state =
                  data?.decisions.find((d) => d.proposalId === p.id)?.state ??
                  "proposed";
                return (
                  <section key={p.id}>
                    <strong>
                      {state === "approved"
                        ? "Approved skill"
                        : state === "dismissed"
                          ? "Dismissed skill"
                          : "Suggested skill"}
                    </strong>
                    <div className="row wrap">
                      <Badge variant="outline">{p.label}</Badge>
                      {writable &&
                        !editing &&
                        (state === "proposed" ? (
                          <>
                            <Button
                              size="sm"
                              type="button"
                              variant="ghost"
                              disabled={busy}
                              onClick={() => void send("dismiss", p)}
                            >
                              Dismiss
                            </Button>
                            <Button
                              size="sm"
                              type="button"
                              variant="outline"
                              disabled={busy}
                              onClick={() => void send("approve", p)}
                            >
                              Approve
                            </Button>
                          </>
                        ) : (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={busy}
                            onClick={() => void send("reset", p)}
                          >
                            {state === "approved"
                              ? "Undo approval"
                              : "Restore skill"}
                          </Button>
                        ))}
                    </div>
                    {state !== "dismissed" && (
                      <blockquote>{p.span.quote}</blockquote>
                    )}
                  </section>
                );
              })}
            {data && (
              <section>
                <div className="row wrap">
                  <strong>My targets</strong>
                  {writable && !editing && (
                    <Button
                      size="sm"
                      type="button"
                      variant="ghost"
                      disabled={busy}
                      onClick={() => {
                        setText(data.targets.join(", "));
                        setEditing(true);
                        setNote("");
                      }}
                    >
                      Edit targets
                    </Button>
                  )}
                </div>
                {editing ? (
                  <>
                    <Label htmlFor={field}>My targets</Label>
                    <Input
                      autoComplete="off"
                      spellCheck={false}
                      id={field}
                      value={text}
                      disabled={busy}
                      placeholder="Product design, Senior"
                      maxLength={256}
                      onChange={(e) => setText(e.target.value)}
                    />
                    <small>Separate with commas. Clear to remove all.</small>
                    <div className="row wrap">
                      <Button
                        size="sm"
                        type="button"
                        disabled={busy}
                        onClick={() => void send("targets")}
                      >
                        Save targets
                      </Button>
                      <Button
                        size="sm"
                        type="button"
                        variant="ghost"
                        disabled={busy}
                        onClick={() => {
                          setEditing(false);
                          setText("");
                          setNote("");
                        }}
                      >
                        Cancel
                      </Button>
                    </div>
                  </>
                ) : (
                  <div className="row wrap">
                    {data.targets.map((t) => (
                      <Badge key={t} variant="secondary">
                        {t}
                      </Badge>
                    ))}
                  </div>
                )}
              </section>
            )}
            {busy && !data && (
              <small role="status">Loading private tags…</small>
            )}
            {note && <small role="status">{note}</small>}
          </div>
        </AccordionContent>
      </AccordionItem>
    </Accordion>
  );
}
