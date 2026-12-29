import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { createHash } from "node:crypto";
import { publishedTemplates, templateManifest } from "../packages/templates/published-catalog.ts";
import { validateTemplateProof } from "./lib/template-proof.mjs";
import { historicalAssetBytes } from "./lib/template-history.mjs";
import { publicTemplateCandidates } from "../packages/templates/public-catalog.ts";
import { categoryRoutes, escapeXml } from "./lib/editorial.mjs";
import { LEARN_ORIGIN } from "./lib/site-meta.mjs";
import { noindexHeaders, shouldNoindex } from "./lib/site-indexing.mjs";

const root = process.cwd();
const out = resolve(root, ".astro-learn-output");
const dist = resolve(root, "dist");
const { articles, categories } = JSON.parse(
  await readFile(resolve(root, ".generated/learn.json"), "utf8")
);
const activeCategories = categoryRoutes(categories, articles);

await mkdir(dist, { recursive: true });
await cp(resolve(out, "learn"), resolve(dist, "learn"), {
  recursive: true,
  force: true,
});
// Static catalog emission and immutable asset promotion are fail-closed.
const templates = publishedTemplates();
if(templates.length)validateTemplateProof(templates,JSON.parse(await readFile(resolve(root,"content/templates/validation-proof.json"),"utf8")),root);
if (Object.keys(templateManifest.entries).length !== templates.length)
  throw Error("Invalid or unverified public template manifest entry.");
for (const t of templates) {
  const candidate=publicTemplateCandidates.find(c=>c.slug===t.slug);
  if(Object.keys(templateManifest.entries[t.slug].variants).length!==Object.keys(t.variants).length)throw Error("Invalid or failed template format: "+t.slug);
  const sourceSha=createHash("sha256").update(JSON.stringify(candidate)).digest("hex");
  if(sourceSha!==t.candidateSha256)throw Error("Template source changed after verification: "+t.slug);
  for(const asset of [...t.preview,...Object.values(t.variants).filter(Boolean)]) {
    const file=resolve(root,"content/templates/assets",asset.url.replace(/^\/template-assets\//u,""));
    const bytes=await readFile(file);
    if(bytes.length!==asset.bytes||createHash("sha256").update(bytes).digest("hex")!==asset.sha256)
      throw Error("Template artifact digest mismatch: "+asset.url);
    const target=resolve(dist,"."+asset.url);
    await mkdir(dirname(target),{recursive:true});await writeFile(target,bytes);
  }
}
// Historical links remain immutable and retrievable even when current manifests change.
for (const {asset,bytes} of historicalAssetBytes(root)) {
 const target=resolve(dist,"."+asset.url);
 if(existsSync(target)&&createHash("sha256").update(await readFile(target)).digest("hex")!==asset.sha256)throw Error("Conflicting historical template URL: "+asset.url);
 await mkdir(dirname(target),{recursive:true});await writeFile(target,bytes);
}
await cp(resolve(out,"templates"),resolve(dist,"templates"),{recursive:true,force:true});
if (existsSync(resolve(out, "_astro"))) {
  await cp(resolve(out, "_astro"), resolve(dist, "_astro"), {
    recursive: true,
    force: true,
  });
}

// Astro with trailingSlash: "always" emits /learn/404/index.html; also write dist/learn/404.html.
const nested404 = resolve(dist, "learn/404/index.html");
if (existsSync(nested404) && !existsSync(resolve(dist, "learn/404.html"))) {
  await cp(nested404, resolve(dist, "learn/404.html"));
}

// Generate dist/sitemap.xml (homepage + published Learn routes only).
const urls = [
  { loc: `${LEARN_ORIGIN}/` },
  { loc: `${LEARN_ORIGIN}/learn/` },
  ...(templates.length?[{loc:`${LEARN_ORIGIN}/templates/`},...templates.map(t=>({loc:`${LEARN_ORIGIN}/templates/${t.slug}/`}))]:[]),
  ...activeCategories.map((c) => ({
    loc: `${LEARN_ORIGIN}/learn/category/${c.slug}/`,
  })),
  ...articles.map((a) => ({
    loc: `${LEARN_ORIGIN}/learn/${a.slug}/`,
    lastmod: a.updatedDate || a.publishedDate,
  })),
];
const sitemapXml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls
  .map(
    (u) =>
      `  <url>\n    <loc>${escapeXml(u.loc)}</loc>${u.lastmod ? `\n    <lastmod>${escapeXml(u.lastmod)}</lastmod>` : ""}\n  </url>`
  )
  .join("\n")}
</urlset>
`;
await writeFile(resolve(dist, "sitemap.xml"), sitemapXml);

// Generate dist/learn/rss.xml (published Learn articles only).
const rssItems = articles
  .map((a) => {
    const link = `${LEARN_ORIGIN}/learn/${a.slug}/`;
    const pubDate = new Date(a.publishedDate + "T00:00:00Z").toUTCString();
    return `    <item>
      <title>${escapeXml(a.title)}</title>
      <link>${escapeXml(link)}</link>
      <guid isPermaLink="true">${escapeXml(link)}</guid>
      <pubDate>${escapeXml(pubDate)}</pubDate>
      <description>${escapeXml(a.description)}</description>
    </item>`;
  })
  .join("\n");
const rssXml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>Resume AI Learn</title>
    <link>${LEARN_ORIGIN}/learn/</link>
    <description>Practical resume guides, before-and-after examples, and editable synthetic drafts from Resume AI.</description>
    <language>en-us</language>
    <atom:link href="${LEARN_ORIGIN}/learn/rss.xml" rel="self" type="application/rss+xml" />
${rssItems}
  </channel>
</rss>
`;
await writeFile(resolve(dist, "learn/rss.xml"), rssXml);

// Generate dist/llms.txt keeping public/llms.txt intact (for server/llms.test.mjs).
const baseLlms = await readFile(resolve(root, "public/llms.txt"), "utf8");
const learnLinks = [
  `- [Resume AI Learn](${LEARN_ORIGIN}/learn/): Free resume guides, checklists, and editable synthetic examples.`,
  ...articles.map(
    (a) => `- [${a.title}](${LEARN_ORIGIN}/learn/${a.slug}/): ${a.description}`
  ),
].join("\n");
const templateSection = templates.length ? [
  "## Free resume templates",
  "",
  `- [Template library](${LEARN_ORIGIN}/templates/): Preview, edit, and download verified fictional resume templates.`,
  ...templates.map(t => `- [${t.title}](${LEARN_ORIGIN}/templates/${t.slug}/): ${t.description}`),
  "", "",
].join("\n") : "";
const learnSection = `## Learn guides\n\n${learnLinks}\n\n` + templateSection;
const mergedLlms = baseLlms.includes("## Agent connection")
  ? baseLlms.replace("## Agent connection", learnSection + "## Agent connection")
  : baseLlms.trimEnd() + "\n\n" + learnSection;
await writeFile(resolve(dist, "llms.txt"), mergedLlms);

// Ensure preview builds emit X-Robots-Tag: noindex, nofollow on all static responses.
if (shouldNoindex()) {
  const headersPath = resolve(dist, "_headers");
  const current = existsSync(headersPath) ? await readFile(headersPath, "utf8") : "";
  if (!current.includes("X-Robots-Tag")) {
    await writeFile(headersPath, current.trimEnd() + "\n\n" + noindexHeaders);
  }
}

console.log(
  `Merged Learn into dist/ (${articles.length} articles, ${activeCategories.length} categories, sitemap, RSS, llms.txt)`
);
