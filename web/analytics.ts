import posthog from "posthog-js";
import type { CaptureResult, Properties } from "posthog-js";
import { scrubAnalyticsProperties } from "./analytics-privacy.ts";
import { getAnalyticsEnvironment, getSiteSection } from "./site-section.ts";

export const ANALYTICS_INTERNAL_KEY = "resume-ai:analytics-internal";
export const ANALYTICS_INTERNAL_PARAM = "ra_internal";

export type AnalyticsEvent =
  | "resume_created"
  | "resume_exported"
  | "resume_published"
  | "resume_forked"
  | "resume_edited"
  | "template_changed"
  | "import_started"
  | "import_failed"
  | "export_opened"
  | "export_failed"
  | "sign_in_started"
  | "sign_in_completed"
  | "sign_in_failed"
  | "draft_saved_to_account"
  | "published_resume_downloaded"
  | "template_downloaded"
  | "learn_article_viewed"
  | "learn_example_opened";

export type AnalyticsProperties = {
  source?: "blank" | "import" | "sample" | "auto_sample" | "preset";
  format?: "pdf" | "word" | "latex" | "docx" | "tex" | "zip" | "json";
  slug?: string;
  sample_slug?: string;
  category?: string;
  actor?: "owner" | "viewer";
  channel?: "web" | "mcp";
  reason?: "read" | "save" | "prepare";
};

let started = false;
let enabled = false;
let lastPageview = "";
let identifiedUid: string | null = null;
let extraPageview: Properties = {};

function currentSection(): string {
  return getSiteSection(window.location.pathname);
}

function pageviewKey(): string {
  return window.location.pathname + window.location.search;
}

export function isInternalAnalyticsTraffic(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const params = new URLSearchParams(window.location.search);
    const flag = params.get(ANALYTICS_INTERNAL_PARAM);
    if (flag === "1") localStorage.setItem(ANALYTICS_INTERNAL_KEY, "1");
    if (flag === "0") localStorage.removeItem(ANALYTICS_INTERNAL_KEY);
    if (localStorage.getItem(ANALYTICS_INTERNAL_KEY) === "1") return true;
  } catch {
    // Storage can be blocked; fall through to the automation check.
  }
  return navigator.webdriver === true;
}

function analyticsHost(): string | null {
  const host = import.meta.env.VITE_POSTHOG_HOST;
  if (!host) return null;
  if (getAnalyticsEnvironment(window.location.hostname) !== "production") return null;
  return "/ingest";
}

function superProperties(): Properties {
  return {
    product: "resume-ai",
    product_name: "Resume AI",
    app_domain: "resumes.ikr.one",
    environment: getAnalyticsEnvironment(window.location.hostname),
    site_section: currentSection(),
    internal: isInternalAnalyticsTraffic(),
    $internal_or_test_user: isInternalAnalyticsTraffic(),
  };
}

function applySuperProperties(properties: Properties | undefined): Properties {
  return { ...(properties ?? {}), ...superProperties(), ...extraPageview };
}

function beforeSend(event: CaptureResult | null): CaptureResult | null {
  if (!event) return event;
  if (event.properties) event.properties = applySuperProperties(scrubAnalyticsProperties(event.properties));
  if (event.$set) event.$set = scrubAnalyticsProperties(event.$set);
  if (event.$set_once) event.$set_once = scrubAnalyticsProperties(event.$set_once);
  return event;
}

function capturePageview(): void {
  if (!enabled) return;
  const key = pageviewKey();
  if (key === lastPageview) return;
  lastPageview = key;
  posthog.capture("$pageview");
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

/** Initialize browser analytics. No-ops off production, without a key, or for automated browsers. */
export function initAnalytics(options?: { pageview?: Properties; autocapture?: boolean }): void {
  if (started || typeof window === "undefined") return;
  started = true;
  extraPageview = options?.pageview ?? {};
  const key = import.meta.env.VITE_POSTHOG_KEY;
  const host = analyticsHost();
  if (!key || !host) return;
  if (navigator.webdriver === true) return;

  posthog.init(key, {
    api_host: host,
    ui_host: "https://eu.posthog.com",
    defaults: "2026-08-30",
    cross_subdomain_cookie: true,
    person_profiles: "identified_only",
    capture_pageview: false,
    capture_pageleave: true,
    autocapture: options?.autocapture === false
      ? false
      : {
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
    mask_all_element_attributes: true,
    before_send: beforeSend,
  });
  enabled = true;
  watchHistory();
  capturePageview();
}

export function identifyAnalyticsUser(uid: string): void {
  if (!enabled || !uid || uid === "guest" || uid === "dev-demo") return;
  if (identifiedUid === uid) return;
  const current = posthog.get_distinct_id();
  if (posthog._isIdentified() && current && current !== uid) posthog.reset();
  identifiedUid = uid;
  posthog.identify(uid);
}

export function resetAnalyticsUser(): void {
  if (!enabled) return;
  identifiedUid = null;
  posthog.reset();
}

export function captureAnalyticsEvent(event: AnalyticsEvent, properties?: AnalyticsProperties): void {
  if (!enabled) return;
  posthog.capture(event, properties);
}

export function analyticsEnabled(): boolean {
  return enabled;
}

/** Explicit feedback requests bypass SDK identity, but still honor its opt-out. */
export function feedbackOptedOut(): boolean {
  return navigator.doNotTrack === "1" ||
    ("globalPrivacyControl" in navigator && navigator.globalPrivacyControl === true) ||
    (getAnalyticsEnvironment(location.hostname) === "production" &&
      (!enabled || posthog.has_opted_out_capturing()));
}
