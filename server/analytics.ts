import { getAnalyticsEnvironment } from "../web/site-section.ts";

export type ServerAnalyticsEvent =
  | "mcp_oauth_connected"
  | "mcp_oauth_disconnected"
  | "mcp_tool_called"
  | "resume_created"
  | "resume_forked"
  | "resume_exported"
  | "resume_published"
  | "review_started";

export type ServerAnalyticsContext = {
  hostname: string;
  key?: string;
  host?: string;
  waitUntil?: (promise: Promise<unknown>) => void;
};

const BLOCKED_PROPERTY = /email|token|secret|authorization|cookie|name|content|argument|resume|pdf|children/iu;

function allowedProperties(properties: Record<string, unknown> | undefined): Record<string, string | number | boolean> {
  const next: Record<string, string | number | boolean> = {};
  if (!properties) return next;
  for (const [key, value] of Object.entries(properties)) {
    if (BLOCKED_PROPERTY.test(key)) continue;
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") next[key] = value;
  }
  return next;
}

export function productionAnalytics(context: ServerAnalyticsContext): boolean {
  return Boolean(context.key) && getAnalyticsEnvironment(context.hostname) === "production";
}

/** Send a backend event without blocking or failing the request. */
export function captureServerEvent(
  context: ServerAnalyticsContext,
  distinctId: string,
  event: ServerAnalyticsEvent,
  properties?: Record<string, unknown>,
): void {
  if (!productionAnalytics(context) || !distinctId || distinctId === "demo" || distinctId === "guest") return;
  const host = (context.host || "https://eu.i.posthog.com").replace(/\/$/u, "");
  const body = JSON.stringify({
    api_key: context.key,
    event,
    distinct_id: distinctId,
    properties: {
      ...allowedProperties(properties),
      product: "resume-ai",
      product_name: "Resume AI",
      app_domain: "resumes.ikr.one",
      environment: "production",
      source: "server",
      $lib: "resume-ai-worker",
    },
  });
  const send = fetch(host + "/capture/", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
  }).then(() => undefined, () => undefined);
  if (context.waitUntil) context.waitUntil(send);
  else void send;
}

export function mcpClientLabel(name: string | undefined): string | undefined {
  if (!name) return undefined;
  const trimmed = name.trim().slice(0, 64);
  if (!trimmed || /@/u.test(trimmed)) return "mcp_client";
  return trimmed;
}
