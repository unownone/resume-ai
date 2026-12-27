import posthog from "posthog-js";
import type { CaptureResult, Properties } from "posthog-js";
import {
  getAnalyticsEnvironment,
  getSiteSection,
  redactSensitiveText,
  sanitizeAnalyticsUrl,
} from "./site-section.ts";

const URL_PROPERTIES = [
  "$current_url",
  "$referrer",
  "$initial_current_url",
  "$session_entry_url",
  "$initial_referrer",
] as const;

let started = false;
let enabled = false;
let lastPageview = "";
let identifiedUid: string | null = null;

function currentSection(): string {
  return getSiteSection(window.location.pathname);
}

function registerSection(): void {
  if (!enabled) return;
  posthog.register({ site_section: currentSection() });
}

function pageviewKey(): string {
  return window.location.pathname + window.location.search;
}

function capturePageview(): void {
  if (!enabled) return;
  const key = pageviewKey();
  if (key === lastPageview) return;
  lastPageview = key;
  registerSection();
  posthog.capture("$pageview");
}

function scrubProperties(properties: Properties | undefined): Properties | undefined {
  if (!properties) return properties;
  const next: Properties = { ...properties };
  for (const key of URL_PROPERTIES) {
    const value = next[key];
    if (typeof value === "string") next[key] = sanitizeAnalyticsUrl(value);
  }
  delete next.$el_text;
  if (Array.isArray(next.$elements)) {
    next.$elements = next.$elements.map((element) => {
      if (!element || typeof element !== "object") return element;
      const copy = { ...(element as Record<string, unknown>) };
      delete copy.$el_text;
      delete copy.text;
      return copy;
    });
  }
  for (const [key, value] of Object.entries(next)) {
    if (typeof value === "string") next[key] = redactSensitiveText(value);
  }
  next.site_section = currentSection();
  return next;
}

function beforeSend(event: CaptureResult | null): CaptureResult | null {
  if (!event) return event;
  if (event.properties) event.properties = scrubProperties(event.properties) ?? event.properties;
  if (event.$set) event.$set = scrubProperties(event.$set);
  if (event.$set_once) event.$set_once = scrubProperties(event.$set_once);
  return event;
}

function watchHistory(): void {
  const wrap = (method: "pushState" | "replaceState") => {
    const original = window.history[method].bind(window.history);
    window.history[method] = ((...args: Parameters<History["pushState"]>) => {
      const result = original(...args);
      capturePageview();
      return result;
    }) as History["pushState"];
  };
  wrap("pushState");
  wrap("replaceState");
  window.addEventListener("popstate", () => {
    capturePageview();
  });
}

/** Initialize browser analytics. No-ops when the public key or host is absent. */
export function initAnalytics(): void {
  if (started || typeof window === "undefined") return;
  started = true;
  const key = import.meta.env.VITE_POSTHOG_KEY;
  const host = import.meta.env.VITE_POSTHOG_HOST;
  if (!key || !host) return;

  posthog.init(key, {
    api_host: host,
    defaults: "2026-08-30",
    cross_subdomain_cookie: true,
    person_profiles: "identified_only",
    capture_pageview: false,
    capture_pageleave: true,
    autocapture: {
      css_selector_ignorelist: [
        ".ph-no-autocapture",
        "[data-ph-no-autocapture]",
        ".resume-sheet",
        ".resume-sheet *",
        ".edit-field",
        ".edit-field *",
        "textarea",
        "textarea *",
      ],
      capture_copied_text: false,
      capture_value_css_selector_allowlist: [],
    },
    disable_session_recording: true,
    mask_all_text: true,
    before_send: beforeSend,
    loaded(client) {
      client.register({
        product: "resume-ai",
        product_name: "Resume AI",
        app_domain: "resumes.ikr.one",
        environment: getAnalyticsEnvironment(window.location.hostname),
        site_section: currentSection(),
      });
    },
  });
  enabled = true;
  registerSection();
  watchHistory();
  capturePageview();
}

export function identifyAnalyticsUser(uid: string): void {
  if (!enabled || !uid || uid === "guest" || uid === "dev-demo") return;
  if (identifiedUid === uid) return;
  identifiedUid = uid;
  posthog.identify(uid);
}

export function resetAnalyticsUser(): void {
  if (!enabled) return;
  identifiedUid = null;
  posthog.reset();
  posthog.register({
    product: "resume-ai",
    product_name: "Resume AI",
    app_domain: "resumes.ikr.one",
    environment: getAnalyticsEnvironment(window.location.hostname),
    site_section: currentSection(),
  });
}

export function captureAnalyticsEvent(
  event:
    | "resume_created"
    | "resume_exported"
    | "resume_published"
    | "learn_article_viewed"
    | "learn_example_opened",
  properties?: {
    source?: "blank" | "import" | "sample";
    format?: "pdf" | "word" | "latex";
    slug?: string;
    sample_slug?: string;
    category?: string;
  },
): void {
  if (!enabled) return;
  registerSection();
  posthog.capture(event, properties);
}
