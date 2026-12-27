import { escapeHtml } from "./editorial.mjs";
import { shouldNoindex } from "./site-indexing.mjs";

export const LEARN_ORIGIN = "https://resumes.ikr.one";
export const DEFAULT_AUTHOR = "Imon Kalyan Roy";
export const DEFAULT_AUTHOR_URL = "https://ikr.one/";
export const TWITTER_HANDLE = "@unown1ne";

export function personNode(name = DEFAULT_AUTHOR, url = DEFAULT_AUTHOR_URL) {
  return {
    "@type": "Person",
    name,
    url,
  };
}

export function breadcrumbNode(items) {
  return {
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: item.name,
      item: item.url,
    })),
  };
}

export function learnMetadataTags({
  title,
  description,
  url,
  image,
  imageAlt,
  imageWidth,
  imageHeight,
  imageType,
  ogType = "website",
  robots,
  publishedDate,
  modifiedDate,
  authorName = DEFAULT_AUTHOR,
  schema,
}) {
  const robotsContent =
    robots ?? (shouldNoindex() ? "noindex, nofollow" : "index, follow, max-image-preview:large");
  const imageTags = image
    ? `
  <meta property="og:image" content="${escapeHtml(image)}">
  <meta property="og:image:alt" content="${escapeHtml(imageAlt || title)}">
  ${imageWidth ? `<meta property="og:image:width" content="${imageWidth}">` : ""}
  ${imageHeight ? `<meta property="og:image:height" content="${imageHeight}">` : ""}
  ${imageType ? `<meta property="og:image:type" content="${escapeHtml(imageType)}">` : ""}
  <meta name="twitter:image" content="${escapeHtml(image)}">
  <meta name="twitter:image:alt" content="${escapeHtml(imageAlt || title)}">`
    : "";

  return `<meta name="robots" content="${escapeHtml(robotsContent)}">
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(description)}">
  ${url ? `<link rel="canonical" href="${escapeHtml(url)}">` : ""}
  <link rel="alternate" type="application/rss+xml" title="Resume AI Learn" href="/learn/rss.xml">
  <meta name="author" content="${escapeHtml(authorName)}">
  <meta name="theme-color" content="#184de7">
  <meta property="og:site_name" content="Resume AI Learn">
  <meta property="og:locale" content="en_US">
  <meta property="og:title" content="${escapeHtml(title)}">
  <meta property="og:description" content="${escapeHtml(description)}">
  ${url ? `<meta property="og:url" content="${escapeHtml(url)}">` : ""}
  <meta property="og:type" content="${escapeHtml(ogType)}">
  ${publishedDate ? `<meta property="article:published_time" content="${escapeHtml(publishedDate)}">` : ""}
  ${modifiedDate ? `<meta property="article:modified_time" content="${escapeHtml(modifiedDate)}">` : ""}
  <meta name="twitter:card" content="${image ? "summary_large_image" : "summary"}">
  <meta name="twitter:site" content="${TWITTER_HANDLE}">
  <meta name="twitter:creator" content="${TWITTER_HANDLE}">
  <meta name="twitter:title" content="${escapeHtml(title)}">
  <meta name="twitter:description" content="${escapeHtml(description)}">${imageTags}
  ${schema ? `<script type="application/ld+json">${JSON.stringify(schema).replaceAll("<", "\\u003c")}</script>` : ""}`;
}
