import { marketplace, setupPrompt } from "./setup.ts";
type Scope = "read" | "write" | "publish" | "selection";

interface SkillEntry {
  name: string;
  version: string;
  path: `skills/${string}/SKILL.md`;
  title: string;
  scopes: Scope[];
  optionalScopes?: Scope[];
  tools: string[];
}

const entries: SkillEntry[] = [
  {
    name: "resume-ai",
    version: "1.3.0",
    path: "skills/resume-ai/SKILL.md",
    title: "Review, tailor and share Resume AI drafts",
    scopes: ["read"],
    optionalScopes: ["write", "publish"],
    tools: ["account_identity", "block_get", "block_propose", "draft_fork", "draft_compare", "resume_preview", "export_latex_zip", "export_docx"],
  },
  {
    name: "resume-ai-import",
    version: "1.5.0",
    path: "skills/resume-ai-import/SKILL.md",
    title: "Import a resume while preserving hierarchy and formatting",
    scopes: ["read", "write"],
    tools: ["workspace", "font_catalog", "import_stage", "draft_save", "draft_verify", "resume_preview"],
  },
];
export function skillRegistry(origin: string | URL) {
  return {
    schemaVersion: 1,
    marketplace, setupPrompt,
    setupUrl: "https://ikr.one/skills/resume-ai/",
    repository: "https://github.com/unownone/resume-ai",
    connection: { url: new URL("/mcp", origin).href, transport: "streamable-http",
      authorization: "OAuth authorization code with S256 PKCE" },
    skills: structuredClone(entries),
  };
}
