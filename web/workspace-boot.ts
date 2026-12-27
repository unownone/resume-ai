import type { Page } from "./routes.ts";

/** Public, inert chrome only. No workspace snapshot, owner, folder names,
 * persisted draft data or actions are ever rendered before auth resolves. */
export function workspaceBootContents(page: Page): string {
  const label = page === "Editor" ? "Resumes" : page;
  const rows = ["Resumes", "Knowledge base", "Templates", "Agent access"].map(name =>
    `<div class="boot-nav-item"${name === label ? ' data-active="true"' : ''}><span class="boot-nav-icon" aria-hidden="true"></span><span class="boot-nav-label">${name}</span></div>`).join("");
  const lines = '<div class="boot-line"></div>'.repeat(3);
  return `<div class="boot-header" aria-hidden="true"><div class="boot-brand"><span class="boot-menu">☰</span><span class="brand-mark"><svg viewBox="0 0 48 48" fill="none"><path d="M11 4.5h17l10 10V40a3.5 3.5 0 0 1-3.5 3.5h-23A3.5 3.5 0 0 1 8 40V8a3.5 3.5 0 0 1 3-3.5Z" fill="var(--primary)"/><path d="M28 4.5v7a3 3 0 0 0 3 3h7" fill="var(--highlight)"/><path d="m15.5 26 5.2 5.2L32.7 19" stroke="var(--primary-foreground)" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/></svg></span><span class="boot-word">resume.ai</span></div><span class="boot-crumb">${label}</span></div>
    <div class="boot-body" aria-hidden="true"><aside class="boot-rail"><div class="boot-nav-item boot-collapse"><span class="boot-nav-icon"></span><span class="boot-nav-label">Collapse sidebar</span></div><div class="boot-nav-title">Workspace</div>${rows}<div class="boot-folders"><span class="boot-nav-label">Folders</span><div class="boot-nav-item"><span class="boot-nav-icon"></span><span class="boot-line"></span></div></div><div class="boot-footer"><div class="boot-nav-item"><span class="boot-nav-icon"></span><span class="boot-nav-label">Settings</span></div><div class="boot-nav-item"><span class="boot-avatar"></span><span class="boot-line"></span></div></div></aside>${page === "Editor" ? `<div class="boot-editor"><div class="boot-inspector">${lines}<div class="boot-card">${lines}</div></div><div class="boot-canvas"><div class="boot-paper">${lines}</div></div></div>` : `<div class="boot-manager"><div class="boot-heading">${page === "Resumes" ? "All resumes" : label}</div><div class="boot-subtitle boot-line"></div><div class="boot-content"><div class="boot-card">${lines}</div><div class="boot-card">${lines}</div></div></div>`}</div><span class="boot-status" role="status">Opening workspace…</span>`;
}
export function workspaceBootMarkup(page: Page): string {
  return `<div class="workspace-boot" data-workspace-boot aria-busy="true">${workspaceBootContents(page)}</div>`;
}
