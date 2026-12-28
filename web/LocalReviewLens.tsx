import {
  Badge,
  Button,
  Checkbox,
  Label,
  NativeSelect,
  NativeSelectOption,
  Textarea,
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@unownone/destiny";
import { Check, FileText, Link2, Link2Off, LockKeyhole } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import type { ReviewResult } from "../server/review-engine.ts";
import {
  proposeReviewCriteria,
  type ReviewCriterion,
  type ReviewLens,
} from "./hosted-review-api.ts";
import { validateLocalLens } from "./local-review-lens.ts";

type Row = ReviewCriterion & { selected: boolean };
const categories = {
  mandatory_requirements: "Required",
  core_responsibilities: "Core duty",
  level_and_scope_alignment: "Level & scope",
  preferred_differentiators: "Preferred",
};
export function LocalReviewLens({
  result,
  fileName,
  revision,
  bundled,
  lens,
  onChange,
  saving,
  saved,
  current,
}: {
  result: ReviewResult;
  fileName: string;
  revision: number;
  bundled: boolean;
  lens?: ReviewLens;
  onChange: (value?: ReviewLens) => void;
  saving: boolean;
  saved: boolean;
  current: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const generation = useRef(0);
  const field = useRef<HTMLTextAreaElement>(null);
  const selected = rows.filter((row) => row.selected);
  const Icon = saved ? Check : lens ? Link2 : Link2Off;
  useLayoutEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  useLayoutEffect(() => {
    if (editing) field.current?.focus();
  }, [editing]);
  function reset() {
    generation.current++;
    setConfirmed(false);
    setBusy(false);
    setError("");
    onChange(undefined);
  }
  function change(id: string, patch: Partial<Row>) {
    reset();
    setRows((old) =>
      old.map((row) => (row.id === id ? { ...row, ...patch } : row)),
    );
  }
  async function match() {
    if (
      !current ||
      !confirmed ||
      busy ||
      !selected.length ||
      selected.length > 100
    )
      return;
    const token = ++generation.current;
    setBusy(true);
    setError("");
    const candidate: ReviewLens = {
      confirmed: true,
      text,
      criteria: selected.map(({ selected: _, ...criterion }) => criterion),
    };
    try {
      await validateLocalLens(result, candidate);
      if (token === generation.current) {
        onChange(candidate);
        setEditing(false);
      }
    } catch {
      if (token === generation.current)
        setError("Job description or criteria do not match this review.");
    } finally {
      if (token === generation.current) setBusy(false);
    }
  }
  return (
    <section className="local-lens" aria-label="Job description confirmation">
      <div className="job-review-section-heading">
        <strong>Local BYOK</strong>
        <Badge variant={lens ? "secondary" : "outline"}>
          <Icon size={13} />
          {saved ? "Saved privately" : lens ? "Matched" : "Unbound"}
        </Badge>
      </div>
      <div className="lens-file">
        <FileText size={19} />
        <div>
          <strong>{fileName}</strong>
          <div className="job-review-note">
            Revision {revision} · Self-reported · Free
          </div>
        </div>
      </div>
      <div className="lens-step">
        {lens ? (
          <>
            <h3>Job description matched</h3>
            <p role="status">
              {lens.criteria.length}{" "}
              {lens.criteria.length === 1
                ? "criterion matches"
                : "criteria match"}{" "}
              this review. Scores remain self-reported.
            </p>
            {!saved && (
              <div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={saving}
                  onClick={() => {
                    reset();
                    setEditing(true);
                  }}
                >
                  Change job description
                </Button>
              </div>
            )}
          </>
        ) : editing ? (
          <>
            <Label htmlFor="local-jd">Original job description</Label>
            <Textarea
              ref={field}
              id="local-jd"
              autoComplete="off"
              spellCheck={false}
              maxLength={50000}
              rows={4}
              placeholder="Paste the original text here"
              value={text}
              onChange={(e) => {
                reset();
                const next = e.target.value;
                setText(next);
                setRows(
                  proposeReviewCriteria(next).map((c) => ({
                    ...c,
                    selected: true,
                  })),
                );
              }}
            />
            <small className="job-review-note">Checked on this device.</small>
            {rows.length > 0 ? (
              <>
                <strong>Check the criteria</strong>
                <div className="lens-rows">
                  {rows.map((row) => {
                    const phrase = text.slice(row.start, row.end);
                    return (
                      <div key={row.id} className="lens-row">
                        <Label className="lens-choice">
                          <Checkbox
                            checked={row.selected}
                            onCheckedChange={(v) =>
                              change(row.id, { selected: v === true })
                            }
                          />
                          <span>{phrase}</span>
                        </Label>
                        <NativeSelect
                          aria-label={"Category for " + phrase}
                          disabled={!row.selected}
                          value={row.dimension}
                          onChange={(e) =>
                            change(row.id, {
                              dimension: e.currentTarget
                                .value as Row["dimension"],
                              categoricalCredential: false,
                            })
                          }
                        >
                          {Object.entries(categories).map(([value, name]) => (
                            <NativeSelectOption value={value} key={value}>
                              {name}
                            </NativeSelectOption>
                          ))}
                        </NativeSelect>
                      </div>
                    );
                  })}
                </div>
                <Accordion type="single" collapsible>
                  <AccordionItem value="credentials">
                    <AccordionTrigger>Credential requirements</AccordionTrigger>
                    <AccordionContent>
                      {selected.map((row) => (
                        <Label key={row.id} className="lens-choice">
                          <Checkbox
                            checked={!!row.categoricalCredential}
                            onCheckedChange={(v) =>
                              change(row.id, {
                                categoricalCredential: v === true,
                              })
                            }
                          />
                          <span>{text.slice(row.start, row.end)}</span>
                        </Label>
                      ))}
                    </AccordionContent>
                  </AccordionItem>
                </Accordion>
                {selected.length > 100 && (
                  <small role="alert">Select up to 100 criteria.</small>
                )}
                <Label className="lens-choice">
                  <Checkbox
                    checked={confirmed}
                    disabled={!selected.length || selected.length > 100}
                    onCheckedChange={(v) => setConfirmed(v === true)}
                  />
                  These are the criteria I reviewed.
                </Label>
              </>
            ) : (
              text.trim() && (
                <small role="status">
                  No criteria found. Check the original text.
                </small>
              )
            )}
            {error && <p role="alert">{error}</p>}
            <div className="lens-buttons">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  reset();
                  setRows([]);
                  setText("");
                  setEditing(false);
                }}
              >
                Back
              </Button>
              <Button
                type="button"
                disabled={!confirmed || busy || !current}
                onClick={() => void match()}
              >
                Match to review
              </Button>
            </div>
          </>
        ) : (
          <>
            <h3>Which job was this for?</h3>
            <p>
              Paste the original job description separately to unlock evidence
              and private saving.
            </p>
            {bundled && (
              <p className="job-review-note">
                Job text inside the file can’t confirm a match.
              </p>
            )}
            <div className="lens-file job-review-note">
              <LockKeyhole size={14} />
              Preview stays on this device.
            </div>
            <Button
              type="button"
              disabled={!current}
              onClick={() => setEditing(true)}
            >
              Confirm job description
            </Button>
          </>
        )}
      </div>
    </section>
  );
}
