import type { Page } from "./routes.ts";

const icon = (body: string) =>
  `<svg class="boot-nav-svg" viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;

const navIcons: Record<string, string> = {
  Resumes: icon('<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8M16 13H8M16 17H8"/>'),
  "Knowledge base": icon('<path d="M12 7v14"/><path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z"/>'),
  Templates: icon('<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M3 9h18M9 21V9"/>'),
  "Agent access": icon('<path d="m19 5 3-3M2 22l3-3"/><path d="M6.3 20.3a2.4 2.4 0 0 0 3.4 0L12 18l-6-6-2.3 2.3a2.4 2.4 0 0 0 0 3.4Z"/><path d="M7.5 13.5 10 11M10.5 16.5 13 14"/><path d="m12 6 6 6 2.3-2.3a2.4 2.4 0 0 0 0-3.4l-2.6-2.6a2.4 2.4 0 0 0-3.4 0Z"/>'),
  Collapse: icon('<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18m7-6-3-3 3-3"/>'),
  Folder: icon('<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>'),
  Learn: icon('<path d="M21.42 10.922a1 1 0 0 0-.019-1.838L12.83 5.18a2 2 0 0 0-1.66 0L2.6 9.08a1 1 0 0 0 0 1.832l8.57 3.908a2 2 0 0 0 1.66 0z"/><path d="M22 10v6"/><path d="M6 12.5V16a6 3 0 0 0 12 0v-3.5"/>'),
  Settings: icon('<circle cx="12" cy="12" r="3"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/>'),
};

/** Public, inert chrome only. No workspace snapshot, owner, folder names,
 * persisted draft data or actions are ever rendered before auth resolves. */
export function workspaceBootContents(page: Page): string {
  const isEditor = page === "Editor";
  const label = isEditor ? "Resumes" : page;
  const rows = ["Resumes", "Knowledge base", "Templates", "Agent access"].map(name =>
    `<div class="boot-nav-item"${name === label ? ' data-active="true"' : ""}>${navIcons[name]}<span class="boot-nav-label">${name}</span></div>`).join("");
  const lines = '<div class="boot-line"></div><div class="boot-line boot-line-mid"></div><div class="boot-line boot-line-sm"></div>';
  const paper = `<div class="boot-paper"><div class="boot-paper-bar boot-paper-title"></div><div class="boot-paper-bar boot-paper-sub"></div><div class="boot-paper-bar boot-paper-mid"></div><div class="boot-paper-bar"></div><div class="boot-paper-rule"></div><div class="boot-paper-bar boot-paper-short"></div><div class="boot-paper-bar"></div><div class="boot-paper-bar boot-paper-mid"></div><div class="boot-paper-rule"></div><div class="boot-paper-bar boot-paper-short"></div><div class="boot-paper-bar"></div><div class="boot-paper-bar boot-paper-mid"></div></div>`;
  const editorTabs = `<div class="boot-tab" data-active="true">Content</div><div class="boot-tab">Design</div><div class="boot-tab">History</div>`;
  return `<div class="boot-header" aria-hidden="true"><div class="boot-brand"><span class="boot-menu">☰</span><span class="brand-mark"><svg viewBox="0 0 48 48" fill="none"><path d="M11 4.5h17l10 10V40a3.5 3.5 0 0 1-3.5 3.5h-23A3.5 3.5 0 0 1 8 40V8a3.5 3.5 0 0 1 3-3.5Z" fill="var(--primary)"/><path d="M28 4.5v7a3 3 0 0 0 3 3h7" fill="var(--highlight)"/><path d="m15.5 26 5.2 5.2L32.7 19" stroke="var(--primary-foreground)" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/></svg></span><span class="boot-word">resume.ai</span></div><div class="boot-title-group"><div class="boot-crumb-row"><span class="boot-crumb">${label}</span></div>${isEditor ? '<div class="boot-status-line"><span class="boot-status-bar"></span></div>' : ""}</div>${isEditor ? '<div class="boot-header-actions"><div class="boot-pill boot-pill-share"></div><div class="boot-pill boot-pill-primary"></div></div>' : ""}</div>
    <div class="boot-body" aria-hidden="true"><aside class="boot-rail"><div class="boot-nav-item boot-collapse">${navIcons.Collapse}<span class="boot-nav-label">Collapse sidebar</span></div><div class="boot-nav-links"><div class="boot-nav-title">Workspace</div>${rows}</div><div class="boot-folders"><div class="boot-folder-head">Folders</div><div class="boot-nav-item boot-folder-row">${navIcons.Folder}<span class="boot-line boot-line-mid"></span></div></div><div class="boot-footer"><div class="boot-nav-item">${navIcons.Learn}<span class="boot-nav-label">Learn</span></div><div class="boot-nav-item">${navIcons.Settings}<span class="boot-nav-label">Settings</span></div><div class="boot-identity"><span class="boot-avatar"></span><span class="boot-line boot-line-mid"></span></div></div></aside>${isEditor ? `<div class="boot-editor"><div class="boot-mobile-tabs">${editorTabs}<div class="boot-tab">Preview</div></div><div class="boot-inspector"><div class="boot-tabs">${editorTabs}</div><div class="boot-toolbar-bar"><span class="boot-toolbar-chip"></span><span class="boot-toolbar-chip"></span><span class="boot-toolbar-chip"></span><span class="boot-toolbar-chip boot-toolbar-chip-wide"></span></div><div class="boot-pane"><div class="boot-section"><div class="boot-line boot-line-sm"></div><div class="boot-field"></div><div class="boot-field"></div></div><div class="boot-section"><div class="boot-line boot-line-mid"></div></div><div class="boot-section"><div class="boot-line boot-line-sm"></div></div><div class="boot-section"><div class="boot-line boot-line-mid"></div></div></div></div><div class="boot-canvas"><div class="boot-preview-bar"><span class="boot-line boot-line-sm"></span><span class="boot-line boot-line-sm" style="width:88px"></span></div><div class="boot-preview-scroll">${paper}</div></div></div>` : `<div class="boot-manager"><div class="boot-heading">${page === "Resumes" ? "All resumes" : label}</div><div class="boot-subtitle boot-line"></div><div class="boot-content"><div class="boot-card">${lines}</div><div class="boot-card">${lines}</div></div></div>`}</div><span class="boot-status" role="status">Opening workspace…</span>`;
}
export function workspaceBootMarkup(page: Page): string {
  return `<div class="workspace-boot" data-workspace-boot aria-busy="true">${workspaceBootContents(page)}</div>`;
}
