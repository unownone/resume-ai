import { Button, Checkbox, Label } from "@unownone/destiny";
import { useState, useRef, useEffect } from "react";
import { z } from "zod";

const runId = "resume-ai-jev-calibration-2026-12-29-v7";
const priorRun6="resume-ai-jev-calibration-2026-12-29-v6";
const priorRun5="resume-ai-jev-calibration-2026-12-29-v5";
const priorRun4="resume-ai-jev-calibration-2026-12-29-v4";
const priorRun3 = "resume-ai-jev-calibration-2026-12-29-v3";
const priorRun = "resume-ai-jev-calibration-2026-12-28-v1";
const priorRun2 = "resume-ai-jev-calibration-2026-12-29-v2";
const proofKey = "resume-ai:calibration-proof:v7";
const buildId = import.meta.url; // hashed production module URL; changes with build
const limits = z.object({
  runId: z.enum([priorRun,priorRun2,priorRun3,priorRun4,priorRun5,priorRun6,runId]),
  model: z.literal("jev-1.16.0"),
  maxCalls: z.union([z.literal(8),z.literal(9),z.literal(13),z.literal(16)]),
  standardMaxUsdMicros: z.union([z.literal(21504),z.literal(24192),z.literal(34944),z.literal(43008)]),
});
const ready = limits
  .extend({
    runId: z.literal(runId),
    maxCalls:z.literal(16),standardMaxUsdMicros:z.literal(43008),
    state: z.literal("ready"),
    keyPresent: z.literal(true),
    appAllowanceReady: z.literal(true),
    maxReservedInputTokens: z.literal(1024000),
    expiresAt: z.number().int(),
  })
  .strict();
const report = limits.extend({
  runId:z.literal(runId),maxCalls:z.literal(16),standardMaxUsdMicros:z.literal(43008),
  status: z.enum(["completed", "failed"]),
  reservedCalls: z.number().int().min(0).max(16),
  meteredInputTokens: z.number().int().nonnegative(),
  unmeteredCalls: z.number().int().nonnegative(),
  observedListRateEstimateUsdMicros: z.number().int().nonnegative(),
  billedUsdMicros: z.null(),
});
function valid(deadline: number) {
  const remaining = deadline - Date.now();
  return remaining > 0 && remaining <= 900000;
}

const cachedProof=z.strictObject({
  uid:z.string().min(1), build:z.literal(buildId), checkedAt:z.number().int(),
  approval:ready,
});
function clearProof() { try { sessionStorage.removeItem(proofKey); } catch {} }
function loadProof(uid:string) {
  try {
    const value=cachedProof.safeParse(JSON.parse(sessionStorage.getItem(proofKey)??"null"));
    const now=Date.now();
    if(value.success && value.data.uid===uid && value.data.checkedAt<=now &&
       now-value.data.checkedAt<=900000 && valid(value.data.approval.expiresAt))
      return value.data.approval;
  } catch {}
  clearProof(); return null;
}
function saveProof(uid:string,approval:z.infer<typeof ready>) {
  try { sessionStorage.setItem(proofKey,JSON.stringify({uid,build:buildId,checkedAt:Date.now(),approval})); } catch {}
}
function inspectApproval(approval:unknown) {
  const expiry=limits.extend({expiresAt:z.number().int()}).safeParse(approval);
  if(expiry.success && expiry.data.expiresAt<=Date.now())return {message:"Approval unavailable (200 EXPIRED)."};
  const check=ready.safeParse(approval);
  if(!check.success)return {message:"Approval unavailable (200 NOT_READY)."};
  if(!valid(check.data.expiresAt))return {message:"Approval unavailable (200 INVALID_WINDOW)."};
  return {approval:check.data,message:"200 READY · Key present · allowance ready"};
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
function failureNotice(error: unknown, run: boolean, diagnostic = false) {
  const status =
    error instanceof Error &&
    "status" in error &&
    typeof error.status === "number" &&
    Number.isInteger(error.status) &&
    error.status >= 200 &&
    error.status <= 599
      ? error.status
      : undefined;
  const code =
    status && error instanceof Error ? status + " " + error.message : "";
  if (!run) {
    const label = diagnostic ? "Diagnostic failed" : "Approval unavailable";
    if (
      error instanceof Error &&
      "operatorReadFailed" in error &&
      error.operatorReadFailed === true
    )
      return label + " (NO_HTTP_RESPONSE).";
    const known =
      refusalCodes.has(code) ||
      code === "404 OPERATOR_UNAVAILABLE" ||
      code === "503 DIAGNOSTIC_READ_FAILED" ||
      code === "503 DIAGNOSTIC_REQUEST_FAILED";
    return (
      label +
      " (" +
      (known ? code : status ? "HTTP " + status : "unconfirmed") +
      ")."
    );
  }
  if (refusalCodes.has(code))
    return (
      "No dispatch by this request (" +
      code +
      "). Check staging records. Do not retry."
    );
  return (
    "Run unconfirmed" +
    (status ? " (HTTP " + status + ")" : "") +
    ". Check staging records. Do not retry."
  );
}

export default function Calibration({
  runOnce,
  diagnose,
  checkRunTransport,
  uid,
}: {
  uid:string;
  diagnose: () => Promise<unknown>;
  checkRunTransport: () => Promise<unknown>;
  runOnce: (expiresAt:number) => Promise<unknown>;
}) {
  const [initial] = useState(()=>loadProof(uid));
  const [deadline, setDeadline] = useState(initial?.expiresAt??0);
  const [routeNotice, setRouteNotice] = useState("");
  const [notice, setNotice] = useState(initial?"Ready proof restored. Confirm again before running.":"");
  const [transportNotice, setTransportNotice] = useState(initial?"200 TRANSPORT_OK · Previously checked; no provider call.":"");
  const [transportReady, setTransportReady] = useState(Boolean(initial));
  const [busy, setBusy] = useState(false);
  const [confirmed, confirm] = useState(false);
  const locked = useRef(false);
  useEffect(() => {
    if (!deadline) return;
    const timer = setTimeout(
      () => {
        setDeadline(0);
        clearProof();
        setTransportReady(false);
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
    setRouteNotice("Checking preview…");
    try {
      const result = z
        .object({ code: z.literal("DIAGNOSTIC_OK"), approval: z.unknown() })
        .safeParse(await diagnose());
      setRouteNotice(
        result.success
          ? "200 DIAGNOSTIC_OK · No provider call."
          : "Diagnostic failed (200 INVALID_RESPONSE).",
      );
    } catch (error) {
      setRouteNotice(failureNotice(error, false, true));
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  async function probeRunTransport() {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setTransportReady(false);
    setDeadline(0);
    confirm(false);
    clearProof();
    setTransportNotice("Checking run transport…");
    try {
      const checked = z.strictObject({ code: z.literal("TRANSPORT_OK"),approval:z.unknown() })
        .safeParse(await checkRunTransport());
      setTransportNotice(checked.success
        ? "200 TRANSPORT_OK · No provider call."
        : "Transport check failed (200 INVALID_RESPONSE).");
      if(checked.success) {
        const result=inspectApproval(checked.data.approval);
        setNotice(result.message);
        if(result.approval) {
          setDeadline(result.approval.expiresAt);
          setTransportReady(true);
          saveProof(uid,result.approval);
        }
      }
    } catch (error) {
      setTransportNotice(failureNotice(error, false, true).replace("Diagnostic failed", "Transport check failed"));
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  async function submit(run: boolean) {
    if (locked.current || (run && (!transportReady || !confirmed || !valid(deadline)))) return;
    locked.current = true;
    setBusy(true);
    setDeadline(0);
    confirm(false);
    setNotice(run ? "Running synthetic cases…" : "Checking approval…");
    clearProof(); // Consume before any request. Unknown outcome can never replay after reload.
    setTransportReady(false);
    try {
      if (!run) {
        const response = z.object({ code: z.literal("DIAGNOSTIC_OK"), approval: z.unknown() })
          .safeParse(await diagnose());
        const approval = response.success ? response.data.approval : null;
        const result=inspectApproval(approval);
        setNotice(result.message);
        if(result.approval)setDeadline(result.approval.expiresAt);
      } else {
        const result = report.parse(
          await runOnce(deadline),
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
      {routeNotice && <p role="status">Route · {routeNotice}</p>}
      {notice && <p role="status">Approval · {notice}</p>}
      {transportNotice && <p role="status">Transport · {transportNotice}</p>}
      <p><Button variant="outline" disabled={busy || locked.current}
        onClick={() => void probeRunTransport()}>Check run transport (no dispatch)</Button></p>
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
            jev-1.16.0 · 6 fictional reviews (one without a job description) · up to 16 calls and 1,024,000 input
            tokens. List ceiling $0.043008.
          </p>
          <p>Expires {new Date(deadline).toISOString()}</p>
          {transportReady && <p>Refresh normally if Access interrupts. Confirm again before running.</p>}
          <Label className="job-review-criterion">
            <Checkbox
              checked={confirmed}
              onCheckedChange={(v) => confirm(v === true)}
            />{" "}
            I verified promo credit, no payment method and auto-recharge off.
          </Label>
          <p>
            <Button
              disabled={!transportReady || !confirmed || busy}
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
