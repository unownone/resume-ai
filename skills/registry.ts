import { marketplace, setupPrompt } from "./setup.ts";
type Scope = "read" | "write" | "publish" | "selection" | "review";

interface SkillEntry {
  name: string;
  version: string;
  path: `skills/${string}/SKILL.md`;
  title: string;
  scopes: Scope[];
  optionalScopes?: Scope[];
  tools: string[];
  installUrl?: string;
  conditionalHostedReview?: {
    scopes: Scope[];
    tools: string[];
    availability: "gated-check-tools-list";
  };
}

const entries: SkillEntry[] = [
  {
    name: "resume-ai",
    version: "1.7.0",
    path: "skills/resume-ai/SKILL.md",
    title: "Review, tailor and share Resume AI drafts",
    scopes: ["read"],
    optionalScopes: ["write", "publish"],
    tools: [
      "account_identity",
      "knowledge_graph",
      "knowledge_search",
      "knowledge_match",
      "fact_save",
      "fact_verify",
      "fact_merge",
      "edge_save",
      "edge_delete",
      "resume_extract_facts",
      "resume_derive",
      "block_get",
      "block_propose",
      "draft_fork",
      "draft_compare",
      "resume_preview",
      "export_latex_zip",
      "export_docx",
    ],
  },
  {
    name: "resume-ai-import",
    version: "1.6.0",
    path: "skills/resume-ai-import/SKILL.md",
    title: "Import a resume while preserving hierarchy and formatting",
    scopes: ["read", "write"],
    tools: ["workspace", "font_catalog", "import_stage", "draft_save", "draft_verify", "resume_preview"],
  },
  {
    name: "resume-ai-review",
    version: "2.0.0",
    path: "skills/resume-ai-review/SKILL.md",
    title: "Evidence-backed quality and job-match review",
    scopes: ["read"],
    tools: ["skill_registry", "account_identity", "workspace", "history_metadata", "block_get", "resume_preview"],
    optionalScopes: ["review"],
    installUrl: "https://github.com/unownone/resume-ai/tree/main/skills/resume-ai-review",
    // Describes the conditional workflow contract, not the currently advertised
    // tools. The worker's policy and exact OAuth grant govern tools/list.
    conditionalHostedReview: {
      scopes: ["read", "review"],
      tools: ["review_quote", "review_start", "review_status", "review_cancel", "review_history", "review_usage"],
      availability: "gated-check-tools-list",
    },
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
