import type { SiteRoute } from "../web/routes.ts";

/** Canonical public product origin (production). */
export const PRODUCT_ORIGIN = "https://resumes.ikr.one";

export const HOMEPAGE_TITLE = "Resume AI · Online resume builder by ikr.one";
export const HOMEPAGE_DESCRIPTION =
  "Import a PDF or LaTeX resume, edit it with a live preview and download a PDF without an account. Sign in to save versions or connect your own AI.";
export const HOMEPAGE_IMAGE = `${PRODUCT_ORIGIN}/og.png`;
export const HOMEPAGE_IMAGE_ALT =
  "Resume AI editor previewing a complete fictional staff engineer resume with experience, skills, education, and projects";
export const HOMEPAGE_LOGO = `${PRODUCT_ORIGIN}/icon-512.png`;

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

function stripManagedSeo(html: string): string {
  return html
    .replace(/\s*<meta\s+name="description"[^>]*>/giu, "")
    .replace(/\s*<meta\s+name="robots"[^>]*>/giu, "")
    .replace(/\s*<link\s+rel="canonical"[^>]*>/giu, "")
    .replace(/\s*<meta\s+property="og:[^"]+"[^>]*>/giu, "")
    .replace(/\s*<meta\s+name="twitter:[^"]+"[^>]*>/giu, "")
    .replace(/\s*<script\s+type="application\/ld\+json">[\s\S]*?<\/script>/giu, "");
}

function homepageJsonLd(): string {
  return JSON.stringify({
    "@context": "https://schema.org",
    "@type": "WebApplication",
    name: "Resume AI",
    url: `${PRODUCT_ORIGIN}/`,
    description: HOMEPAGE_DESCRIPTION,
    applicationCategory: "BusinessApplication",
    operatingSystem: "Any",
    image: HOMEPAGE_IMAGE,
    logo: HOMEPAGE_LOGO,
    creator: {
      "@type": "Person",
      name: "Imon Kalyan Roy",
      url: "https://ikr.one/",
    },
  });
}

export function applyDocumentSeo(template: string, seo: PageSeo): string {
  let html = stripManagedSeo(template)
    .replace(/<title>[^<]*<\/title>/u, () => `<title>${escape(seo.documentTitle)}</title>`);
  const metaBlock: string[] = [];
  if (seo.description) {
    metaBlock.push(`<meta name="description" content="${escape(seo.description)}">`);
  }
  if (seo.canonical) {
    metaBlock.push(`<link rel="canonical" href="${escape(seo.canonical)}">`);
  }
  metaBlock.push(`<meta name="robots" content="${seo.noindex ? "noindex, nofollow" : "index, follow"}">`);
  if (seo.openGraph && seo.description && seo.canonical) {
    metaBlock.push(`<meta property="og:title" content="${escape(seo.documentTitle)}">`);
    metaBlock.push(`<meta property="og:description" content="${escape(seo.description)}">`);
    metaBlock.push(`<meta property="og:url" content="${escape(seo.canonical)}">`);
    metaBlock.push('<meta property="og:type" content="website">');
    metaBlock.push('<meta property="og:site_name" content="Resume AI">');
    metaBlock.push(`<meta property="og:image" content="${escape(HOMEPAGE_IMAGE)}">`);
    metaBlock.push('<meta property="og:image:width" content="1200">');
    metaBlock.push('<meta property="og:image:height" content="630">');
    metaBlock.push(`<meta property="og:image:alt" content="${escape(HOMEPAGE_IMAGE_ALT)}">`);
    metaBlock.push('<meta property="og:locale" content="en_US">');
    metaBlock.push('<meta name="twitter:card" content="summary_large_image">');
    metaBlock.push(`<meta name="twitter:title" content="${escape(seo.documentTitle)}">`);
    metaBlock.push(`<meta name="twitter:description" content="${escape(seo.description)}">`);
    metaBlock.push(`<meta name="twitter:image" content="${escape(HOMEPAGE_IMAGE)}">`);
    metaBlock.push(`<meta name="twitter:image:alt" content="${escape(HOMEPAGE_IMAGE_ALT)}">`);
    metaBlock.push(`<script type="application/ld+json">${homepageJsonLd()}</script>`);
  }
  const injection = metaBlock.join("\n  ") + "\n";
  if (/<\/head>/iu.test(html)) {
    return html.replace(/<\/head>/iu, `  ${injection}</head>`);
  }
  return html.replace(/<title>[^<]*<\/title>/iu, (titleTag) => titleTag + "\n  " + injection.trimEnd());
}
