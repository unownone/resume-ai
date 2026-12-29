const editorPath = /^\/resumes\/[A-Za-z0-9_-]{1,128}$/u;
const revisionPath = /^\/resumes\/[A-Za-z0-9_-]{1,128}\/revisions\/[1-9][0-9]{0,14}$/u;
const publicPath = /^\/r\/[a-z0-9-]{1,60}$/u;

export type SiteSection =
  | "landing"
  | "dashboard"
  | "editor"
  | "templates"
  | "knowledge"
  | "learn"
  | "connect"
  | "auth"
  | "preview"
  | "published"
  | "other";

export type AnalyticsEnvironment = "production" | "preview" | "development";

export function normalizePathname(pathname: string): string {
  if (!pathname) return "/";
  const path = pathname.startsWith("/") ? pathname : "/" + pathname;
  if (path === "/") return "/";
  return path.replace(/\/+$/u, "") || "/";
}

/** Map a Resume AI path to the shared PostHog `site_section` taxonomy. */
export function getSiteSection(pathname: string): SiteSection {
  const path = normalizePathname(pathname);
  if (path === "/") return "landing";
  if (path === "/resumes") return "dashboard";
  if (path === "/resumes/new" || editorPath.test(path)) return "editor";
  if (revisionPath.test(path)) return "preview";
  if (path === "/templates" || path.startsWith("/templates/") || path === "/resumes/templates") return "templates";
  if (path === "/knowledge") return "knowledge";
  if (path === "/learn" || path.startsWith("/learn/")) return "learn";
  if (path === "/connect") return "connect";
  if (path === "/authorize") return "auth";
  if (publicPath.test(path)) return "published";
  return "other";
}

export function getAnalyticsEnvironment(hostname: string): AnalyticsEnvironment {
  const host = hostname.trim().toLowerCase().replace(/\.$/u, "");
  if (host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]") {
    return "development";
  }
  if (host === "resumes.ikr.one") return "production";
  return "preview";
}

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/giu;
const PHONE = /(?:\+?\d[\d\s().-]{7,}\d)/gu;

export function redactSensitiveText(value: string): string {
  return value.replace(EMAIL, "[redacted]").replace(PHONE, "[redacted]");
}

const DIRECT_REFERRER = "$direct";

/** Drop hashes and OAuth query strings; keep path-only URLs for analytics. */
export function sanitizeAnalyticsUrl(value: string): string {
  if (value === DIRECT_REFERRER) return DIRECT_REFERRER;
  try {
    const url = new URL(value, "https://resumes.ikr.one");
    url.hash = "";
    if (normalizePathname(url.pathname) === "/authorize") url.search = "";
    url.username = "";
    url.password = "";
    return redactSensitiveText(url.toString());
  } catch {
    return redactSensitiveText(value.split("#")[0] ?? value);
  }
}
