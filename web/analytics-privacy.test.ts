import test from "node:test";
import assert from "node:assert/strict";
import { scrubAnalyticsProperties } from "./analytics-privacy.ts";
import { sanitizeAnalyticsUrl } from "./site-section.ts";

const UUID = "0192a3b4-c5d6-7e8f-9012-3456789abcde";
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

test("leaves IDs, system properties and user agents unchanged", () => {
  const scrubbed = scrubAnalyticsProperties({
    distinct_id: UUID,
    $device_id: UUID,
    $session_id: UUID,
    $window_id: UUID,
    $pageview_id: UUID,
    $raw_user_agent: UA,
    $user_agent: UA,
    $config_defaults: "2026-08-30",
    token: "phc_public",
  });
  assert.equal(scrubbed?.distinct_id, UUID);
  assert.equal(scrubbed?.$device_id, UUID);
  assert.equal(scrubbed?.$session_id, UUID);
  assert.equal(scrubbed?.$window_id, UUID);
  assert.equal(scrubbed?.$pageview_id, UUID);
  assert.equal(scrubbed?.$raw_user_agent, UA);
  assert.equal(scrubbed?.$user_agent, UA);
  assert.equal(scrubbed?.$config_defaults, "2026-08-30");
  assert.equal(scrubbed?.token, "phc_public");
});

test("keeps direct referrers and redacts personal data in URLs and free text", () => {
  assert.equal(sanitizeAnalyticsUrl("$direct"), "$direct");
  const scrubbed = scrubAnalyticsProperties({
    $referrer: "$direct",
    $session_entry_referrer: "$direct",
    $current_url: "https://resumes.ikr.one/templates?ref=owner@example.com",
    query: "Call +1 (415) 555-0100",
    $el_text: "Ada Lovelace",
    $elements: [{ $el_text: "Settings for Secret Resume", "attr__aria-label": "Settings for Secret Resume", tag_name: "button" }],
    $elements_chain: 'button:attr__aria-label="Settings for Secret Resume"nth-child="1"',
  });
  assert.equal(scrubbed?.$referrer, "$direct");
  assert.equal(scrubbed?.$session_entry_referrer, "$direct");
  assert.equal(scrubbed?.$current_url, "https://resumes.ikr.one/templates?ref=[redacted]");
  assert.equal(scrubbed?.query, "Call [redacted]");
  assert.equal(scrubbed?.$el_text, undefined);
  const element = (scrubbed?.$elements as Record<string, unknown>[])[0];
  assert.equal(element?.$el_text, undefined);
  assert.equal(element?.["attr__aria-label"], undefined);
  assert.equal(element?.tag_name, "button");
  assert.match(String(scrubbed?.$elements_chain), /attr__aria-label=""/u);
});
