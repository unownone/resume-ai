import { Button } from "@unownone/destiny";
import { useState } from "react";
import { z } from "zod";
const history=z.object({runId:z.enum(["resume-ai-jev-calibration-2026-12-28-v1","resume-ai-jev-calibration-2026-12-29-v2","resume-ai-jev-calibration-2026-12-29-v3","resume-ai-jev-calibration-2026-12-29-v4","resume-ai-jev-calibration-2026-12-29-v5","resume-ai-jev-calibration-2026-12-29-v6"]),appAllowanceReady:z.literal(false),state:z.enum(["ready","running","completed","failed"]),expiresAt:z.number().int(),report:z.object({status:z.enum(["completed","failed"]),reservedCalls:z.number().int().min(0).max(13),meteredInputTokens:z.number().int().nonnegative(),unmeteredCalls:z.number().int().nonnegative(),observedListRateEstimateUsdMicros:z.number().int().nonnegative(),billedUsdMicros:z.null()}).optional()});
export default function Calibration({diagnose,checkRunTransport}:{diagnose:()=>Promise<unknown>;checkRunTransport:()=>Promise<unknown>}) {
 const [busy,setBusy]=useState(false),[notice,setNotice]=useState("");
 async function read(transport:boolean) {
  setBusy(true);setNotice("Checking historical record…");
  try {const result=z.object({code:z.literal(transport?"TRANSPORT_OK":"DIAGNOSTIC_OK"),approval:history}).parse(await (transport?checkRunTransport():diagnose()));
   const a=result.approval,r=a.report;
   setNotice(`${result.code} · ${a.runId} · ${a.state} · Retired; no dispatch. ${r?`${r.reservedCalls} calls reserved, ${r.meteredInputTokens} metered input tokens, ${r.unmeteredCalls} unmetered. List estimate ${r.observedListRateEstimateUsdMicros} µUSD; billing unknown.`:""}`);
  } catch {setNotice("Historical record unavailable. No dispatch.");} finally {setBusy(false);}
 }
 return <section className="ph-no-autocapture"><h1>Preview calibration history</h1><p>Historical runs are permanently read-only.</p>{notice&&<p role="status">{notice}</p>}<Button variant="outline" disabled={busy} onClick={()=>void read(false)}>Check historical record</Button> <Button variant="outline" disabled={busy} onClick={()=>void read(true)}>Check run transport (no dispatch)</Button></section>;
}
