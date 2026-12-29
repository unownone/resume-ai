import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { siteRoute, workspacePath } from "../web/routes.ts";
import { renderSitePage, sitePage, VISITOR_CREDIT } from "./pages.ts";
import {
  HOMEPAGE_DESCRIPTION, HOMEPAGE_IMAGE, HOMEPAGE_IMAGE_ALT, HOMEPAGE_TITLE, PRODUCT_ORIGIN,
} from "./seo.ts";

const template = `<!doctype html><head>
  <title>Resume AI</title>
  <meta name="description" content="${HOMEPAGE_DESCRIPTION}">
  <link rel="icon" type="image/svg+xml" href="/logo.svg">
</head><body><!-- route:start -->old<!-- route:end --></body>`;
const route = (value) => siteRoute(new URL(value, "https://example.test"));

test("page paths are explicit, public links outrank legacy private query parameters", () => {
  assert.deepEqual(route("/"), { kind: "workspace", page: "Resumes" });
  assert.deepEqual(route("/resumes/new"), { kind: "workspace", page: "Resumes", create: true });
  assert.deepEqual(route(workspacePath("Editor", "resume-1")), { kind: "workspace", page: "Editor", draft: "resume-1" });
  assert.deepEqual(route("/resumes/resume-1/revisions/7"), route("/?draft=resume-1&revision=7"));
  assert.deepEqual(route("/r/my-resume?draft=private&revision=7"), { kind: "public", slug: "my-resume", draftId: "private", revision: 7 });
  assert.deepEqual(route("/r/my-resume"), { kind: "public", slug: "my-resume" });
  assert.equal(route("/not-a-page").kind, "missing");
  assert.equal(route("/connect").page, "Agent access");
});

test("initial page HTML contains dashboard, published body, and honest HTTP status", async () => {
  assert.match(renderSitePage(template, route("/")).html, /<h1>Resume AI<\/h1>/);
  assert.match(renderSitePage(template, route("/")).html, /href="\/resumes\/new"/);
  assert.match(renderSitePage(template, route("/")).html, /Create and export a resume without an account/);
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
  assert.match(pub.html, /<a href="https:\/\/jobs\.ikr\.one\/">jobOS<\/a>/);
  assert.match(pub.html, /<a href="https:\/\/resume\.ikr\.one\/">Prosume<\/a>/);
  assert.match(pub.html, /<a href="https:\/\/hire-a-cat\.com\/">Hire a Cat<\/a>/);
  assert.doesNotMatch(pub.html, /rel="nofollow"/);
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
    assert.equal([...html.matchAll(/meta name="description"/g)].length, 1);
    assert.match(html, new RegExp(`meta name="description" content="${HOMEPAGE_DESCRIPTION}"`));
    assert.match(html, new RegExp(`link rel="canonical" href="${PRODUCT_ORIGIN}/"`));
    assert.match(html, /name="robots" content="index, follow"/);
    assert.match(html, /property="og:title"/);
    assert.match(html, /property="og:description"/);
    assert.match(html, /property="og:url"/);
    assert.match(html, /property="og:type" content="website"/);
    assert.match(html, /property="og:site_name" content="Resume AI"/);
    assert.match(html, new RegExp(`property="og:image" content="${HOMEPAGE_IMAGE}"`));
    assert.match(html, /property="og:image:width" content="1200"/);
    assert.match(html, /property="og:image:height" content="630"/);
    assert.match(html, new RegExp(`property="og:image:alt" content="${HOMEPAGE_IMAGE_ALT}"`));
    assert.match(html, /property="og:locale" content="en_US"/);
    assert.match(html, /name="twitter:card" content="summary_large_image"/);
    assert.match(html, /name="twitter:title"/);
    assert.match(html, /name="twitter:description"/);
    assert.match(html, new RegExp(`name="twitter:image" content="${HOMEPAGE_IMAGE}"`));
    assert.match(html, /name="twitter:image:alt"/);
    assert.match(html, /application\/ld\+json/);
    assert.match(html, /"@type":"WebApplication"/);
    assert.match(html, /"url":"https:\/\/ikr\.one\/"/);
    assert.match(html, /<h1>Resume AI<\/h1>/);
    assert.match(html, new RegExp(VISITOR_CREDIT.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
    assert.match(html, /href="https:\/\/ikr\.one\/"/);
    assert.match(html, /href="https:\/\/jobs\.ikr\.one\/"/);
    assert.match(html, /href="https:\/\/resume\.ikr\.one\/"/);
    assert.match(html, /href="https:\/\/hire-a-cat\.com\/"/);
    assert.doesNotMatch(html, /rel="nofollow"/);
    assert.doesNotMatch(html, /github\.com\/unownone\/resume-ai/);
    assert.doesNotMatch(html, /name="robots" content="noindex/);
  }
});

test("private and published HTML responses are noindex", async () => {
  const cases = [
    ["/resumes/templates", "workspace"],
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
    assert.doesNotMatch(html, /property="og:image"/, path);
    assert.doesNotMatch(html, /application\/ld\+json/, path);
    if (!path.startsWith("/r/")) {
      assert.doesNotMatch(html, /jobs\.ikr\.one/, path);
      assert.doesNotMatch(html, /hire-a-cat\.com/, path);
    }
  }
  const pubResponse = await sitePage(new Request("https://example.test/r/fictional"), async () => template, async () => ({
    children: [{ type: "header", text: "Fictional" }],
  }));
  assert.equal(pubResponse.headers.get("x-robots-tag"), "noindex");
  const editorResponse = await sitePage(new Request("https://example.test/resumes/templates"), async () => template, async () => {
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

test("public shell lists icons, manifest, and a 1200x630 sharing image", async () => {
  const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
  const manifest = JSON.parse(await readFile(new URL("../public/site.webmanifest", import.meta.url), "utf8"));
  assert.match(html, /rel="icon" href="\/favicon\.ico" sizes="any"/);
  assert.match(html, /rel="icon" type="image\/svg\+xml" href="\/logo\.svg"/);
  assert.match(html, /rel="icon" type="image\/png" sizes="32x32" href="\/favicon-32\.png"/);
  assert.ok(html.includes('rel="icon" type="image/png" sizes="192x192" href="/icon-192.png"'));
  assert.match(html, /rel="apple-touch-icon" href="\/apple-touch-icon\.png"/);
  assert.match(html, /rel="manifest" href="\/site\.webmanifest"/);
  assert.equal(manifest.name, "Resume AI");
  const pngSize = async (path) => {
    const bytes = await readFile(new URL(path, import.meta.url));
    return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
  };
  assert.deepEqual(await pngSize("../public/og.png"), { width: 1200, height: 630 });
  assert.deepEqual(await pngSize("../public/favicon-32.png"), { width: 32, height: 32 });
  assert.deepEqual(await pngSize("../public/icon-192.png"), { width: 192, height: 192 });
  const ico = await readFile(new URL("../public/favicon.ico", import.meta.url));
  assert.equal(ico.readUInt16LE(0), 0);
  assert.equal(ico.readUInt16LE(2), 1);
  assert.equal(ico.readUInt16LE(4), 3);
  assert.deepEqual([ico[6], ico[22], ico[38]], [16, 32, 48]);
  assert.deepEqual(await pngSize("../public/apple-touch-icon.png"), { width: 180, height: 180 });
  const rendered = renderSitePage(html, route("/")).html;
  assert.equal([...rendered.matchAll(/meta name="description"/g)].length, 1);
  const privateHtml = renderSitePage(html, route("/resumes/templates")).html;
  assert.doesNotMatch(privateHtml, /meta name="description"/);
  assert.match(privateHtml, /name="robots" content="noindex, nofollow"/);
});
test("pinned public HTML fails closed if publication moved or slug was reused", async () => {
  const url = "https://example.test/r/fictional?revision=4&draft=fictional-id";
  const expected = { id: "fictional-id", revision: 4, children: [{ type: "header", text: "Fictional original" }] };
  const good = await sitePage(new Request(url), async () => template, async () => expected);
  assert.equal(good.status, 200);
  assert.match(await good.text(), /Fictional original/);
  for (const current of [
    { ...expected, revision: 5, children: [{ type: "header", text: "Replacement" }] },
    { ...expected, id: "different-resume", children: [{ type: "header", text: "Replacement" }] },
    undefined,
  ]) {
    const bad = await sitePage(new Request(url), async () => template, async () => current);
    assert.equal(bad.status, 404);
    assert.doesNotMatch(await bad.text(), /Replacement/);
    assert.equal(bad.headers.get("cache-control"), "no-store");
  }
  const malformed = await sitePage(new Request(url + "&revision=5"), async () => template, async () => {
    assert.fail("Malformed pinned route must not fetch any publication.");
  });
  assert.equal(malformed.status, 404);
});


test("workspace first paint is static, inert and owner-independent", () => {
  for (const path of ["/", "/resumes/new", "/resumes/private-draft", "/resumes/templates", "/knowledge", "/connect"]) {
    const { html } = renderSitePage(template, route(path));
    assert.match(html, /data-workspace-boot aria-busy="true"/);
    const boot = html.slice(html.indexOf('class="workspace-boot"'),html.indexOf('class="route-shell workspace-static"'));
    assert.doesNotMatch(boot, /private-draft|<button|<input|<a href/);
    assert.match(boot, /boot-header/);
    assert.match(boot, /boot-rail/);
  }
  for (const path of ["/r/absent", "/authorize", "/resumes/private/revisions/1", "/unknown"]) {
    assert.doesNotMatch(renderSitePage(template,route(path)).html,/data-workspace-boot/);
  }
});
