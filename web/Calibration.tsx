import { Button, Checkbox, Label } from "@unownone/destiny";
import { useState, useRef, useEffect } from "react";
import { z } from "zod";

const runId = "resume-ai-jev-calibration-2026-12-28-v1";
const limits = z.object({
  runId: z.literal(runId),
  model: z.literal("jev-1.16.0"),
  maxCalls: z.literal(8),
  standardMaxUsdMicros: z.literal(21504),
});
const ready = limits
  .extend({
    state: z.literal("ready"),
    keyPresent: z.literal(true),
    appAllowanceReady: z.literal(true),
    maxReservedInputTokens: z.literal(512000),
    expiresAt: z.number().int(),
  })
  .strict();
const report = limits.extend({
  status: z.enum(["completed", "failed"]),
  reservedCalls: z.number().int().min(0).max(8),
  meteredInputTokens: z.number().int().nonnegative(),
  unmeteredCalls: z.number().int().nonnegative(),
  observedListRateEstimateUsdMicros: z.number().int().nonnegative(),
  billedUsdMicros: z.null(),
});
function valid(deadline: number) {
  const remaining = deadline - Date.now();
  return remaining > 0 && remaining <= 900000;
}

// Never render arbitrary Worker, Access, or SDK error text.
const refusalCodes = new Set([
  "400 INVALID_INPUT",
  "401 AUTH_REQUIRED",
  "403 INVALID_ORIGIN",
  "403 CALIBRATION_NOT_AUTHORIZED",
  "404 NOT_FOUND",
  "405 METHOD_NOT_ALLOWED",
  "409 CALIBRATION_ALREADY_CLAIMED_OR_BUDGET_UNAVAILABLE",
  "503 CALIBRATION_CHECK_UNAVAILABLE",
  "503 CALIBRATION_CLAIM_UNCONFIRMED",
]);
function failureNotice(error: unknown, run: boolean) {
  const status =
    error instanceof Error &&
    "status" in error &&
    typeof error.status === "number" &&
    Number.isInteger(error.status) &&
    error.status >= 400 &&
    error.status <= 599
      ? error.status
      : undefined;
  const code =
    status && error instanceof Error ? status + " " + error.message : "";
  if (refusalCodes.has(code))
    return run
      ? "No dispatch by this request (" +
          code +
          "). Check staging records. Do not retry."
      : "Approval unavailable (" + code + ").";
  const suffix = status ? " (HTTP " + status + ")" : "";
  return run
    ? "Run unconfirmed" + suffix + ". Check staging records. Do not retry."
    : "Approval unavailable" +
        suffix +
        ". Check staging configuration and expiry.";
}

export default function Calibration({
  post,
  diagnose,
}: {
  diagnose: () => Promise<unknown>;
  post: (body: Record<string, unknown>) => Promise<unknown>;
}) {
  const [deadline, setDeadline] = useState(0);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmed, confirm] = useState(false);
  const locked = useRef(false);
  useEffect(() => {
    if (!deadline) return;
    const timer = setTimeout(
      () => {
        setDeadline(0);
        confirm(false);
        setNotice("Approval expired.");
      },
      Math.max(0, deadline - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [deadline]);

  async function probe() {
    if (locked.current || deadline) return;
    locked.current = true;
    setBusy(true);
    setNotice("Checking preview…");
    try {
      z.strictObject({ code: z.literal("DIAGNOSTIC_OK") }).parse(
        await diagnose(),
      );
      setNotice(
        "DIAGNOSTIC_OK · Identity, D1 read and request construction passed. No provider call.",
      );
    } catch (error) {
      const code =
        error instanceof Error &&
        "status" in error &&
        typeof error.status === "number"
          ? error.status + " " + error.message
          : "";
      setNotice(
        refusalCodes.has(code) ||
          code === "503 DIAGNOSTIC_READ_FAILED" ||
          code === "503 DIAGNOSTIC_REQUEST_FAILED"
          ? "Diagnostic failed (" + code + ")."
          : "Diagnostic unconfirmed.",
      );
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  async function submit(run: boolean) {
    if (locked.current || (run && (!confirmed || !valid(deadline)))) return;
    locked.current = true;
    setBusy(true);
    setDeadline(0);
    confirm(false);
    setNotice(run ? "Running synthetic cases…" : "Checking approval…");
    try {
      if (!run) {
        const result = ready.parse(await post({ action: "preflight", runId }));
        if (!valid(result.expiresAt)) throw Error();
        setDeadline(result.expiresAt);
        setNotice("Key present · allowance ready");
      } else {
        const result = report.parse(
          await post({
            action: "run",
            runId,
            confirm: "RUN_SYNTHETIC_PROMO_ONLY",
          }),
        );
        setNotice(
          `Run ${result.status}. ${result.reservedCalls} calls reserved, ${result.unmeteredCalls} unmetered. ${result.meteredInputTokens} metered input tokens. List estimate ${result.observedListRateEstimateUsdMicros} µUSD. Billing unknown.`,
        );
      }
    } catch (error) {
      setNotice(failureNotice(error, run));
    } finally {
      locked.current = run;
      setBusy(false);
    }
  }
  return (
    <section className="ph-no-autocapture">
      <h1>Preview calibration</h1>
      <p role="status">{notice}</p>
      {!deadline && (
        <p>
          <Button
            variant="outline"
            disabled={busy || locked.current}
            onClick={() => void probe()}
          >
            Check route only
          </Button>
        </p>
      )}
      {deadline ? (
        <>
          <p>
            jev-1.16.0 · 4 fictional reviews · up to 8 calls and 512,000 input
            tokens. List ceiling $0.021504.
          </p>
          <p>Expires {new Date(deadline).toISOString()}</p>
          <Label className="job-review-criterion">
            <Checkbox
              checked={confirmed}
              onCheckedChange={(v) => confirm(v === true)}
            />{" "}
            I verified promo credit, no payment method and auto-recharge off.
          </Label>
          <p>
            <Button
              disabled={!confirmed || busy}
              onClick={() => void submit(true)}
            >
              Run once
            </Button>
          </p>
        </>
      ) : (
        <Button
          disabled={busy || locked.current}
          onClick={() => void submit(false)}
        >
          Check approval
        </Button>
      )}
    </section>
  );
}
