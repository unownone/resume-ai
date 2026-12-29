import { dateSizePt } from "../packages/domain/date-typography.ts";
import {
  edgeMarginMm,
  nameSizePt,
  pageMarginKeys,
} from "../packages/domain/page-design.ts";
import GoogleFontPicker from "./GoogleFontPicker.tsx";
import {
  Accordion,
  Button,
  Badge,
  Card,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  Input,
  Label,
  NativeSelect,
  NativeSelectOption,
  NumericStepper,
  PropertyRow,
  SettingsSection,
} from "@unownone/destiny";
import React, { useId, useState } from "react";
import {
  Check,
  ArrowUpRight,
  Ellipsis,
  Folder,
  Lock,
  PanelsTopLeft,
  Trash2,
  ChevronDown,
  LayoutTemplate,
  Palette,
  FileText,
  Search,
  Type,
} from "lucide-react";
import { TemplatePreview } from "./Preview.tsx";
import "./design-disclosure.css";
import "./private-templates.css";
import type { AccountTemplate } from "./template-library.ts";
import type { ResumeDesign, ResumeDraft } from "../packages/domain/types.ts";

interface TemplateChoice {
  id?: string;
  name: string;
  design: ResumeDesign;
}
export const base: ResumeDesign = {
  font: "Instrument Sans",
  size: 11,
  gap: 14,
  margin: 16,
  color: "#006b58",
  align: "left",
  paper: "A4",
};
export const defaults: TemplateChoice[] = [
  { name: "Studio", design: base },
  {
    name: "Editorial",
    design: {
      ...base,
      font: "Source Serif 4",
      align: "center",
      color: "#614e3a",
      margin: 19,
    },
  },
  {
    name: "Compact",
    design: {
      ...base,
      font: "Inter",
      gap: 9,
      margin: 13,
      size: 10,
      color: "#254668",
    },
  },
];
const title = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const designKeys: (keyof ResumeDesign)[] = [
  ...(Object.keys(base) as (keyof ResumeDesign)[]),
  ...pageMarginKeys,
  "nameSize",
];
export function DecimalOverride({
  label,
  value,
  fallback,
  unit,
  min,
  max,
  onCommit,
}: {
  label: string;
  value?: number;
  fallback: string;
  unit: string;
  min: number;
  max: number;
  onCommit: (value: number | undefined) => void;
}) {
  return (
    <Label>
      {label} ({unit})
      <Input
        key={value ?? "default"}
        type="number"
        step="any"
        min={min}
        max={max}
        defaultValue={value ?? ""}
        placeholder={fallback}
        onBlur={({ currentTarget: input }) => {
          if (!input.validity.valid) {
            input.value = value?.toString() ?? "";
            return;
          }
          const next = input.value.length ? input.valueAsNumber : undefined;
          if (next !== value) onCommit(next);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            event.currentTarget.blur();
          }
        }}
      />
    </Label>
  );
}
interface DesignProps {
  value: Partial<ResumeDesign>;
  change: (patch: Partial<ResumeDesign>) => void;
  fontControl?: React.ReactNode;
  override?: React.ReactNode;
  template?: React.ReactNode;
  templateSummary?: string;
}
export function Design({
  value,
  change,
  fontControl,
  override,
  template,
  templateSummary,
}: DesignProps) {
  const marginSummaryId = useId();
  const paperId = useId();
  const alignId = useId();
  const colorId = useId();
  const uniform = value.margin ?? base.margin;
  const edges = pageMarginKeys.map((key) => value[key] ?? uniform);
  const summary = edges.every((edge) => edge === edges[0])
    ? edges[0] + " mm all sides"
    : edges.join(" / ") + " mm";
  const color = value.color ?? base.color;
  return (
    <Accordion
      type="multiple"
      defaultValue={["typography"]}
      className="workspace-design-settings"
    >
      <SettingsSection
        title="Typography"
        value="typography"
        icon={<Type />}
        summary={
          (value.font ?? base.font) + " · " + (value.size ?? base.size) + " pt"
        }
      >
        <div className="stack design-section-fields">
          {fontControl ?? (
            <GoogleFontPicker
              value={value.font}
              onChange={(font) => change({ font })}
            />
          )}
          <PropertyRow label="Body size">
            <NumericStepper
              label="Body size"
              min={8}
              max={20}
              step={0.5}
              value={value.size ?? base.size}
              unit="pt"
              onChange={(size) => change({ size })}
            />
          </PropertyRow>
          <Collapsible className="design-inner-disclosure">
            <CollapsibleTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                className="design-inner-trigger"
              >
                <span>Text styles</span>
                <ChevronDown size={16} aria-hidden />
              </Button>
            </CollapsibleTrigger>
            <CollapsibleContent
              animated
              className="design-disclosure-panel stack"
            >
              <DecimalOverride
                label="Name size"
                value={value.nameSize}
                fallback="Template default"
                unit="pt"
                {...nameSizePt}
                onCommit={(nameSize) => change({ nameSize })}
              />
              <div className="design-disclosure-grid">
                <DecimalOverride
                  label="Date size"
                  value={value.typography?.date?.size}
                  fallback="89% of role size"
                  unit="pt"
                  {...dateSizePt}
                  onCommit={(size) =>
                    change({
                      typography: {
                        ...value.typography,
                        date: { ...value.typography?.date, size },
                      },
                    })
                  }
                />
                <Label>
                  Date style
                  <NativeSelect
                    value={
                      value.typography?.date?.italic === undefined
                        ? "default"
                        : value.typography.date.italic
                          ? "italic"
                          : "regular"
                    }
                    onChange={({ currentTarget }) =>
                      change({
                        typography: {
                          ...value.typography,
                          date: {
                            ...value.typography?.date,
                            italic:
                              currentTarget.value === "default"
                                ? undefined
                                : currentTarget.value === "italic",
                          },
                        },
                      })
                    }
                  >
                    <NativeSelectOption value="default">
                      Default (italic)
                    </NativeSelectOption>
                    <NativeSelectOption value="regular">
                      Regular
                    </NativeSelectOption>
                    <NativeSelectOption value="italic">
                      Italic
                    </NativeSelectOption>
                  </NativeSelect>
                </Label>
              </div>
              <GoogleFontPicker
                inherit
                label="Date font"
                inheritLabel="Inherit role font"
                value={value.typography?.date?.font}
                onChange={(font) =>
                  change({
                    typography: {
                      ...value.typography,
                      date: {
                        ...value.typography?.date,
                        font: font || undefined,
                      },
                    },
                  })
                }
              />
              <Label>
                Date color
                <Input
                  type="color"
                  value={value.typography?.date?.color ?? "#455b57"}
                  onChange={(e) =>
                    change({
                      typography: {
                        ...value.typography,
                        date: {
                          ...value.typography?.date,
                          color: e.target.value,
                        },
                      },
                    })
                  }
                />
              </Label>
              {value.typography?.date?.color && (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() =>
                    change({
                      typography: {
                        ...value.typography,
                        date: { ...value.typography?.date, color: undefined },
                      },
                    })
                  }
                >
                  Reset date color
                </Button>
              )}
              <GoogleFontPicker
                inherit
                label="Bold text font"
                inheritLabel="Inherit block font"
                value={value.typography?.emphasisFont}
                onChange={(font) =>
                  change({
                    typography: {
                      ...value.typography,
                      emphasisFont: font || undefined,
                    },
                  })
                }
              />
              <Label>
                Link style
                <NativeSelect
                  value={
                    value.typography?.underlineLinks === false
                      ? "accent"
                      : "underline"
                  }
                  onChange={({ currentTarget }) =>
                    change({
                      typography: {
                        ...value.typography,
                        underlineLinks:
                          currentTarget.value === "underline"
                            ? undefined
                            : false,
                      },
                    })
                  }
                >
                  <NativeSelectOption value="underline">
                    Accent and underline
                  </NativeSelectOption>
                  <NativeSelectOption value="accent">
                    Accent only
                  </NativeSelectOption>
                </NativeSelect>
              </Label>
            </CollapsibleContent>
          </Collapsible>
          {override}
        </div>
      </SettingsSection>
      <SettingsSection
        title="Page & spacing"
        value="page"
        icon={<FileText />}
        summary={
          (value.paper ?? base.paper) +
          " · " +
          summary +
          " · " +
          (value.gap ?? base.gap) +
          " pt gap"
        }
      >
        <div className="stack design-section-fields">
          <PropertyRow label="Paper size" htmlFor={paperId}>
            <NativeSelect
              id={paperId}
              aria-label="Paper size"
              value={value.paper ?? base.paper}
              onChange={(e) => {
                const paper = e.currentTarget.value;
                if (paper === "A4" || paper === "Letter") change({ paper });
              }}
            >
              <NativeSelectOption value="A4">A4</NativeSelectOption>
              <NativeSelectOption value="Letter">Letter</NativeSelectOption>
            </NativeSelect>
          </PropertyRow>
          <Collapsible className="design-inner-disclosure">
            <CollapsibleTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                className="design-inner-trigger"
                aria-label="Page margins"
                aria-describedby={marginSummaryId}
              >
                <span>Page margins</span>
                <small id={marginSummaryId}>{summary}</small>
                <ChevronDown size={16} aria-hidden />
              </Button>
            </CollapsibleTrigger>
            <CollapsibleContent
              animated
              className="design-disclosure-panel stack"
            >
              <PropertyRow label="Uniform margin">
                <NumericStepper
                  label="Uniform margin"
                  min={6}
                  max={35}
                  value={uniform}
                  unit="mm"
                  onChange={(margin) => change({ margin })}
                />
              </PropertyRow>
              <div className="design-disclosure-grid">
                {(
                  [
                    ["marginTop", "Top"],
                    ["marginRight", "Right"],
                    ["marginBottom", "Bottom"],
                    ["marginLeft", "Left"],
                  ] as const
                ).map(([key, label]) => (
                  <DecimalOverride
                    key={key}
                    label={label}
                    value={value[key]}
                    fallback={String(uniform)}
                    unit="mm"
                    {...edgeMarginMm}
                    onCommit={(next) => change({ [key]: next })}
                  />
                ))}
              </div>
              <small className="muted">
                Clear a side to inherit the uniform margin.
              </small>
            </CollapsibleContent>
          </Collapsible>
          <PropertyRow label="Section gap">
            <NumericStepper
              label="Section gap"
              min={0}
              max={40}
              value={value.gap ?? base.gap}
              unit="pt"
              onChange={(gap) => change({ gap })}
            />
          </PropertyRow>
        </div>
      </SettingsSection>
      <SettingsSection
        title="Appearance"
        value="appearance"
        icon={<Palette />}
        summary={
          <>
            <span
              className="design-color-swatch"
              style={{ background: color }}
              aria-hidden
            />{" "}
            {color.toUpperCase()} · {title(value.align ?? base.align)} headings
          </>
        }
      >
        <div className="stack design-section-fields">
          <PropertyRow label="Accent color" htmlFor={colorId}>
            <Input
              id={colorId}
              type="color"
              value={color}
              onChange={(e) => change({ color: e.target.value })}
            />
          </PropertyRow>
          <PropertyRow label="Heading alignment" htmlFor={alignId}>
            <NativeSelect
              id={alignId}
              aria-label="Heading alignment"
              value={value.align ?? base.align}
              onChange={(e) => {
                const align = e.currentTarget.value;
                if (align === "left" || align === "center") change({ align });
              }}
            >
              <NativeSelectOption value="left">Left</NativeSelectOption>
              <NativeSelectOption value="center">Center</NativeSelectOption>
            </NativeSelect>
          </PropertyRow>
        </div>
      </SettingsSection>
      {template && (
        <SettingsSection
          title="Template"
          value="template"
          icon={<LayoutTemplate />}
          summary={templateSummary ?? "Custom design"}
        >
          <div className="stack design-section-fields">{template}</div>
        </SettingsSection>
      )}
    </Accordion>
  );
}
export const Sample = React.memo(function Sample({
  design,
}: {
  design: ResumeDesign;
}) {
  return (
    <div
      className={"sample" + (design.paper === "Letter" ? " letter" : "")}
      aria-hidden="true"
    >
      <TemplatePreview design={design} />
    </div>
  );
});
/** Private library renders only account-owned template designs. No resume
 * contents, fabricated edit dates, account data in public catalog, or uploads. */
export function PrivateTemplateLibrary({templates, authenticated, signIn, signInPending, signInReady, browse, useTemplate, editTemplate, deleteTemplate}: {
  templates: AccountTemplate[];
  authenticated: boolean;
  signIn?: () => void;
  signInPending?: boolean;
  signInReady?: boolean;
  browse: () => void;
  useTemplate: (item: AccountTemplate) => void;
  editTemplate: (item: AccountTemplate) => void;
  deleteTemplate: (item: AccountTemplate) => void;
}) {
  const [query,setQuery] = useState("");
  const results = authenticated ? templates.filter(t => `${t.name} ${t.design.font} ${t.design.paper}`.toLowerCase().includes(query.trim().toLowerCase())) : [];
  const explore = (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (!event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
      event.preventDefault(); browse();
    }
  };
  return <section className="private-template-library" aria-label="My templates">
    <nav className="private-template-tabs" aria-label="Template library">
      <Button asChild variant="ghost"><a href="/templates/" onClick={explore}><PanelsTopLeft size={16} aria-hidden="true"/> Explore</a></Button>
      <span aria-current="page" className="private-template-tab-active"><Folder size={16} aria-hidden="true"/> My templates{authenticated && <Badge variant="secondary">{templates.length}</Badge>}</span>
    </nav>
    {!authenticated ? <div className="private-template-empty">
      <Lock size={28} aria-hidden="true"/>
      <h2>Keep your templates in one place.</h2>
      <p>Sign in to create and save your own reusable designs. Exploring and downloading is still free.</p>
      <Button onClick={signIn} disabled={!signInReady || signInPending}>{signInPending ? "Signing in…" : "Sign in"}</Button>
      <Button asChild variant="ghost"><a href="/templates/" onClick={explore}>Back to Explore</a></Button>
    </div> : <>
      <div className="private-template-toolbar">
        <Label className="private-template-search"><Search size={18} aria-hidden="true"/><Input type="search" placeholder="Search my templates" aria-label="Search my templates" value={query} onChange={e=>setQuery(e.target.value)}/></Label>
        <span className="private-template-count"><Lock size={13} aria-hidden="true"/> {templates.length} saved · Private</span>
      </div>
      {results.length ? <div className="private-template-grid">
        {results.map(item=><Card role="article" key={item.id} className="private-template-card">
          <div className="private-template-paper"><Sample design={item.design}/></div>
          <div className="private-template-body">
            <div className="private-template-title"><h2>{item.name}</h2>
              <DropdownMenu><DropdownMenuTrigger asChild><Button variant="ghost" size="icon-sm" aria-label={`Options for ${item.name}`}><Ellipsis size={18}/></Button></DropdownMenuTrigger>
                <DropdownMenuContent align="end"><DropdownMenuItem onSelect={()=>deleteTemplate(item)}><Trash2 size={16} aria-hidden="true"/> Delete template</DropdownMenuItem></DropdownMenuContent>
              </DropdownMenu>
            </div>
            <p>Private · {item.design.font} · {item.design.size} pt · {item.design.paper}</p>
            <div><Badge variant="secondary">Saved template</Badge></div>
            <div className="private-template-actions"><Button variant="outline" onClick={()=>useTemplate(item)}>Use template <ArrowUpRight size={15} aria-hidden="true"/></Button><Button variant="ghost" onClick={()=>editTemplate(item)}>Edit</Button></div>
          </div>
        </Card>)}
      </div> : <div className="private-template-empty" role="status">
        <Folder size={28} aria-hidden="true"/>
        <h2>{query.trim() ? "No matching templates." : "No saved templates yet."}</h2>
        {query.trim() ? <Button variant="ghost" onClick={()=>setQuery("")}>Clear search</Button> : <><p>Create a reusable design or start with a built-in layout.</p><Button asChild variant="outline"><a href="/templates/" onClick={explore}>Explore templates</a></Button></>}
      </div>}
    </>}
  </section>;
}
function Template({
  item,
  apply,
  active,
}: {
  item: TemplateChoice;
  apply: () => void;
  active: boolean;
}) {
  const { design: t } = item;
  return (
    <Button
      variant="outline"
      type="button"
      ref={(button) => {
        const list = button?.parentElement;
        if (button && list && active && !list.dataset.ready) {
          list.dataset.ready = "true";
          list.scrollTop = button.offsetTop - 6;
        }
      }}
      aria-pressed={active}
      className={"template line " + (active ? "current" : "")}
      onClick={apply}
    >
      <Sample design={t} />
      {item.name}
      {active && <Check size={15} />}
    </Button>
  );
}
type TemplateBrowserProps = { library: TemplateChoice[] } & (
  | {
      value: Partial<ResumeDesign>;
      change: (design: Partial<ResumeDesign>) => void;
      children?: never;
    }
  | {
      value?: never;
      change?: never;
      children: (item: TemplateChoice) => React.ReactNode;
    }
);
export function matchesTemplate(
  value: Partial<ResumeDesign> | undefined,
  t: TemplateChoice,
): boolean {
  return (
    value !== undefined &&
    value.layout === t.design.layout &&
    value.typography?.date?.font === t.design.typography?.date?.font &&
    value.typography?.date?.size === t.design.typography?.date?.size &&
    value.typography?.date?.italic === t.design.typography?.date?.italic &&
    designKeys.every((k) => value[k] === t.design[k])
  );
}
export function TemplateBrowser({
  library,
  value,
  change,
  children,
}: TemplateBrowserProps) {
  const matches = (t: TemplateChoice) => matchesTemplate(value, t);
  const size = value ? 6 : 12;
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(() =>
    Math.max(0, Math.floor(library.findIndex(matches) / size)),
  );
  const results = library.filter((t) =>
    t.name.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const pages = Math.ceil(results.length / size);
  const current = Math.max(0, Math.min(page, pages - 1));
  return (
    <div className="stack template-browser">
      <Label className="search">
        <Search size={18} />
        <Input
          type="search"
          aria-label="Find a template"
          placeholder="Find a template"
          value={query}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.preventDefault();
          }}
          onChange={(e) => {
            setQuery(e.target.value);
            setPage(0);
          }}
        />
      </Label>
      {pages > 0 ? (
        <>
          <div className="row between template-pages">
            <Button
              variant="link"
              type="button"
              className="link"
              disabled={!current}
              onClick={() => setPage(current - 1)}
            >
              Previous
            </Button>
            <small aria-live="polite">
              {current * size + 1}–
              {Math.min((current + 1) * size, results.length)} of{" "}
              {results.length}
            </small>
            <Button
              variant="link"
              type="button"
              className="link"
              disabled={current + 1 >= pages}
              onClick={() => setPage(current + 1)}
            >
              Next
            </Button>
          </div>
          <div
            className={value ? "template-list" : "gallery"}
            key={query + ":" + current}
            role="group"
            aria-label="Templates"
          >
            {results
              .slice(current * size, (current + 1) * size)
              .map((t) =>
                children ? (
                  children(t)
                ) : (
                  <Template
                    key={t.id || t.name}
                    item={t}
                    active={matches(t)}
                    apply={() => change(t.design)}
                  />
                ),
              )}
          </div>
        </>
      ) : (
        <p role="status">No matching templates.</p>
      )}
    </div>
  );
}
export function Thumb({
  draft,
}: {
  draft: Pick<ResumeDraft, "children" | "design">;
}) {
  return (
    <span
      className="thumb"
      aria-hidden="true"
      style={{ fontFamily: draft.design.font, textAlign: draft.design.align }}
    >
      {draft.children.map((s) => (
        <React.Fragment key={s.id}>
          <b style={{ color: draft.design.color }}>{s.text}</b>
          {s.children?.map((n) => (
            <span key={n.id}>{n.text}</span>
          ))}
        </React.Fragment>
      ))}
    </span>
  );
}
