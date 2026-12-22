import type { SiteRoute } from "../web/routes.ts";

/** Canonical public product origin (production). */
export const PRODUCT_ORIGIN = "https://resumes.ikr.one";

export const HOMEPAGE_TITLE = "Resume AI · Create and export a resume";
export const HOMEPAGE_DESCRIPTION =
  "Resume AI is a resume builder that lets you create and export a resume without an account.";

export type PageSeo = {
  documentTitle: string;
  description?: string;
  canonical?: string;
  noindex: boolean;
  openGraph?: boolean;
};

export function isPublicHomepage(route: SiteRoute): boolean {
  return route.kind === "workspace" && route.page === "Resumes" && !route.create && !route.draft;
}

export function seoForRoute(route: SiteRoute, httpStatus: number): PageSeo {
  if (httpStatus === 404) {
    const documentTitle =
      route.kind === "public" ? "Resume not found · Resume AI" : "Page not found · Resume AI";
    return { documentTitle, noindex: true };
  }
  if (route.kind === "public") {
    return { documentTitle: "Published resume · Resume AI", noindex: true };
  }
  if (route.kind === "authorize" || route.kind === "revision") {
    const label = route.kind === "authorize" ? "Connect to Resume AI" : "Private resume revision";
    return { documentTitle: `${label} · Resume AI`, noindex: true };
  }
  if (route.kind === "workspace") {
    if (isPublicHomepage(route)) {
      return {
        documentTitle: HOMEPAGE_TITLE,
        description: HOMEPAGE_DESCRIPTION,
        canonical: `${PRODUCT_ORIGIN}/`,
        noindex: false,
        openGraph: true,
      };
    }
    const short =
      route.page === "Resumes" ? "Your resumes"
        : route.page === "Editor" ? "Resume editor"
          : route.page;
    return { documentTitle: `${short} · Resume AI`, noindex: true };
  }
  return { documentTitle: "Page not found · Resume AI", noindex: true };
}

const escaping: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};
const escape = (value: string) => value.replace(/[&<>"']/gu, (char) => escaping[char]);

export function applyDocumentSeo(template: string, seo: PageSeo): string {
  let html = template.replace(/<title>[^<]*<\/title>/u, () => `<title>${escape(seo.documentTitle)}</title>`);
  const metaBlock: string[] = [];
  if (seo.description) {
    metaBlock.push(`<meta name="description" content="${escape(seo.description)}">`);
  }
  if (seo.canonical) {
    metaBlock.push(`<link rel="canonical" href="${escape(seo.canonical)}">`);
  }
  if (seo.noindex) {
    metaBlock.push('<meta name="robots" content="noindex, nofollow">');
  }
  if (seo.openGraph && seo.description && seo.canonical) {
    metaBlock.push(`<meta property="og:title" content="${escape(seo.documentTitle)}">`);
    metaBlock.push(`<meta property="og:description" content="${escape(seo.description)}">`);
    metaBlock.push(`<meta property="og:url" content="${escape(seo.canonical)}">`);
    metaBlock.push('<meta property="og:type" content="website">');
  }
  if (metaBlock.length === 0) return html;
  const injection = metaBlock.join("\n  ") + "\n";
  if (/<\/head>/iu.test(html)) {
    return html.replace(/<\/head>/iu, `  ${injection}</head>`);
  }
  return html.replace(/<title>[^<]*<\/title>/iu, (titleTag) => titleTag + "\n  " + injection.trimEnd());
}