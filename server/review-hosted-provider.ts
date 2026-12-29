// System One transport based on https://docs.typesafe.ai/api/system-one
// and the existing Jevsume packages/jev/http.ts. The worker gate, not this
// transport, owns permission to spend. Never pass URL, model or key from a client.
import { z } from "zod";
import type { SystemOneRequest } from "./review-system-one.ts";
export const HOSTED_REVIEW_MODEL = "jev-1.16.0";
export const HOSTED_REVIEW_ENDPOINT = "https://api.typesafe.ai/v1/systemone";
/** Deliberately sanitized: status only, no provider body, key or input. */
export class JevTransportUnavailable extends Error {
  readonly status: number | null;
  constructor(status: number | null = null) { super("PROVIDER_UNAVAILABLE"); this.status=status; }
}
const usage = z.object({
  input_tokens: z.number().int().nonnegative().max(64000),
  output_tokens: z.number().int().nonnegative().max(1000000000),
});
function requestOptions(key: string, body: string, signal: AbortSignal): RequestInit {
  // Never follow redirects with authorization. The transport rejects all 3xx.
  return { method: "POST", headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
    body, signal, redirect: "manual", cache: "no-store" };
}

// Constructor only. Never supply the runtime key or create a transport here.
export function checkJevRequestConstruction(): boolean {
  const options = requestOptions("synthetic-only", JSON.stringify({ model: HOSTED_REVIEW_MODEL, state: {}, questions: {} }), new AbortController().signal);
  const request = new Request(HOSTED_REVIEW_ENDPOINT, options);
  return request.method === "POST" && request.redirect === "manual";
}

export function createJevTransport(key: string, fetcher: typeof fetch = (...args) => globalThis.fetch(...args)) {
  if (!key.trim()) throw new Error("PROVIDER_UNAVAILABLE");
  return async (input: SystemOneRequest, signal: AbortSignal) => {
    if (input.model !== HOSTED_REVIEW_MODEL || signal.aborted) throw new Error("PROVIDER_UNAVAILABLE");
    const body = JSON.stringify(input);
    if (new TextEncoder().encode(body).length > 100_000) throw new Error("PROVIDER_UNAVAILABLE");
    try {
      const response = await fetcher(HOSTED_REVIEW_ENDPOINT, requestOptions(key, body, signal));
      if (!response.ok) throw new JevTransportUnavailable(response.status);
      // Bound untrusted response even when Content-Length is absent/false.
      const reader = response.body?.getReader();
      if (!reader) throw Error("PROVIDER_UNAVAILABLE");
      let bytes = 0;
      const decoder = new TextDecoder("utf-8", { fatal: true });
      let text = "";
      try {
        while (true) {
          const part = await reader.read();
          if (part.done) break;
          bytes += part.value.byteLength;
          if (bytes > 500_000) throw Error("PROVIDER_UNAVAILABLE");
          text += decoder.decode(part.value, { stream: true });
        }
        text += decoder.decode();
      } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
      const raw: unknown = JSON.parse(text);
      const meta = z.object({ model: z.literal(HOSTED_REVIEW_MODEL), usage, answers: z.record(z.string(), z.unknown()) }).parse(raw);
      return meta;
    } catch (error) {
      // Preserve only sanitized HTTP status for controlled calibration. No
      // provider body, input, secret or exception message reaches logs/UI.
      if (error instanceof JevTransportUnavailable) throw error;
      throw new JevTransportUnavailable();
    }
  };
}
