import type { Properties } from "posthog-js";
import { redactSensitiveText, sanitizeAnalyticsUrl } from "./site-section.ts";

const URL_PROPERTIES = new Set([
  "$current_url",
  "$referrer",
  "$initial_current_url",
  "$session_entry_url",
  "$initial_referrer",
  "$session_entry_referrer",
  "$external_click_url",
]);

const FREE_TEXT_PROPERTIES = new Set([
  "$el_text",
  "$exception_message",
  "$exception_types",
  "query",
  "search",
  "q",
]);

const ELEMENT_TEXT_KEYS = new Set(["$el_text", "text", "href"]);
const ELEMENT_ATTR_KEYS = new Set([
  "attr__aria-label",
  "attr__aria-labelledby",
  "attr__title",
  "attr__alt",
  "attr__placeholder",
  "attr__value",
  "attributes",
]);

function isProtectedKey(key: string): boolean {
  if (key === "distinct_id" || key === "token" || key === "$token") return true;
  if (key === "$user_id" || key === "$device_id" || key === "$anon_distinct_id") return true;
  if (key === "$session_id" || key === "$window_id" || key === "$pageview_id") return true;
  if (key === "$insert_id" || key === "$config_defaults") return true;
  if (key === "$raw_user_agent" || key === "$user_agent" || key === "$browser" || key === "$os") return true;
  if (key.startsWith("$") && !URL_PROPERTIES.has(key) && !FREE_TEXT_PROPERTIES.has(key)) return true;
  return false;
}

function scrubElement(element: unknown): unknown {
  if (!element || typeof element !== "object") return element;
  const copy = { ...(element as Record<string, unknown>) };
  for (const key of ELEMENT_TEXT_KEYS) delete copy[key];
  for (const key of ELEMENT_ATTR_KEYS) delete copy[key];
  if (typeof copy.attr__class === "string") {
    copy.attr__class = redactSensitiveText(copy.attr__class);
  }
  return copy;
}

function scrubElementsChain(value: string): string {
  return value
    .replace(/attr__aria-label="[^"]*"/gu, 'attr__aria-label=""')
    .replace(/attr__title="[^"]*"/gu, 'attr__title=""')
    .replace(/attr__alt="[^"]*"/gu, 'attr__alt=""')
    .replace(/:text="[^"]*"/gu, ':text=""');
}

/** Scrub personal data from free text and URLs without rewriting IDs or system fields. */
export function scrubAnalyticsProperties(properties: Properties | undefined): Properties | undefined {
  if (!properties) return properties;
  const next: Properties = { ...properties };
  delete next.$el_text;
  if (Array.isArray(next.$elements)) next.$elements = next.$elements.map(scrubElement);
  if (typeof next.$elements_chain === "string") next.$elements_chain = scrubElementsChain(next.$elements_chain);

  for (const [key, value] of Object.entries(next)) {
    if (typeof value !== "string") continue;
    if (URL_PROPERTIES.has(key) || key === "$referring_domain" || key === "$initial_referring_domain") {
      next[key] = value === "$direct" ? "$direct" : key.endsWith("domain") ? value : sanitizeAnalyticsUrl(value);
      continue;
    }
    if (FREE_TEXT_PROPERTIES.has(key)) {
      next[key] = redactSensitiveText(value);
      continue;
    }
    if (isProtectedKey(key)) continue;
  }
  return next;
}
