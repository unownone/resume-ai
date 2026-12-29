import { Button, DocumentToolbar, SidebarPeek } from "@unownone/destiny";
import { ArrowUpRight, BookOpen, ChevronRight, FileText, Folder, FolderTree, GraduationCap, Menu, Moon, PanelLeftClose, PanelLeftOpen, PanelsTopLeft, Plus, Settings, Sun, Unplug } from "lucide-react";
import { useEffect, useState } from "react";
import Logo from "../../web/Logo.tsx";

const links = [
  { title: "Resumes", href: "/", icon: FileText },
  { title: "Knowledge base", href: "/knowledge", icon: BookOpen },
  { title: "Templates", href: "/templates/", icon: PanelsTopLeft },
  { title: "Agent access", href: "/connect", icon: Unplug },
] as const;
type Section = "Templates" | "Learn";
function NavLink({ href, label, icon: Icon, active, trailing, dismiss }: {
  href: string; label: string; icon: typeof FileText; active?: boolean; trailing?: boolean; dismiss?: () => void;
}) {
  return <Button asChild variant="ghost" className="public-nav-item" data-active={active || undefined}>
    <a href={href} aria-label={label} aria-current={active ? "page" : undefined} title={label} onClick={dismiss}>
      <Icon size={17} aria-hidden="true"/><span>{label}</span>{trailing && <ChevronRight size={13} className="public-nav-trailing" aria-hidden="true"/>}
    </a>
  </Button>;
}
function NavItems({ section, dismiss }: { section: Section; dismiss?: () => void }) {
  return <div className="public-nav-links"><h3>Workspace</h3>
    {links.map(link => <NavLink key={link.title} href={link.href} label={link.title} icon={link.icon} active={section===link.title} dismiss={dismiss}/>)}
  </div>;
}
function NavFolders({ dismiss }: { dismiss?: () => void }) {
  // Public HTML has no account identity, folder names, API calls, or auth bootstrap.
  return <div className="public-nav-folders"><h3>Folders</h3><NavLink href="/" label="Open workspace" icon={Folder} trailing dismiss={dismiss}/></div>;
}
function NavFooter({ section, dismiss }: { section: Section; dismiss?: () => void }) {
  return <div className="public-nav-footer"><NavLink href="/learn/" label="Learn" icon={GraduationCap} active={section==="Learn"} dismiss={dismiss}/>
    <NavLink href="/?settings=appearance" label="Settings" icon={Settings} dismiss={dismiss}/>
    <NavLink href="/" label="Open workspace" icon={ArrowUpRight} dismiss={dismiss}/>
  </div>;
}
function Peek({ section, mobile }: { section: Section; mobile?: boolean }) {
  const [open, setOpen] = useState(false);
  return <SidebarPeek open={open} onOpenChange={setOpen} title={<Logo/>}
    trigger={<Button variant="ghost" size="icon-sm" className={mobile?"public-mobile-menu":"public-folder-peek"} aria-label={mobile?"Open navigation":"Browse folders"} title={mobile?"Open navigation":"Browse folders"}>{mobile?<Menu size={20} aria-hidden="true"/>:<FolderTree size={17} aria-hidden="true"/>}</Button>}
    footer={<NavFooter section={section} dismiss={()=>setOpen(false)}/>}>
    <NavItems section={section} dismiss={()=>setOpen(false)}/><NavFolders dismiss={()=>setOpen(false)}/>
  </SidebarPeek>;
}
/** Statically rendered links; a tiny island enhances navigation controls only.
 * The blocking preference initializer in PublicShell owns first-paint geometry.
 * Auth stays on the private workspace, never in the SSG shell. */
export function PublicWorkspaceChrome({ section, detail }: { section: Section; detail?: string }) {
  const [collapsed,setCollapsed]=useState(false);
  useEffect(()=>{setCollapsed(document.documentElement.dataset.resumeRail==="collapsed");},[]);
  function toggleRail() {
    const next=document.documentElement.dataset.resumeRail!=="collapsed";
    document.documentElement.dataset.resumeRail=next?"collapsed":"expanded";
    try{localStorage.setItem("resume-sidebar",next?"collapsed":"expanded");}catch{}
    setCollapsed(next);
  }
  function toggleTheme(){
    const root=document.documentElement;
    const next=!root.classList.contains("dark");
    root.classList.toggle("dark",next);
    root.classList.toggle("light",!next);
    root.style.colorScheme=next?"dark":"light";
    try{localStorage.setItem("resume-theme",next?"dark":"light");}catch{}
  }
  return <>
    <header className="public-workspace-header"><DocumentToolbar leading={<div className="public-header-leading">
      <Peek section={section} mobile/><Button asChild variant="ghost" className="public-home-brand"><a href="/" aria-label="Resume AI home"><Logo/></a></Button>
      </div>} title={<div className="public-crumb"><span>{section}</span>{detail&&<><ChevronRight size={14} aria-hidden="true"/><span className="public-crumb-detail">{detail}</span></>}</div>}>
      <Button variant="ghost" size="icon" className="public-theme" aria-label="Toggle color theme" onClick={toggleTheme}><Moon size={19} className="public-theme-moon" aria-hidden="true"/><Sun size={19} className="public-theme-sun" aria-hidden="true"/></Button>
      <Button asChild className="public-new-resume"><a href="/resumes/new" aria-label="New resume"><Plus size={16} aria-hidden="true"/><span>New resume</span></a></Button>
    </DocumentToolbar></header>
    <aside className="public-workspace-rail" aria-label="Workspace navigation">
      <Button variant="ghost" className="public-nav-collapse" aria-expanded={!collapsed} aria-label={collapsed?"Expand sidebar":"Collapse sidebar"} title={collapsed?"Expand sidebar":"Collapse sidebar"} onClick={toggleRail}>
        <PanelLeftClose size={17} className="public-rail-close" aria-hidden="true"/><PanelLeftOpen size={17} className="public-rail-open" aria-hidden="true"/><span>Collapse sidebar</span>
      </Button>
      <NavItems section={section}/><NavFolders/><div className="public-folder-peek-wrap"><Peek section={section}/></div><NavFooter section={section}/>
    </aside>
  </>;
}
