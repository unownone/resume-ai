import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { categoryRoutes, escapeHtml } from "./lib/editorial.mjs";
import { lintArticle } from "./lib/anti-slop.mjs";
import { shouldNoindex } from "./lib/site-indexing.mjs";

const root = process.cwd();
const dist = resolve(root, "dist");
const { articles, categories, samples } = JSON.parse(
  await readFile(resolve(root, ".generated/learn.json"), "utf8")
);
const sampleMap = JSON.parse(
  await readFile(resolve(root, ".generated/learn-samples.json"), "utf8")
);

const indexHtml = await readFile(resolve(dist, "learn/index.html"), "utf8");
const rss = await readFile(resolve(dist, "learn/rss.xml"), "utf8");
const sitemap = await readFile(resolve(dist, "sitemap.xml"), "utf8");
const llms = await readFile(resolve(dist, "llms.txt"), "utf8");
const robots = await readFile(resolve(root, "public/robots.txt"), "utf8");
const learn404 = await readFile(resolve(dist, "learn/404.html"), "utf8");

assert(learn404.includes("noindex, nofollow"), "learn/404.html must be noindex");
assert(robots.includes("Disallow: /knowledge"), "robots.txt must keep /knowledge disallowed");
assert(!robots.includes("Disallow: /learn"), "robots.txt must allow /learn");

// Draft-leak negative tests for articles.
const articleDir = resolve(root, "content/learn/articles");
for (const file of await readdir(articleDir)) {
  if (!file.endsWith(".json")) continue;
  const entry = JSON.parse(await readFile(resolve(articleDir, file), "utf8"));
  if (entry.status !== "draft") continue;
  const slug = file.slice(0, -5);
  const path = `/learn/${slug}/`;
  assert(!articles.some((a) => a.slug === slug), `Draft article in snapshot: ${slug}`);
  assert(!existsSync(resolve(dist, `learn/${slug}/index.html`)), `Draft article HTML emitted: ${slug}`);
  for (const [label, body] of [
    ["index", indexHtml],
    ["RSS", rss],
    ["sitemap", sitemap],
    ["llms.txt", llms],
  ]) {
    assert(!body.includes(slug), `Draft article leaked into ${label}: ${slug}`);
    assert(!body.includes(path), `Draft article path leaked into ${label}: ${path}`);
  }
}

// Draft-leak negative tests for samples.
const sampleDir = resolve(root, "content/learn/samples");
const assetsDir = resolve(dist, "assets");
const jsBundleEntries = existsSync(assetsDir)
  ? await Promise.all(
      (await readdir(assetsDir))
        .filter((f) => f.endsWith(".js"))
        .map(async (f) => [`assets/${f}`, await readFile(resolve(assetsDir, f), "utf8")])
    )
  : [];
for (const file of await readdir(sampleDir)) {
  if (!file.endsWith(".json")) continue;
  const entry = JSON.parse(await readFile(resolve(sampleDir, file), "utf8"));
  if (entry.status !== "draft") continue;
  const slug = file.slice(0, -5);
  assert(!samples.some((s) => s.slug === slug), `Draft sample in snapshot: ${slug}`);
  assert(!(slug in sampleMap), `Draft sample leaked into browser manifest: ${slug}`);
  for (const [label, body] of [
    ["index", indexHtml],
    ["sitemap", sitemap],
    ["RSS", rss],
    ["llms.txt", llms],
    ...jsBundleEntries,
  ]) {
    assert(!body.includes(slug), `Draft sample leaked into ${label}: ${slug}`);
    if (entry.draftName) {
      assert(!body.includes(entry.draftName), `Draft sample name leaked into ${label}: ${entry.draftName}`);
    }
  }
}

// Duplicate canonical/slug check.
const canonicals = new Set();
const emitted = new Set(["/learn/", "/"]);

// Verify populated category routes.
for (const category of categoryRoutes(categories, articles)) {
  const path = `/learn/category/${category.slug}/`;
  emitted.add(path);
  const html = await readFile(resolve(dist, `learn/category/${category.slug}/index.html`), "utf8");
  assert(indexHtml.includes(`href="${path}"`), `Missing category link in index: ${path}`);
  assert(sitemap.includes(`<loc>https://resumes.ikr.one${path}</loc>`), `Missing category in sitemap: ${path}`);
  for (const a of articles.filter((item) => item.category === category.slug)) {
    assert(html.includes(`href="/learn/${a.slug}/"`), `Missing article ${a.slug} in category ${category.slug}`);
  }
}

// Verify each published article.
for (const article of articles) {
  const path = `/learn/${article.slug}/`;
  const canonical = `https://resumes.ikr.one${path}`;
  emitted.add(path);
  assert(!canonicals.has(canonical), `Duplicate canonical: ${canonical}`);
  canonicals.add(canonical);

  assert(indexHtml.includes(`href="${path}"`), `Missing article link on index: ${path}`);
  assert(rss.includes(canonical), `Missing article in RSS: ${canonical}`);
  assert(sitemap.includes(`<loc>${canonical}</loc>`), `Missing article in sitemap: ${canonical}`);
  assert(llms.includes(canonical), `Missing article in llms.txt: ${canonical}`);

  const raw = JSON.parse(await readFile(resolve(articleDir, `${article.slug}.json`), "utf8"));
  const slopIssues = lintArticle({ ...raw, slug: article.slug });
  assert.deepEqual(slopIssues, [], `Anti-slop issues in ${article.slug}: ${slopIssues.join("; ")}`);

  const html = await readFile(resolve(dist, `learn/${article.slug}/index.html`), "utf8");
  assert(html.includes(`<link rel="canonical" href="${canonical}">`), `Missing self-canonical: ${path}`);
  if (shouldNoindex()) {
    assert(html.includes("noindex, nofollow"), `Preview build missing noindex: ${path}`);
  } else {
    assert(html.includes("index, follow"), `Production build missing index, follow: ${path}`);
  }
  assert(html.includes(`src="${article.cover.src}"`), `Missing cover image: ${path}`);
  assert(
    html.includes(`alt="${escapeHtml(article.cover.alt)}"`) ||
      html.includes(`alt="${escapeHtml(article.cover.alt).replaceAll("&#39;", "'")}"`),
    `Missing cover alt: ${path}`
  );
  assert(html.includes('property="og:type" content="article"'), `Missing og:type article: ${path}`);
  assert(html.includes(`property="article:published_time" content="${article.publishedDate}"`), `Missing published_time: ${path}`);
  assert(html.includes(`datetime="${article.publishedDate}"`), `Missing visible datetime: ${path}`);

  const ldMatch = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert(ldMatch, `Missing JSON-LD: ${path}`);
  const schema = JSON.parse(ldMatch[1]);
  const graph = schema["@graph"] || [schema];
  const posting = graph.find((n) => n["@type"] === "BlogPosting");
  const crumbs = graph.find((n) => n["@type"] === "BreadcrumbList");
  assert(posting, `Missing BlogPosting JSON-LD: ${path}`);
  assert(crumbs, `Missing BreadcrumbList JSON-LD: ${path}`);
  assert.equal(posting.author.name, article.authorName, `Author mismatch: ${path}`);
  assert.equal(posting.datePublished, article.publishedDate, `datePublished mismatch: ${path}`);
  if (article.updatedDate) {
    assert.equal(posting.dateModified, article.updatedDate, `dateModified mismatch: ${path}`);
  }

  for (const h of article.headings) {
    assert(html.includes(`id="${h.id}"`), `Missing heading anchor ${h.id} in ${path}`);
  }

  // Verify internal /learn/ links resolve to emitted pages.
  for (const m of html.matchAll(/href="(\/learn\/[^"#?]*)"/g)) {
    const target = m[1];
    if (target === "/learn/rss.xml") continue;
    assert(emitted.has(target) || existsSync(resolve(dist, target.slice(1))), `Broken internal Learn link ${target} in ${path}`);
  }
}

console.log(
  `Verified Learn build: ${articles.length} published article(s), draft-leak checks, anti-slop lint, JSON-LD, sitemap, RSS, llms.txt`
);
