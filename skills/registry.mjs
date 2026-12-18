const entries = [
  {
    name: "resume-ai",
    version: "1.1.0",
    path: "skills/resume-ai/SKILL.md",
    title: "Review, tailor and share Resume AI drafts",
    scopes: ["read"],
    optionalScopes: ["write", "publish"],
    tools: ["block_get", "block_propose", "draft_fork", "draft_compare", "resume_preview"],
  },
  {
    name: "resume-ai-import",
    version: "1.0.0",
    path: "skills/resume-ai-import/SKILL.md",
    title: "Import a resume while preserving hierarchy and formatting",
    scopes: ["read", "write"],
    tools: ["workspace", "draft_save", "draft_verify", "resume_preview"],
  },
];
export function skillRegistry(origin) {
  return {
    schemaVersion: 1,
    repository: "https://github.com/unownone/resume-ai",
    connection: { url: new URL("/mcp", origin).href, transport: "streamable-http",
      authorization: "OAuth authorization code with S256 PKCE" },
    skills: structuredClone(entries),
  };
}
