import {Archive} from "lucide-react";
import {
  Avatar,
  AvatarFallback,
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  DestinyPortalProvider,
  DocumentToolbar,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  FileDropRegion,
  FileDropZone,
  SidebarPeek,
  type Appearance,
} from "@unownone/destiny";
import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  FileText,
  Folder,
  FolderTree,
  GraduationCap,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  PanelsTopLeft,
  Plus,
  Settings,
  Share2,
  Unplug,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import type { WorkspacePage } from "./workspace-state.ts";
import {
  dashboardImportError,
  dashboardImportAccept,
} from "./workspace-import-files.ts";
import { WorkspaceFeedback } from "./WorkspaceFeedback.tsx";
import Logo from "./Logo.tsx";
import "./workspace-navigation.css";

const nav = [
  ["Resumes", FileText],
  ["Knowledge base", BookOpen],
  ["Templates", PanelsTopLeft],
  ["Agent access", Unplug],
] as const;

export type WorkspaceNavProps = {
  portal?: HTMLElement | null;
  page: WorkspacePage;
  activeFolderId?: string;
  archiveActive?: boolean;
  archiveCount?: number;
  onArchive?: () => void;
  folders: readonly { id: string; name: string; count: number }[];
  onNavigate: (page: WorkspacePage, folderId?: string) => void;
  onBrowseTemplates?: () => void;
  onNewFolder: () => void;
  onSettings: () => void;
  identity: string;
  onSignIn?: () => void;
  signInDisabled?: boolean;
  signInPending?: boolean;
  onSignOut?: () => void;
  signOutDisabled?: boolean;
};

function useMedia(query: string) {
  const [matches, setMatches] = useState(
    () =>
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia(query).matches,
  );
  useEffect(() => {
    const media = window.matchMedia(query);
    const update = () => setMatches(media.matches);
    media.addEventListener("change", update);
    update();
    return () => media.removeEventListener("change", update);
  }, [query]);
  return matches;
}

function NavigationItems({
  state,
  compact = false,
  dismiss,
}: {
  state: WorkspaceNavProps;
  compact?: boolean;
  dismiss?: () => void;
}) {
  function navigate(page: WorkspacePage, id?: string) {
    dismiss?.();
    if (page === "Templates" && state.onBrowseTemplates) state.onBrowseTemplates();
    else state.onNavigate(page, id);
  }
  return (
    <div className="workspace-nav-links">
      {!compact && <h3>Workspace</h3>}
      {nav.map(([name, Glyph]) => {
        const active =
          (state.page === name && !state.archiveActive) ||
          (state.page === "Editor" && name === "Resumes");
        return (
          <Button
            key={name}
            type="button"
            variant="ghost"
            className="workspace-nav-item"
            data-active={active || undefined}
            aria-current={active ? "page" : undefined}
            aria-label={name}
            title={compact ? name : undefined}
            onClick={() => navigate(name)}
          >
            <Glyph size={17} aria-hidden="true" />
            {!compact && <span className="workspace-nav-label">{name}</span>}
          </Button>
        );
      })}
      {state.onArchive && <Button type="button" variant="ghost" className="workspace-nav-item"
        aria-label="Archive" title={compact?"Archive":undefined} data-active={state.archiveActive||undefined}
        aria-current={state.archiveActive?"page":undefined} onClick={()=>{dismiss?.();state.onArchive?.()}}>
        <Archive size={17} aria-hidden="true"/>
        {!compact&&<><span className="workspace-nav-label">Archive</span><small className="workspace-folder-count">{state.archiveCount}</small></>}
      </Button>}
    </div>
  );
}

function FolderItems({
  state,
  dismiss,
}: {
  state: WorkspaceNavProps;
  dismiss?: () => void;
}) {
  const [open, setOpen] = useState(true);
  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className="workspace-nav-folders"
    >
      <div className="workspace-folder-heading">
        <CollapsibleTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            className="workspace-folder-toggle"
          >
            <ChevronDown size={14} aria-hidden="true" />
            Folders
          </Button>
        </CollapsibleTrigger>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="workspace-nav-icon"
          title="New folder"
          aria-label="New folder"
          onClick={() => {
            dismiss?.();
            state.onNewFolder();
          }}
        >
          <Plus size={16} aria-hidden="true" />
        </Button>
      </div>
      <CollapsibleContent animated className="workspace-folder-items">
        {state.folders.length === 0 && <small>No folders yet.</small>}
        {state.folders.map((folder) => {
          const active =
            folder.id === state.activeFolderId &&
            (state.page === "Editor" || state.page === "Resumes");
          return (
            <Button
              key={folder.id}
              type="button"
              variant="ghost"
              className="workspace-nav-item"
              data-active={active || undefined}
              aria-current={active ? "location" : undefined}
              aria-label={
                folder.name +
                ", " +
                folder.count +
                (folder.count === 1 ? " resume" : " resumes")
              }
              onClick={() => {
                dismiss?.();
                state.onNavigate("Resumes", folder.id);
              }}
            >
              <Folder size={16} aria-hidden="true" />
              <span className="workspace-nav-label">{folder.name}</span>
              <small className="workspace-folder-count">{folder.count}</small>
            </Button>
          );
        })}
      </CollapsibleContent>
    </Collapsible>
  );
}

function NavigationFooter({
  state,
  compact = false,
  dismiss,
}: {
  state: WorkspaceNavProps;
  compact?: boolean;
  dismiss?: () => void;
}) {
  const phone = useMedia("(max-width: 767px)");
  return (
    <div className="workspace-nav-footer">
      {(!phone && !dismiss) &&
        <WorkspaceFeedback page={state.page} portal={state.portal} compact={compact} phone={phone}/>}
      <Button
        asChild
        variant="ghost"
        className="workspace-nav-item"
      >
        <a
          href="/learn/"
          aria-label="Learn guides"
          title={compact ? "Learn guides" : undefined}
          onClick={() => dismiss?.()}
        >
          <GraduationCap size={17} aria-hidden="true" />
          {!compact && <span className="workspace-nav-label">Learn</span>}
        </a>
      </Button>
      <Button
        type="button"
        variant="ghost"
        className="workspace-nav-item"
        aria-label="Settings"
        title={compact ? "Settings" : undefined}
        aria-haspopup="dialog"
        onClick={() => {
          dismiss?.();
          state.onSettings();
        }}
      >
        <Settings size={17} aria-hidden="true" />
        {!compact && <span>Settings</span>}
      </Button>
      <div className="workspace-identity">
        <Avatar aria-hidden="true">
          <AvatarFallback className="avatar">
            {state.identity.slice(0, 2).toUpperCase()}
          </AvatarFallback>
        </Avatar>
        {!compact && (
          <span className="workspace-identity-name">{state.identity}</span>
        )}
        {state.onSignIn && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className={compact ? "workspace-nav-icon" : "workspace-auth-button"}
            aria-label="Sign in"
            title={compact ? "Sign in" : undefined}
            disabled={state.signInDisabled || state.signInPending}
            onClick={() => {
              dismiss?.();
              state.onSignIn?.();
            }}
          >
            {compact ? (
              <Unplug size={17} aria-hidden="true" />
            ) : state.signInPending ? (
              "Signing in…"
            ) : (
              "Sign in"
            )}
          </Button>
        )}
        {state.onSignOut && (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="workspace-nav-icon"
            aria-label="Sign out"
            title="Sign out"
            disabled={state.signOutDisabled}
            onClick={() => {
              dismiss?.();
              state.onSignOut?.();
            }}
          >
            <LogOut size={17} aria-hidden="true" />
          </Button>
        )}
      </div>
    </div>
  );
}

function NavigationPeek({
  state,
  trigger,
  mobile,
}: {
  state: WorkspaceNavProps;
  trigger: React.ReactElement;
  mobile: boolean;
}) {
  const [open, setOpen] = useState(false);
  const phone = useMedia("(max-width: 767px)");
  useEffect(() => {
    if (phone !== mobile) setOpen(false);
  }, [phone, mobile]);
  return (
    <DestinyPortalProvider value={state.portal ?? undefined}>
      <SidebarPeek
        open={open}
        onOpenChange={setOpen}
        trigger={trigger}
        title={<Logo />}
        footer={
          <NavigationFooter state={state} dismiss={() => setOpen(false)} />
        }
      >
        <NavigationItems state={state} dismiss={() => setOpen(false)} />
        <FolderItems state={state} dismiss={() => setOpen(false)} />
      </SidebarPeek>
    </DestinyPortalProvider>
  );
}

/** Permanent desktop navigation. Folder browsing in the collapsed state uses
 * an independent modal Sheet, so the editor/canvas geometry is not changed. */
export function WorkspaceSidebar({
  state,
  collapsed,
  onCollapsedChange,
}: {
  state: WorkspaceNavProps;
  collapsed: boolean;
  onCollapsedChange: (value: boolean) => void;
}) {
  const compactScreen = useMedia("(max-width: 1050px)");
  const compact = collapsed || compactScreen;
  return (
    <aside
      className="workspace-nav-rail"
      data-collapsed={compact || undefined}
      aria-label="Workspace navigation"
    >
      {!compactScreen && (
        <Button
          type="button"
          variant="ghost"
          className="workspace-nav-collapse"
          aria-label={compact ? "Expand sidebar" : "Collapse sidebar"}
          aria-expanded={!compact}
          title={compact ? "Expand sidebar" : "Collapse sidebar"}
          onClick={() => onCollapsedChange(!collapsed)}
        >
          {compact ? (
            <PanelLeftOpen size={17} aria-hidden="true" />
          ) : (
            <>
              <PanelLeftClose size={17} aria-hidden="true" />
              <span>Collapse sidebar</span>
            </>
          )}
        </Button>
      )}
      <NavigationItems state={state} compact={compact} />
      {compact ? (
        <div className="workspace-collapsed-folders">
          <NavigationPeek
            state={state}
            mobile={false}
            trigger={
              <Button
                type="button"
                variant="ghost"
                className="workspace-nav-item workspace-folder-peek"
                aria-label="Browse folders"
                title="Browse folders"
              >
                <FolderTree size={17} aria-hidden="true" />
              </Button>
            }
          />
        </div>
      ) : (
        <FolderItems state={state} />
      )}
      <NavigationFooter state={state} compact={compact} />
    </aside>
  );
}

/** Small screens use the same accessible temporary Sheet from Destiny. */
export function WorkspaceMobileNavigation({
  state,
}: {
  state: WorkspaceNavProps;
}) {
  return (
    <div className="workspace-mobile-navigation">
      <NavigationPeek
        state={state}
        mobile={true}
        trigger={
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Open navigation"
            title="Open navigation"
          >
            <Menu size={20} aria-hidden="true" />
          </Button>
        }
      />
    </div>
  );
}

export type WorkspaceMenuAction = {
  label: string;
  icon?: LucideIcon;
  onSelect: () => void;
  disabled?: boolean;
  divider?: boolean;
};

function ActionMenu({
  actions,
  trigger,
  align = "end",
}: {
  actions: readonly WorkspaceMenuAction[];
  trigger: React.ReactElement;
  align?: "start" | "end";
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
      <DropdownMenuContent align={align} className="workspace-action-menu">
        {actions.map(({ label, icon: Glyph, onSelect, disabled, divider }) => (
          <MenuAction
            key={label}
            label={label}
            icon={Glyph}
            onSelect={onSelect}
            disabled={disabled}
            divider={divider}
          />
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
function MenuAction({
  label,
  icon: Glyph,
  onSelect,
  disabled,
  divider,
}: WorkspaceMenuAction) {
  return (
    <>
      {divider && <DropdownMenuSeparator />}
      <DropdownMenuItem disabled={disabled} onSelect={onSelect}>
        {Glyph && <Glyph size={16} aria-hidden="true" />}
        {label}
      </DropdownMenuItem>
    </>
  );
}

/** Header composition: app still owns draft persistence, locks, publish and
 * export handlers; the primary/secondary slots make those priorities explicit. */
export function WorkspaceToolbar({
  page,
  portal,
  folderName,
  onFolder,
  onHome,
  leading,
  collapsed = false,
  document,
  primaryAction,
  secondaryAction,
  reviewAction,
  shareActions = [],
}: {
  portal?: HTMLElement | null;
  page: WorkspacePage;
  folderName: string;
  onFolder: () => void;
  onHome: () => void;
  leading?: ReactNode;
  collapsed?: boolean;
  document?: {
    name: string;
    lock?: ReactNode;
    status: ReactNode;
    statusError?: boolean;
    actions: readonly WorkspaceMenuAction[];
  };
  primaryAction?: ReactNode;
  secondaryAction?: ReactNode;
  reviewAction?: ReactNode;
  shareActions?: readonly WorkspaceMenuAction[];
}) {
  const compactScreen = useMedia("(max-width: 1050px)");
  const compact = collapsed || compactScreen;
  const phone = useMedia("(max-width: 767px)");
  const title = (
    <div className="workspace-document-crumbs">
      <Button
        type="button"
        variant="ghost"
        className="workspace-folder-crumb"
        onClick={onFolder}
        title={folderName}
      >
        <span>{folderName}</span>
      </Button>
      {document && (
        <>
          <ChevronRight
            size={13}
            aria-hidden="true"
            className="workspace-crumb-chevron"
          />
          <ActionMenu
            align="start"
            actions={document.actions}
            trigger={
              <Button
                type="button"
                variant="ghost"
                className="workspace-document-name"
                aria-label={"Resume actions for " + document.name}
                title={document.name}
              >
                <span>{document.name}</span>
                {document.lock}
                <ChevronDown size={15} aria-hidden="true" />
              </Button>
            }
          />
        </>
      )}
    </div>
  );
  return (
    <DestinyPortalProvider value={portal ?? undefined}>
      <div className="workspace-header" data-collapsed={compact || undefined}>
        <DocumentToolbar
          leading={
            <div className="workspace-header-leading">
              {leading}
              <Button
                type="button"
                variant="ghost"
                className="workspace-home-brand"
                onClick={onHome}
                aria-label="Resume AI home"
                title="Resume AI home"
              >
                <Logo />
              </Button>
            </div>
          }
          title={title}
          status={
            document && (
              <span
                className="workspace-save-status"
                role="status"
                data-error={document.statusError || undefined}
              >
                {document.status}
              </span>
            )
          }
        >
          {phone && <WorkspaceFeedback page={page} portal={portal} phone toolbar/>}
          {secondaryAction && (
            <div className="workspace-secondary-action">{secondaryAction}</div>
          )}
          {reviewAction}
          {shareActions.length > 0 && (
            <ActionMenu
              actions={shareActions}
              trigger={
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label="Share"
                  className="workspace-share"
                >
                  <Share2 size={17} aria-hidden="true" />
                  <span className="workspace-action-label">Share</span>
                </Button>
              }
            />
          )}
          {primaryAction && (
            <div className="workspace-primary-action">{primaryAction}</div>
          )}
        </DocumentToolbar>
      </div>
    </DestinyPortalProvider>
  );
}

/** Limit import UI to the existing parser's contracts. Selection merely opens
 * review; no read, conversion, draft mutation or publication happens here. */
export function DashboardImportRegion({
  disabled = false,
  children,
  onFile,
  onReject,
}: {
  disabled?: boolean;
  children: ReactNode;
  onFile: (file: File) => void;
  onReject?: (message: string) => void;
}) {
  const [error, setError] = useState("");
  return (
    <FileDropRegion
      className="workspace-dashboard-drop-region"
      accept={dashboardImportAccept}
      multiple={false}
      disabled={disabled}
      overlay="Drop to import a resume"
      onReject={(message) => {
        setError("");
        onReject?.(message);
      }}
      onFiles={(files) => {
        const problem = dashboardImportError(files[0]);
        if (problem) {
          setError(problem);
          onReject?.(problem);
          return;
        }
        setError("");
        onFile(files[0]);
      }}
    >
      {children}
      {error && (
        <p role="alert" className="workspace-import-error">
          {error}
        </p>
      )}
    </FileDropRegion>
  );
}

export function DashboardDropZone({
  empty,
  onBlank,
  guided,
}: {
  guided?: boolean;
  empty: boolean;
  onBlank?: () => void;
}) {
  return (
    <div className={"workspace-import-zone " + (empty ? "empty" : "compact")}>
      <FileDropZone
        variant="compact"
        title={
          <>
            <span className="workspace-import-desktop-label">
              {empty ? "Drop your resume here" : "Drag & drop a resume"}
            </span>
            <span className="workspace-import-mobile-label">
              Import a resume
            </span>
          </>
        }
        description="PDF, LaTeX (.tex or .zip), evidence JSON"
        browseLabel="Browse files"
      />
      {empty && <Button asChild variant="outline"><a href="/templates/"><PanelsTopLeft size={16} aria-hidden="true" /> {guided ? "Browse templates" : "Browse free templates"}</a></Button>}
      {empty && onBlank && (
        <Button type="button" variant="ghost" aria-label="Start with a blank resume" onClick={onBlank}>
          <Plus size={16} aria-hidden="true" />
          {guided ? "Start blank" : "Start with a blank resume"}
        </Button>
      )}
    </div>
  );
}

/** Paper is the only workspace color scheme. Theme and density stay local and
 * independent of draft rendering. */
export function WorkspaceAppearance({
  value,
  onChange,
}: {
  value: Appearance;
  onChange: (next: Appearance) => void;
}) {
  const set = <K extends "mode" | "density">(key: K, option: Appearance[K]) =>
    onChange({ ...value, scheme: "paper", [key]: option });
  return (
    <div className="workspace-appearance">
      <fieldset>
        <legend>Theme</legend>
        <div>
          {(["system", "light", "dark"] as const).map((mode) => (
            <Button
              type="button"
              variant="ghost"
              key={mode}
              aria-pressed={value.mode === mode}
              onClick={() => set("mode", mode)}
            >
              {mode[0].toUpperCase() + mode.slice(1)}
            </Button>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend>Density</legend>
        <div>
          {(["comfortable", "compact"] as const).map((density) => (
            <Button
              type="button"
              variant="ghost"
              key={density}
              aria-pressed={value.density === density}
              onClick={() => set("density", density)}
            >
              {density[0].toUpperCase() + density.slice(1)}
            </Button>
          ))}
        </div>
      </fieldset>
      <Button
        type="button"
        variant="ghost"
        onClick={() =>
          onChange({ scheme: "paper", mode: "system", density: "comfortable" })
        }
      >
        Reset to defaults
      </Button>
    </div>
  );
}
