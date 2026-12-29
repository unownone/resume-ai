import test from "node:test";
import assert from "node:assert/strict";
import {
  getAnalyticsEnvironment,
  getSiteSection,
  sanitizeAnalyticsUrl,
} from "./site-section.ts";

test("maps every Resume AI route to a site section", () => {
  assert.equal(getSiteSection("/"), "landing");
  assert.equal(getSiteSection("/resumes"), "dashboard");
  assert.equal(getSiteSection("/resumes/"), "dashboard");
  assert.equal(getSiteSection("/resumes/new"), "editor");
  assert.equal(getSiteSection("/resumes/draft_01"), "editor");
  assert.equal(getSiteSection("/resumes/draft_01/revisions/3"), "preview");
  assert.equal(getSiteSection("/templates"), "templates");
  assert.equal(getSiteSection("/knowledge"), "knowledge");
  assert.equal(getSiteSection("/learn"), "learn");
  assert.equal(getSiteSection("/learn/"), "learn");
  assert.equal(getSiteSection("/learn/write-strong-resume-bullets/"), "learn");
  assert.equal(getSiteSection("/connect"), "connect");
  assert.equal(getSiteSection("/authorize"), "auth");
  assert.equal(getSiteSection("/r/ada-lovelace"), "published");
  assert.equal(getSiteSection("/missing"), "other");
  assert.equal(getSiteSection("/resumes/draft_01/extra"), "other");
});

test("classifies analytics environment from the hostname", () => {
  assert.equal(getAnalyticsEnvironment("resumes.ikr.one"), "production");
  assert.equal(getAnalyticsEnvironment("localhost"), "development");
  assert.equal(getAnalyticsEnvironment("127.0.0.1"), "development");
  assert.equal(getAnalyticsEnvironment("resume-v2.example.workers.dev"), "preview");
  assert.equal(getAnalyticsEnvironment("resume-ai.vercel.app"), "preview");
  assert.equal(getAnalyticsEnvironment("abc.resumes-preview.ikr.one"), "preview");
});

test("keeps the direct referrer token intact", () => {
  assert.equal(sanitizeAnalyticsUrl("$direct"), "$direct");
});

test("strips hashes, authorize queries, emails and phone numbers from URLs", () => {
  assert.equal(
    sanitizeAnalyticsUrl("https://resumes.ikr.one/authorize?client_id=abc&redirect_uri=https://app.example/cb#frag"),
    "https://resumes.ikr.one/authorize",
  );
  assert.equal(
    sanitizeAnalyticsUrl("https://resumes.ikr.one/templates?ref=owner@example.com"),
    "https://resumes.ikr.one/templates?ref=[redacted]",
  );
  assert.equal(
    sanitizeAnalyticsUrl("https://resumes.ikr.one/r/demo#section"),
    "https://resumes.ikr.one/r/demo",
  );
});
