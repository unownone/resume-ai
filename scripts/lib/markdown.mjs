// Adapted from unownone/portfolio/src/lib/markdown.mjs for Resume AI Learn.
import Markdoc from "@markdoc/markdoc";
import { assetInfo, escapeHtml, headingId, safeHref } from "./editorial.mjs";

const plain = (node) =>
  typeof node === "string"
    ? node
    : Array.isArray(node)
      ? node.map(plain).join("")
      : plain(node?.children || []);

const allowed = new Set([
  "article",
  "p",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "strong",
  "em",
  "s",
  "a",
  "img",
  "ul",
  "ol",
  "li",
  "blockquote",
  "pre",
  "code",
  "br",
  "table",
  "thead",
  "tbody",
  "tr",
  "th",
  "td",
]);

export function compileMarkdown(source, imageReader = assetInfo) {
  if (!source?.trim()) throw Error("Article body is empty");
  // Strict allowlist: no Markdoc directives, variables, functions, raw HTML, or HR dividers.
  const ast = Markdoc.parse(source);
  for (const node of ast.walk()) {
    if (
      node.type === "tag" ||
      node.type === "variable" ||
      node.type === "function" ||
      node.type === "html" ||
      node.annotations?.length
    ) {
      throw Error("Unsupported dynamic markup: " + node.type);
    }
    if (node.type === "heading" && node.attributes.level === 1) {
      throw Error("Use H2 or lower inside the article body");
    }
    if (node.type === "hr") {
      throw Error("Do not use horizontal rules (---) inside article bodies");
    }
  }
  const errors = Markdoc.validate(ast).filter((e) => e.error.level !== "warning");
  if (errors.length) {
    throw Error("Invalid markdown: " + errors.map((e) => e.error.message).join("; "));
  }
  const tree = Markdoc.transform(ast);
  const used = new Set();
  const headings = [];
  const images = [];

  function render(node) {
    if (node == null) return "";
    if (typeof node === "string" || typeof node === "number") return escapeHtml(node);
    if (Array.isArray(node)) return node.map(render).join("");
    const name = node.name;
    if (!allowed.has(name)) throw Error("Unsupported markdown output: " + name);
    const a = node.attributes || {};
    const children = node.children || [];
    if (name === "article") return render(children);
    if (name === "img") {
      const raw = String(a.src || "");
      if (!raw.startsWith("/") || raw.startsWith("//")) {
        throw Error("Markdown images must be local public assets: " + raw);
      }
      const im = imageReader(raw.slice(1), a.alt, a.title || "");
      images.push(im);
      return (
        '<figure><a href="' +
        escapeHtml(im.src) +
        '"><img loading="lazy" decoding="async" src="' +
        escapeHtml(im.src) +
        '" alt="' +
        escapeHtml(im.alt) +
        '" width="' +
        im.width +
        '" height="' +
        im.height +
        '"></a>' +
        (im.caption ? "<figcaption>" + escapeHtml(im.caption) + "</figcaption>" : "") +
        "</figure>"
      );
    }
    if (name === "p" && children.some((c) => c?.name === "img")) {
      if (children.length !== 1) throw Error("Put images on their own line");
      return render(children);
    }
    if (name === "a") {
      return '<a href="' + escapeHtml(safeHref(a.href)) + '">' + render(children) + "</a>";
    }
    if (/^h[2-6]$/.test(name)) {
      const title = plain(children);
      const id = headingId(title, used);
      headings.push({ id, title, level: Number(name[1]) });
      return "<" + name + ' id="' + id + '">' + render(children) + "</" + name + ">";
    }
    if (name === "pre") {
      const lang =
        typeof a["data-language"] === "string" && /^[a-z0-9_-]+$/i.test(a["data-language"])
          ? a["data-language"]
          : "";
      return (
        "<pre><code" +
        (lang ? ' class="language-' + escapeHtml(lang) + '"' : "") +
        ">" +
        render(children) +
        "</code></pre>"
      );
    }
    if (name === "ol" && Number.isInteger(a.start) && a.start > 0) {
      return '<ol start="' + a.start + '">' + render(children) + "</ol>";
    }
    if (name === "br") return "<br>";
    return "<" + name + ">" + render(children) + "</" + name + ">";
  }

  const html = render(tree);
  return {
    html,
    headings,
    images,
    text: Array.isArray(tree.children) ? tree.children.map(plain).join(" ") : plain(tree),
  };
}
