import { builtinPreset } from "./template-library.ts";
const part = "[A-Za-z0-9_-]{1,128}";
const editorPath = new RegExp("^/resumes/(" + part + ")$");
const revisionPath = new RegExp("^/resumes/(" + part + ")/revisions/([1-9][0-9]{0,14})$");
const publicPath = /^\/r\/([a-z0-9-]{1,60})$/u;
const id = new RegExp("^" + part + "$");
export type Page = "Resumes" | "Editor" | "Templates" | "Knowledge base" | "Agent access";
export type SiteRoute =
  | { kind: "workspace"; page: Page; draft?: string; create?: boolean; sample?: string; template?: string; preset?: string; from?: string; templateScope?: "explore" }
  | { kind: "revision"; draft: string; revision: number }
  | ({ kind: "public"; slug: string } & PublicRevisionGuard)
  | { kind: "authorize" }
  | { kind: "missing" };

export type PublicRevisionGuard = { revision?: number; draftId?: string };

/** Optional exact-publication guard. Plain public links keep their existing
 * current-publication semantics. Malformed or ambiguous pins fail closed. */
export function publicRevisionGuard(query: URLSearchParams): PublicRevisionGuard | null {
  const revisions = query.getAll("revision");
  if (!revisions.length) return {};
  const drafts = query.getAll("draft");
  if (revisions.length !== 1 || !/^[1-9][0-9]{0,14}$/u.test(revisions[0]) ||
      drafts.length > 1 || (drafts.length === 1 && !id.test(drafts[0]))) return null;
  return {
    revision: Number(revisions[0]),
    ...(drafts.length === 1 && { draftId: drafts[0] }),
  };
}

/** Compare against the LIVE publication, never a private or old revision lookup. */
export function publicRevisionMatches(guard: PublicRevisionGuard, publication: { id?: unknown; revision?: unknown }): boolean {
  return (guard.revision === undefined || publication.revision === guard.revision) &&
    (guard.draftId === undefined || publication.id === guard.draftId);
}

export function publicRevisionQuery(revision?: number, draftId?: string): string {
  if (revision === undefined) return "";
  const params = new URLSearchParams({ revision: String(revision) });
  if (draftId) params.set("draft", draftId);
  return "?" + params.toString();
}

export function siteRoute(url: Pick<URL, "pathname" | "search">): SiteRoute {
  const pathname = url.pathname === "/" ? "/" : url.pathname.replace(/\/$/u, "");
  const reader = publicPath.exec(pathname);
  if (reader) {
    const guard = publicRevisionGuard(new URLSearchParams(url.search));
    return guard ? { kind: "public", slug: reader[1], ...guard } : { kind: "missing" };
  }
  if (pathname === "/authorize") return { kind: "authorize" };
  const revision = revisionPath.exec(pathname);
  if (revision) return { kind: "revision", draft: revision[1], revision: Number(revision[2]) };
  if (pathname === "/resumes/new") {
    const query = new URLSearchParams(url.search);
    const sampleSlug = query.get("sample");
    const fromSlug = query.get("from");
    const templateSlug = query.get("template");
    const presetId = query.get("preset");
    const selectionCount = ["sample", "template", "preset"].reduce((sum, key) => sum + query.getAll(key).length, 0);
    const slugOk = (v: string | null): v is string => !!v && /^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(v);
    return {
      kind: "workspace",
      page: "Resumes",
      create: true,
      ...(selectionCount === 1 && slugOk(sampleSlug) ? { sample: sampleSlug } : {}),
      ...(selectionCount === 1 && slugOk(templateSlug) ? { template: templateSlug } : {}),
      ...(selectionCount === 1 && presetId && builtinPreset(presetId) ? { preset: presetId } : {}),
      ...(slugOk(fromSlug) ? { from: fromSlug } : {}),
    };
  }
  // In-app history route only; public template paths are served by the static router first.
  if (pathname === "/templates") return { kind: "workspace", page: "Templates", templateScope: "explore" };
  if (pathname === "/resumes/templates") return { kind: "workspace", page: "Templates" };
  const editor = editorPath.exec(pathname);
  if (editor) return { kind: "workspace", page: "Editor", draft: editor[1] };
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
  if (page === "Templates") return "/resumes/templates";
  if (page === "Knowledge base") return "/knowledge";
  if (page === "Agent access") return "/connect";
  return "/";
}
