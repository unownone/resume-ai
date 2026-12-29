import { workspaceBootMarkup } from "../web/workspace-boot.ts";
import { publicRevisionMatches, siteRoute, type SiteRoute } from "../web/routes.ts";
import { richTextForNode, safeHref } from "../packages/domain/rich-text.ts";
import type { ResumeNode } from "../packages/domain/types.ts";
import { isRecord } from "./contracts.ts";
import { applyDocumentSeo, isPublicHomepage, seoForRoute } from "./seo.ts";

const escaping: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const escape = (value: string) => value.replace(/[&<>"']/gu, (char) => escaping[char]);

function printable(nodes: unknown[], depth = 0): string {
  if (depth >= 32) return "";
  return nodes.map((item) => {
    if (!isRecord(item) || item.hidden === true || item.visible === false) return "";
    const text = richTextForNode(item as Pick<ResumeNode, "text" | "richText">).map((run) => {
      let label = escape(run.text);
      if (run.bold) label = "<strong>" + label + "</strong>";
      if (run.italic) label = "<em>" + label + "</em>";
      if (run.underline) label = "<u>" + label + "</u>";
      if (run.strike) label = "<s>" + label + "</s>";
      const href = safeHref(run.href);
      return href ? '<a href="' + escape(href) + '">' + label + "</a>" : label;
    }).join("");
    const children = Array.isArray(item.children) ? printable(item.children, depth + 1) : "";
    if (item.type === "header") return `<header><h1>${text}</h1>${children}</header>`;
    if (item.type === "section") return `<section><h2>${text}</h2>${children}</section>`;
    if (item.type === "role" || item.type === "experience") return `<section><h3>${text}</h3>${children}</section>`;
    if (item.type === "list") return `<ul>${children}</ul>`;
    if (item.type === "bullet") return `<li>${text}${children}</li>`;
    return (text ? `<p>${text}</p>` : "") + children;
  }).join("");
}

export const VISITOR_CREDIT =
  '<p>Made with love by <a href="https://ikr.one/">ikr.one</a> · <a href="https://github.com/unownone">GitHub</a></p>'
  + '<p><a href="https://jobs.ikr.one/">jobOS</a> · <a href="https://resume.ikr.one/">Prosume</a> · <a href="https://hire-a-cat.com/">Hire a Cat</a></p>';

export function renderSitePage(template: string, route: SiteRoute, published?: unknown): { html: string; status: number } {
  let title = "Resume AI";
  let status = 200;
  let body = "";
  if (route.kind === "public") {
    if (!isRecord(published) || !Array.isArray(published.children) || !publicRevisionMatches(route, published)) {
      status = 404;
      title = "Resume not found";
      body = "<h1>Resume not found</h1><p>This link may have been removed or changed.</p>";
    } else {
      title = "Published resume";
      body = `<article aria-label="Published resume">${printable(published.children)}</article>
         <footer><p>Build your own at <a href="/">resumes.ikr.one</a></p>${VISITOR_CREDIT}</footer>`;
    }
  } else if (route.kind === "authorize" || route.kind === "revision") {
    title = route.kind === "authorize" ? "Connect to Resume AI" : "Private resume revision";
    body = `<h1>${title}</h1><p>Sign in to open this page.</p>`;
  } else if (route.kind === "workspace") {
    if (isPublicHomepage(route)) {
      title = "Resume AI";
      body = "<h1>Resume AI</h1>"
        + "<p>Create and export a resume without an account. Import PDF or LaTeX, edit with a live preview and download a PDF. Sign in to save or connect your own AI.</p>"
        + '<p><a href="/resumes/new">New draft</a> · <a href="/learn/">Resume guides</a> · <a href="/templates/">Free templates</a></p>'
        + '<footer data-nosnippet>' + VISITOR_CREDIT + '</footer>';
    } else {
      title = route.page === "Resumes" ? "Your resumes" : route.page === "Editor" ? "Resume editor" : route.page;
      body = `<h1>${title}</h1>` + (route.page === "Resumes" ?
        '<p>Create and export a resume without an account.</p><a href="/resumes/new">New draft</a>'
        : '<p>Opening Resume AI…</p><a href="/">Back to dashboard</a>');
    }
  } else {
    status = 404;
    title = "Page not found";
    body = '<h1>Page not found</h1><a href="/">Back to dashboard</a>';
  }
  const seo = seoForRoute(route, status);
  const html = applyDocumentSeo(template, seo)
    .replace(/<!-- route:start -->[\s\S]*?<!-- route:end -->/u,
      () => route.kind === "workspace"
        ? workspaceBootMarkup(route.page) + `<main class="route-shell workspace-static">${body}</main>`
        : `<main class="route-shell">${body}</main>`);
  return { status, html };
}

export async function sitePage(
  request: Request,
  template: () => Promise<string>,
  published: (slug: string) => Promise<unknown>,
): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD")
    return new Response(null, { status: 405, headers: { Allow: "GET, HEAD" } });
  const route = siteRoute(new URL(request.url));
  const output = renderSitePage(await template(), route, route.kind === "public" ? await published(route.slug) : undefined);
  const seo = seoForRoute(route, output.status);
  const headers: Record<string, string> = {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "frame-ancestors 'none'",
  };
  if (seo.noindex) headers["X-Robots-Tag"] = "noindex";
  return new Response(request.method === "HEAD" ? null : output.html, {
    status: output.status,
    headers,
  });
}