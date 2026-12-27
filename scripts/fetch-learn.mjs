import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import {
  articleDates,
  assetInfo,
  checkedTags,
  readingTime,
  safeHref,
  slugPattern,
  sortArticles,
} from "./lib/editorial.mjs";
import { compileMarkdown } from "./lib/markdown.mjs";
import { assertCleanProse } from "./lib/anti-slop.mjs";

const root = process.cwd();
const contentRoot = resolve(root, "content/learn");

async function readCollection(name) {
  const dir = resolve(contentRoot, name);
  if (!existsSync(dir)) return [];
  const files = (await readdir(dir)).filter((f) => f.endsWith(".json")).sort();
  return Promise.all(
    files.map(async (file) => {
      const slug = file.slice(0, -5);
      const entry = JSON.parse(await readFile(resolve(dir, file), "utf8"));
      return { slug, entry };
    })
  );
}

const isRecord = (v) => typeof v === "object" && v !== null && !Array.isArray(v);

function validateSample(slug, entry) {
  if (!slugPattern.test(slug)) throw Error("Invalid sample slug: " + slug);
  if (!entry.roleLabel?.trim() || !entry.draftName?.trim() || !entry.description?.trim()) {
    throw Error("Sample missing required metadata: " + slug);
  }
  if (!entry.provenance?.trim() || !entry.rights?.trim()) {
    throw Error("Sample missing provenance or rights: " + slug);
  }
  const design =
    typeof entry.designJson === "string" ? JSON.parse(entry.designJson) : entry.design;
  const children =
    typeof entry.childrenJson === "string" ? JSON.parse(entry.childrenJson) : entry.children;
  if (!isRecord(design) || typeof design.font !== "string" || typeof design.paper !== "string") {
    throw Error("Invalid ResumeDesign in sample: " + slug);
  }
  if (!Array.isArray(children) || !children.length) {
    throw Error("Invalid ResumeNode[] children in sample: " + slug);
  }
  return {
    slug,
    title: entry.title || entry.roleLabel,
    status: entry.status,
    roleLabel: entry.roleLabel.trim(),
    careerStage: entry.careerStage?.trim() || "",
    draftName: entry.draftName.trim(),
    description: entry.description.trim(),
    provenance: entry.provenance.trim(),
    rights: entry.rights.trim(),
    design,
    children,
  };
}

const [rawCategories, rawSamples, rawArticles] = await Promise.all([
  readCollection("categories"),
  readCollection("samples"),
  readCollection("articles"),
]);

const categorySlugs = new Set();
const categories = rawCategories
  .map(({ slug, entry }) => {
    if (
      !slugPattern.test(slug) ||
      categorySlugs.has(slug) ||
      !entry.name?.trim() ||
      !entry.description?.trim() ||
      !Number.isInteger(entry.order)
    ) {
      throw Error("Invalid category: " + slug);
    }
    categorySlugs.add(slug);
    return {
      slug,
      name: entry.name.trim(),
      description: entry.description.trim(),
      order: entry.order,
    };
  })
  .sort((a, b) => a.order - b.order || a.slug.localeCompare(b.slug));

const sampleSlugs = new Set();
const samples = [];
for (const { slug, entry } of rawSamples) {
  if (sampleSlugs.has(slug)) throw Error("Duplicate sample slug: " + slug);
  sampleSlugs.add(slug);
  if (entry.status !== "published") continue;
  samples.push(validateSample(slug, entry));
}
const publishedSampleMap = Object.fromEntries(samples.map((s) => [s.slug, s]));

const articleSlugs = new Set();
const articles = [];
for (const { slug, entry } of rawArticles) {
  if (!slugPattern.test(slug) || articleSlugs.has(slug)) {
    throw Error("Invalid or duplicate article slug: " + slug);
  }
  articleSlugs.add(slug);
  if (entry.status !== "published") continue;

  if (
    !entry.title?.trim() ||
    !entry.description?.trim() ||
    !Number.isInteger(entry.order) ||
    entry.order < 0 ||
    !categories.some((c) => c.slug === entry.category)
  ) {
    throw Error("Invalid published article: " + slug);
  }
  if (entry.sampleSlug && !publishedSampleMap[entry.sampleSlug]) {
    throw Error(
      `Published article ${slug} references unpublished or missing sample: ${entry.sampleSlug}`
    );
  }
  const dates = articleDates({ ...entry, slug });
  const tags = checkedTags(entry.tags || []);
  const markdown = compileMarkdown(entry.markdown || "");
  if (!entry.coverFile) {
    throw Error("Published article requires coverFile: " + slug);
  }
  const cover = assetInfo(entry.coverFile, entry.coverAlt, entry.coverCaption);
  const sources = (entry.sources || []).map((src) => {
    if (!src.title?.trim() || !src.url?.trim()) {
      throw Error("Invalid source entry in article: " + slug);
    }
    const url = safeHref(src.url);
    if (!url.startsWith("https://")) {
      throw Error("Source URL must be HTTPS in article: " + slug);
    }
    return {
      title: src.title.trim(),
      url,
      ...(src.accessedDate ? { accessedDate: src.accessedDate } : {}),
    };
  });
  const ctaHref = entry.ctaHref
    ? safeHref(entry.ctaHref)
    : entry.sampleSlug
      ? `/resumes/new?sample=${entry.sampleSlug}&from=${slug}`
      : null;

  assertCleanProse({
    slug,
    title: entry.title,
    description: entry.description,
    seoTitle: entry.seoTitle,
    seoDescription: entry.seoDescription,
    markdown: entry.markdown,
  });

  articles.push({
    slug,
    title: entry.title.trim(),
    status: "published",
    order: entry.order,
    featured: entry.featured === true,
    readingPathStep:
      Number.isInteger(entry.readingPathStep) && entry.readingPathStep > 0
        ? entry.readingPathStep
        : null,
    category: entry.category,
    tags,
    authorName: entry.authorName?.trim() || "Imon Kalyan Roy",
    authorUrl: entry.authorUrl ? safeHref(entry.authorUrl) : "https://ikr.one/",
    description: entry.description.trim(),
    seoTitle: entry.seoTitle?.trim() || undefined,
    seoDescription: entry.seoDescription?.trim() || undefined,
    ...dates,
    cover,
    sampleSlug: entry.sampleSlug || null,
    ctaLabel:
      entry.ctaLabel?.trim() ||
      (entry.sampleSlug ? "Open example in editor" : "Try Resume AI"),
    ctaHref,
    relatedSlugs: Array.isArray(entry.relatedSlugs) ? entry.relatedSlugs : [],
    sources,
    markdown,
    readingMinutes: readingTime(markdown.text),
    headings: markdown.headings,
  });
}

if (!articles.length) {
  throw Error("No published Learn articles found");
}
if (articles.filter((a) => a.featured).length > 1) {
  throw Error("Only one published featured Learn article is allowed");
}

await mkdir(resolve(root, ".generated"), { recursive: true });
await writeFile(
  resolve(root, ".generated/learn.json"),
  JSON.stringify({ articles: sortArticles(articles), categories, samples }, null, 2)
);
await writeFile(
  resolve(root, ".generated/learn-samples.json"),
  JSON.stringify(publishedSampleMap, null, 2)
);

console.log(
  `Prepared ${articles.length} published Learn article(s), ${samples.length} published sample(s), ${categories.length} categories`
);
