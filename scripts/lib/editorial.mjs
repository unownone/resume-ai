// Adapted from unownone/portfolio/src/lib/editorial.mjs for Resume AI Learn.
import { readFileSync } from "node:fs";

export const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const escapeHtml = (value) =>
  String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

export const escapeXml = escapeHtml;

export function checkedDate(value, label) {
  if (!value) return null;
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    Number.isNaN(Date.parse(value)) ||
    new Date(value).toISOString().slice(0, 10) !== value
  ) {
    throw Error("Invalid " + label + ": " + value);
  }
  return value;
}

export function formatDate(date) {
  return date
    ? new Intl.DateTimeFormat("en-GB", {
        dateStyle: "medium",
        timeZone: "UTC",
      }).format(new Date(date + "T00:00:00Z"))
    : null;
}

export function safeLocalAsset(file) {
  if (
    typeof file !== "string" ||
    !/^(?:learn-media\/)[A-Za-z0-9_-]+\.(?:png|jpe?g|webp)$/i.test(file)
  ) {
    throw Error("Invalid local Learn image path: " + file);
  }
  return file;
}

export function imageMimeType(file) {
  if (/\.png$/i.test(file)) return "image/png";
  if (/\.webp$/i.test(file)) return "image/webp";
  return "image/jpeg";
}

export function assetInfo(file, alt, caption = "", read = readFileSync) {
  safeLocalAsset(file);
  if (!alt?.trim()) throw Error("Image alt text required: " + file);
  const b = read("public/" + file);
  let width;
  let height;
  if (
    b.length >= 24 &&
    b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  ) {
    width = b.readUInt32BE(16);
    height = b.readUInt32BE(20);
  } else if (
    b.length >= 30 &&
    b.toString("ascii", 0, 4) === "RIFF" &&
    b.toString("ascii", 8, 12) === "WEBP"
  ) {
    const kind = b.toString("ascii", 12, 16);
    if (kind === "VP8X") {
      width = 1 + b.readUIntLE(24, 3);
      height = 1 + b.readUIntLE(27, 3);
    } else if (kind === "VP8 " && b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a) {
      width = b.readUInt16LE(26) & 0x3fff;
      height = b.readUInt16LE(28) & 0x3fff;
    } else if (kind === "VP8L" && b[20] === 0x2f) {
      const n = b.readUInt32LE(21);
      width = 1 + (n & 0x3fff);
      height = 1 + ((n >>> 14) & 0x3fff);
    }
  } else if (b.length > 4 && b[0] === 255 && b[1] === 216) {
    let i = 2;
    while (i + 3 < b.length) {
      if (b[i++] !== 255) break;
      while (b[i] === 255) i++;
      const marker = b[i++];
      if (marker === 0xd9 || marker === 0xda) break;
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      const size = b.readUInt16BE(i);
      if (size < 2 || i + size > b.length) break;
      if (
        [0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(
          marker
        ) &&
        size >= 8
      ) {
        height = b.readUInt16BE(i + 3);
        width = b.readUInt16BE(i + 5);
        break;
      }
      i += size;
    }
  }
  if (!width || !height || width > 12000 || height > 12000) {
    throw Error("Unsupported image dimensions: " + file);
  }
  return {
    file,
    src: "/" + file,
    type: imageMimeType(file),
    alt: alt.trim(),
    caption: caption?.trim() || "",
    width,
    height,
  };
}

export function safeHref(value) {
  if (
    typeof value !== "string" ||
    /[\s\\\u0000-\u001f]/.test(value) ||
    value.startsWith("//")
  ) {
    throw Error("Unsafe link: " + value);
  }
  if (value.startsWith("#")) {
    if (!/^#[a-z0-9-]+$/.test(value)) throw Error("Invalid anchor: " + value);
    return value;
  }
  if (value.startsWith("/")) {
    if (value.includes("..") || /%2f|%5c|%2e/i.test(value)) {
      throw Error("Invalid internal link: " + value);
    }
    return value;
  }
  const parsed = new URL(value);
  if (parsed.protocol !== "https:") {
    throw Error("Only HTTPS public links are supported: " + value);
  }
  return value;
}

export function headingId(value, used = new Set()) {
  const root =
    value
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "section";
  let id = root;
  let n = 2;
  while (used.has(id)) id = root + "-" + n++;
  used.add(id);
  return id;
}

export function readingTime(text) {
  return Math.max(
    1,
    Math.ceil(String(text).trim().split(/\s+/).filter(Boolean).length / 220)
  );
}

export function sortArticles(articles) {
  return [...articles].sort(
    (a, b) =>
      (b.publishedDate || "").localeCompare(a.publishedDate || "") ||
      a.order - b.order ||
      a.slug.localeCompare(b.slug)
  );
}

export function relatedArticles(article, articles) {
  const bySlug = new Map(articles.map((a) => [a.slug, a]));
  if (Array.isArray(article.relatedSlugs) && article.relatedSlugs.length) {
    return article.relatedSlugs
      .map((s) => bySlug.get(s))
      .filter((a) => a && a.slug !== article.slug)
      .slice(0, 3);
  }
  const tags = new Set((article.tags || []).map((x) => x.toLowerCase()));
  return articles
    .filter((x) => x.slug !== article.slug)
    .map((x) => ({
      article: x,
      score:
        (x.category === article.category ? 2 : 0) +
        (x.tags || []).filter((t) => tags.has(t.toLowerCase())).length,
    }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.article.slug.localeCompare(b.article.slug))
    .slice(0, 3)
    .map((x) => x.article);
}

export function articleDates(article, today = new Date().toISOString().slice(0, 10)) {
  const publishedDate = checkedDate(article.publishedDate, "publication date");
  const updatedDate = checkedDate(article.updatedDate, "updated date");
  if (!publishedDate) {
    throw Error("Published articles require a publication date: " + article.slug);
  }
  if (publishedDate > today || (updatedDate && (updatedDate > today || updatedDate < publishedDate))) {
    throw Error("Invalid article chronology: " + article.slug);
  }
  return { publishedDate, updatedDate };
}

export function checkedTags(tags = []) {
  const seen = new Set();
  return tags.map((tag) => {
    const v = tag.trim();
    if (!v || v.length > 48 || v.startsWith("#") || seen.has(v.toLowerCase())) {
      throw Error("Invalid or duplicate tag: " + tag);
    }
    seen.add(v.toLowerCase());
    return v;
  });
}

export function categoryRoutes(categories, articles) {
  return categories.filter((c) => articles.some((a) => a.category === c.slug));
}
