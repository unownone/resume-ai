const part = "[A-Za-z0-9_-]{1,128}";
const editorPath = new RegExp("^/resumes/(" + part + ")$");
const revisionPath = new RegExp("^/resumes/(" + part + ")/revisions/([1-9][0-9]{0,14})$");
const publicPath = /^\/r\/([a-z0-9-]{1,60})$/u;
const id = new RegExp("^" + part + "$");
export type Page = "Resumes" | "Editor" | "Templates" | "Knowledge base" | "Agent access";
export type SiteRoute =
  | { kind: "workspace"; page: Page; draft?: string; create?: boolean }
  | { kind: "revision"; draft: string; revision: number }
  | { kind: "public"; slug: string }
  | { kind: "authorize" }
  | { kind: "missing" };

export function siteRoute(url: Pick<URL, "pathname" | "search">): SiteRoute {
  const pathname = url.pathname === "/" ? "/" : url.pathname.replace(/\/$/u, "");
  const reader = publicPath.exec(pathname);
  if (reader) return { kind: "public", slug: reader[1] };
  if (pathname === "/authorize") return { kind: "authorize" };
  const revision = revisionPath.exec(pathname);
  if (revision) return { kind: "revision", draft: revision[1], revision: Number(revision[2]) };
  if (pathname === "/resumes/new") return { kind: "workspace", page: "Resumes", create: true };
  const editor = editorPath.exec(pathname);
  if (editor) return { kind: "workspace", page: "Editor", draft: editor[1] };
  if (pathname === "/templates") return { kind: "workspace", page: "Templates" };
  if (pathname === "/knowledge") return { kind: "workspace", page: "Knowledge base" };
  if (pathname === "/connect") return { kind: "workspace", page: "Agent access" };
  if (pathname === "/" || pathname === "/resumes") {
    const query = new URLSearchParams(url.search);
    const draft = query.get("draft");
    const rev = query.get("revision");
    if (draft && id.test(draft)) {
      if (rev && /^[1-9][0-9]{0,14}$/u.test(rev)) return { kind: "revision", draft, revision: Number(rev) };
      return { kind: "workspace", page: "Editor", draft };
    }
    return { kind: "workspace", page: "Resumes" };
  }
  return { kind: "missing" };
}

export function workspacePath(page: Page, draft?: string): string {
  if (page === "Editor" && draft && id.test(draft)) return "/resumes/" + draft;
  if (page === "Templates") return "/templates";
  if (page === "Knowledge base") return "/knowledge";
  if (page === "Agent access") return "/connect";
  return "/";
}
