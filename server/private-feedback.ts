import {
  productionAnalytics,
  type ServerAnalyticsContext,
} from "./analytics.ts";
import type { ResumeDatabase } from "./contracts.ts";
import { isRecord } from "./contracts.ts";

const MAX_BODY_BYTES = 8_192;
const MAX_MESSAGE_LENGTH = 1_500;
const RATE_WINDOW_MS = 60 * 60 * 1_000;
const RATE_LIMIT = 5;
const requestsByAddress = new Map<string, { count: number; resetAt: number }>();
const json = (body: unknown, status = 200) =>
  Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });

async function readBoundedJson(req: Request): Promise<unknown | Response> {
  if (
    !/^application\/json(?:\s*;\s*charset=utf-8)?$/iu.test(
      req.headers.get("content-type")?.trim() ?? "",
    )
  )
    return json({ error: "JSON_REQUIRED" }, 415);
  const reader = req.body?.getReader();
  if (!reader) return json({ error: "INVALID_INPUT" }, 400);
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY_BYTES) return json({ error: "INPUT_TOO_LARGE" }, 413);
      chunks.push(value);
    }
  } catch {
    return json({ error: "INVALID_INPUT" }, 400);
  } finally {
    await reader.cancel().catch(() => {});
  }
  try {
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return json({ error: "INVALID_INPUT" }, 400);
  }
}

function rateLimited(address: string | null, now: number): boolean {
  // Cloudflare supplies this value at the edge. It is used only in ephemeral
  // isolate memory and is never stored, logged, or forwarded.
  if (!address) return false;
  const current = requestsByAddress.get(address);
  if (!current || current.resetAt <= now) {
    // Entries are inserted in window-start order. Updating the counter does
    // not move an entry, so the oldest window is first without a full scan.
    requestsByAddress.delete(address);
    if (requestsByAddress.size >= 10_000) {
      const oldest = requestsByAddress.keys().next().value;
      if (oldest !== undefined) requestsByAddress.delete(oldest);
    }
    requestsByAddress.set(address, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return false;
  }
  current.count++;
  return current.count > RATE_LIMIT;
}

export async function privateFeedbackRoute(
  req: Request,
  db: ResumeDatabase,
): Promise<Response> {
  const url = new URL(req.url);
  if (req.method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" }, 405);
  if (req.headers.get("Origin") !== url.origin)
    return json({ error: "INVALID_ORIGIN" }, 403);
  if (Number(req.headers.get("Content-Length") ?? 0) > MAX_BODY_BYTES)
    return json({ error: "INPUT_TOO_LARGE" }, 413);
  const input = await readBoundedJson(req);
  if (input instanceof Response) return input;
  if (
    !isRecord(input) ||
    Object.keys(input).some(
      (key) => !["kind", "message", "email", "diagnostics"].includes(key),
    )
  )
    return json({ error: "INVALID_INPUT" }, 400);
  const { kind, message, email, diagnostics } = input;
  if (kind !== "feedback" && kind !== "bug" && kind !== "support")
    return json({ error: "INVALID_INPUT" }, 400);
  if (
    typeof message !== "string" ||
    message.trim().length < 1 ||
    message.length > MAX_MESSAGE_LENGTH
  )
    return json({ error: "INVALID_INPUT" }, 400);
  if (
    email !== undefined &&
    (typeof email !== "string" ||
      email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(email))
  )
    return json({ error: "INVALID_INPUT" }, 400);
  let screen: string | null = null;
  let build: string | null = null;
  if (diagnostics !== undefined) {
    if (
      !isRecord(diagnostics) ||
      Object.keys(diagnostics).some(
        (key) => key !== "screen" && key !== "build",
      ) ||
      (diagnostics.screen !== "resumes" &&
        diagnostics.screen !== "editor" &&
        diagnostics.screen !== "other") ||
      diagnostics.build !== "workspace-v1"
    )
      return json({ error: "INVALID_INPUT" }, 400);
    screen = diagnostics.screen;
    build = diagnostics.build;
  }
  if (rateLimited(req.headers.get("CF-Connecting-IP"), Date.now()))
    return json({ error: "RATE_LIMITED" }, 429);
  try {
    await db
      .prepare(
        "INSERT INTO private_feedback (id,kind,message,email,screen,build,created_at) VALUES (?,?,?,?,?,?,?)",
      )
      .bind(
        crypto.randomUUID(),
        kind,
        message.trim(),
        email ?? null,
        screen,
        build,
        Date.now(),
      )
      .run();
  } catch {
    // Do not send storage errors or submitted content to logs or callers.
    return json({ error: "SUBMISSION_UNAVAILABLE" }, 503);
  }
  return json({ ok: true }, 201);
}

// Coalesce simultaneous requests and recent retries in this isolate. The same
// event UUID also travels to PostHog on retries across isolates.
const ratings = new Map<
  string,
  { value: string; expires: number; result: Promise<boolean> }
>();
const ingestion = "https://eu.i.posthog.com";

export async function ratingRoute(
  req: Request,
  context: ServerAnalyticsContext,
): Promise<Response> {
  if (req.method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" }, 405);
  if (req.headers.get("Origin") !== new URL(req.url).origin)
    return json({ error: "INVALID_ORIGIN" }, 403);
  if (
    !productionAnalytics(context) ||
    (context.host && context.host.replace(/\/$/u, "") !== ingestion) ||
    req.headers.get("Sec-GPC") === "1" ||
    req.headers.get("DNT") === "1"
  ) {
    return json({ error: "ANALYTICS_DISABLED" }, 503);
  }
  const input = await readBoundedJson(req);
  if (input instanceof Response) return input;
  if (!isRecord(input) || Object.keys(input).length !== 3)
    return json({ error: "INVALID_INPUT" }, 400);
  const { rating, screen, id } = input;
  if (
    typeof rating !== "number" ||
    !Number.isInteger(rating) ||
    rating < 1 ||
    rating > 5 ||
    typeof screen !== "string" ||
    !["resumes", "editor", "other"].includes(screen) ||
    typeof id !== "string" ||
    !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(
      id,
    )
  )
    return json({ error: "INVALID_INPUT" }, 400);
  const value = screen + rating;
  const now = Date.now();
  let entry = ratings.get(id);
  if (!entry || entry.expires <= now) {
    if (rateLimited(req.headers.get("CF-Connecting-IP"), now))
      return json({ error: "RATE_LIMITED" }, 429);
    if (ratings.size >= 10000) {
      const oldest = ratings.keys().next().value;
      if (oldest) ratings.delete(oldest);
    }
    // Do not inherit request headers, browser identity or arbitrary properties.
    const result = fetch(ingestion + "/capture/", {
      method: "POST",
      redirect: "error",
      credentials: "omit",
      signal: AbortSignal.timeout(6000),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        api_key: context.key,
        event: "resume_feedback_rating",
        uuid: id,
        distinct_id: id,
        properties: {
          rating,
          screen,
          $process_person_profile: false,
          $geoip_disable: true,
          $ip: null,
        },
      }),
    }).then(
      (response) => response.ok,
      () => false,
    );
    entry = { value, result, expires: now + RATE_WINDOW_MS };
    ratings.set(id, entry);
  }
  if (value !== entry.value) return json({ error: "RATING_CONFLICT" }, 409);
  if (await entry.result) return json({ ok: true }, 201);
  if (ratings.get(id) === entry) ratings.delete(id);
  return json({ error: "DELIVERY_FAILED" }, 502);
}
