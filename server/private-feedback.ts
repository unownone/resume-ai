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
