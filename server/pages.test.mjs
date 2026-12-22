import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { siteRoute, workspacePath } from "../web/routes.ts";
import { renderSitePage, sitePage, VISITOR_CREDIT } from "./pages.ts";
import { HOMEPAGE_DESCRIPTION, HOMEPAGE_TITLE, PRODUCT_ORIGIN } from "./seo.ts";

const template = "<!doctype html><head><title>Resume AI</title></head><body><!-- route:start -->old<!-- route:end --></body>";
const route = (value) => siteRoute(new URL(value, "https://example.test"));

test("page paths are explicit, public links outrank legacy private query parameters", () => {
  assert.deepEqual(route("/"), { kind: "workspace", page: "Resumes" });
  assert.deepEqual(route("/resumes/new"), { kind: "workspace", page: "Resumes", create: true });
  assert.deepEqual(route(workspacePath("Editor", "resume-1")), { kind: "workspace", page: "Editor", draft: "resume-1" });
  assert.deepEqual(route("/resumes/resume-1/revisions/7"), route("/?draft=resume-1&revision=7"));
  assert.deepEqual(route("/r/my-resume?draft=private&revision=7"), { kind: "public", slug: "my-resume" });
  assert.equal(route("/not-a-page").kind, "missing");
  assert.equal(route("/connect").page, "Agent access");
});

test("initial page HTML contains dashboard, published body, and honest HTTP status", async () => {
  assert.match(renderSitePage(template, route("/")).html, /<h1>Your resumes<\/h1>/);
  assert.match(renderSitePage(template, route("/")).html, /href="\/resumes\/new"/);
  const pub = renderSitePage(template, route("/r/fictional"), { children: [
    { type: "header", text: "$& Public <Resume>" },
    { type: "section", text: "Experience", children: [{ type: "bullet", text: "Built the example" }] },
    { type: "section", text: "Not visible", hidden: true },
  ] });
  assert.equal(pub.status, 200);
  assert.match(pub.html, /\$&amp; Public &lt;Resume&gt;/);
  assert.match(pub.html, /Built the example/);
  assert.match(pub.html, /Made with love by/);
  assert.match(pub.html, /<a href="https:\/\/github\.com\/unownone">GitHub<\/a>/);
  assert.doesNotMatch(pub.html, /github\.com\/unownone\/resume-ai/);
  assert.doesNotMatch(pub.html, /Not visible/);
  assert.equal(renderSitePage(template, route("/r/missing")).status, 404);
  assert.equal(renderSitePage(template, route("/unknown")).status, 404);
  const privateRoute = "https://example.test/resumes/private/revisions/2";
  const response = await sitePage(new Request(privateRoute), async () => template, async () => {
    assert.fail("Private pages must not fetch document data during rendering.");
  });
  assert.match(await response.text(), /Sign in/);
  assert.equal(response.headers.get("cache-control"), "no-store");
});

test("homepage SSR includes search metadata and attribution", () => {
  const home = renderSitePage(template, route("/")).html;
  const resumes = renderSitePage(template, route("/resumes")).html;
  for (const html of [home, resumes]) {
    assert.match(html, new RegExp("<title>" + HOMEPAGE_TITLE.replace(/\./g, "\\.") + "</title>"));
    assert.match(html, new RegExp(`meta name="description" content="${HOMEPAGE_DESCRIPTION}"`));
    assert.match(html, new RegExp(`link rel="canonical" href="${PRODUCT_ORIGIN}/"`));
    assert.match(html, /property="og:title"/);
    assert.match(html, new RegExp(VISITOR_CREDIT.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
    assert.doesNotMatch(html, /github\.com\/unownone\/resume-ai/);
    assert.doesNotMatch(html, /name="robots" content="noindex/);
  }
});

test("private and published HTML responses are noindex", async () => {
  const cases = [
    ["/templates", "workspace"],
    ["/connect", "workspace"],
    ["/resumes/new", "workspace"],
    ["/resumes/fictional-draft", "workspace"],
    ["/authorize", "authorize"],
    ["/r/fictional-slug", "public"],
  ];
  for (const [path] of cases) {
    const html = path.startsWith("/r/")
      ? renderSitePage(template, route(path), { children: [{ type: "header", text: "Fictional" }] }).html
      : renderSitePage(template, route(path)).html;
    assert.match(html, /name="robots" content="noindex, nofollow"/, path);
  }
  const pubResponse = await sitePage(new Request("https://example.test/r/fictional"), async () => template, async () => ({
    children: [{ type: "header", text: "Fictional" }],
  }));
  assert.equal(pubResponse.headers.get("x-robots-tag"), "noindex");
  const editorResponse = await sitePage(new Request("https://example.test/templates"), async () => template, async () => {
    assert.fail("Templates must not fetch document data during rendering.");
  });
  assert.equal(editorResponse.headers.get("x-robots-tag"), "noindex");
});

test("404 responses are noindex", async () => {
  const missing = renderSitePage(template, route("/unknown")).html;
  assert.match(missing, /name="robots" content="noindex, nofollow"/);
  const response = await sitePage(new Request("https://example.test/r/missing-slug"), async () => template, async () => undefined);
  assert.equal(response.status, 404);
  assert.equal(response.headers.get("x-robots-tag"), "noindex");
});

test("robots.txt and sitemap list only the public homepage", async () => {
  const robots = await readFile(new URL("../public/robots.txt", import.meta.url), "utf8");
  const sitemap = await readFile(new URL("../public/sitemap.xml", import.meta.url), "utf8");
  assert.match(robots, /^Allow: \/$/m);
  assert.match(robots, /Disallow: \/r\//);
  assert.match(robots, /Disallow: \/resumes/);
  assert.match(robots, /Sitemap: https:\/\/resumes\.ikr\.one\/sitemap\.xml/);
  assert.match(sitemap, /<loc>https:\/\/resumes\.ikr\.one\/<\/loc>/);
  assert.doesNotMatch(sitemap, /\/r\//);
  assert.doesNotMatch(robots, /\/r\/[a-z]/);
});