import test from "node:test";
import assert from "node:assert/strict";
import { learnAssetResponse, isLearnPath } from "./learn-route.ts";
import { siteRoute } from "../web/routes.ts";
import { lintArticle } from "../scripts/lib/anti-slop.mjs";
import { shouldNoindex } from "../scripts/lib/site-indexing.mjs";

test("isLearnPath matches /learn and nested paths only", () => {
  assert.equal(isLearnPath("/learn"), true);
  assert.equal(isLearnPath("/learn/"), true);
  assert.equal(isLearnPath("/learn/write-strong-resume-bullets/"), true);
  assert.equal(isLearnPath("/learning"), false);
  assert.equal(isLearnPath("/knowledge"), false);
  assert.equal(isLearnPath("/resumes"), false);
});

test("learnAssetResponse redirects missing trailing slash and preserves query strings", async () => {
  const assets = {
    async fetch() {
      return new Response("unexpected", { status: 200 });
    },
  };
  const r1 = await learnAssetResponse(new Request("https://resumes.ikr.one/learn"), assets);
  assert.equal(r1?.status, 308);
  assert.equal(r1?.headers.get("location"), "https://resumes.ikr.one/learn/");

  const r2 = await learnAssetResponse(
    new Request("https://resumes.ikr.one/learn/write-strong-resume-bullets?utm_source=test"),
    assets
  );
  assert.equal(r2?.status, 308);
  assert.equal(
    r2?.headers.get("location"),
    "https://resumes.ikr.one/learn/write-strong-resume-bullets/?utm_source=test"
  );
});

test("learnAssetResponse serves static HTML 200 and noindex 404 fallback", async () => {
  const assets = {
    async fetch(req) {
      const p = new URL(req.url).pathname;
      if (p === "/learn/") return new Response("<h1>Learn</h1>", { status: 200 });
      if (p === "/learn/404.html") return new Response("<h1>Not found</h1>", { status: 200 });
      return new Response("missing", { status: 404 });
    },
  };
  const ok = await learnAssetResponse(new Request("https://resumes.ikr.one/learn/"), assets);
  assert.equal(ok?.status, 200);
  assert.equal(await ok?.text(), "<h1>Learn</h1>");

  const miss = await learnAssetResponse(new Request("https://resumes.ikr.one/learn/nope/"), assets);
  assert.equal(miss?.status, 404);
  assert.equal(miss?.headers.get("x-robots-tag"), "noindex, nofollow");
  assert.match(await miss?.text(), /Not found/);

  const nonLearn = await learnAssetResponse(new Request("https://resumes.ikr.one/knowledge"), assets);
  assert.equal(nonLearn, null);
});

test("siteRoute parses allowlisted sample and from params on /resumes/new", () => {
  assert.deepEqual(siteRoute(new URL("https://resumes.ikr.one/resumes/new")), {
    kind: "workspace",
    page: "Resumes",
    create: true,
  });
  assert.deepEqual(
    siteRoute(
      new URL("https://resumes.ikr.one/resumes/new?sample=product-designer-mid&from=write-strong-resume-bullets")
    ),
    {
      kind: "workspace",
      page: "Resumes",
      create: true,
      sample: "product-designer-mid",
      from: "write-strong-resume-bullets",
    }
  );
  assert.deepEqual(
    siteRoute(new URL("https://resumes.ikr.one/resumes/new?sample=../evil&from=BAD%20SLUG")),
    {
      kind: "workspace",
      page: "Resumes",
      create: true,
    }
  );
});

test("anti-slop linter rejects AI tells and passes clean prose", () => {
  const dirty = lintArticle({
    slug: "test-dirty",
    title: "The Ultimate Guide to Seamless Resumes",
    description: "Short description with an em dash — right here.",
    markdown: [
      "Let's dive in to delve into synergy.",
      "",
      "- **First:** thing one",
      "- **Second:** thing two",
      "- **Third:** thing three",
      "",
      "---",
      "",
      "In conclusion, utilize this.",
    ].join("\n"),
  });
  assert.ok(dirty.some((i) => i.includes("em dash")), "Should catch em dash");
  assert.ok(dirty.some((i) => i.toLowerCase().includes("ultimate guide")), "Should catch stock title mold");
  assert.ok(dirty.some((i) => i.includes("delve")), "Should catch banned buzzword delve");
  assert.ok(dirty.some((i) => i.includes("bold-label bullet run")), "Should catch bold-label list");
  assert.ok(dirty.some((i) => i.includes("horizontal rule")), "Should catch HR");
  assert.ok(dirty.some((i) => i.toLowerCase().includes("in conclusion")), "Should catch In conclusion");

  const clean = lintArticle({
    slug: "test-clean",
    title: "How to write clear resume bullets",
    description: "Replace job duties with concrete work, scope, and verifiable outcomes.",
    markdown: "## Why duties blur together\n\nWrite what you changed and who used it. Skip filler words.",
  });
  assert.deepEqual(clean, []);
});

test("shouldNoindex guards preview deployments", () => {
  assert.equal(shouldNoindex({}), false);
  assert.equal(shouldNoindex({ SITE_NOINDEX: "1" }), true);
  assert.equal(shouldNoindex({ WORKERS_CI: "1", WORKERS_CI_BRANCH: "learn-hub" }), true);
  assert.equal(shouldNoindex({ WORKERS_CI: "1", WORKERS_CI_BRANCH: "main" }), false);
  assert.equal(
    shouldNoindex({ WORKERS_CI: "1", WORKERS_CI_BRANCH: "release", SITE_PRODUCTION_BRANCH: "release" }),
    false
  );
});
