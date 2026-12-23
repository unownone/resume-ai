import {
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  Input,
  Label,
  NativeSelect,
  NativeSelectOption,
} from "@unownone/destiny";
import type { Dispatch, ReactNode, SetStateAction } from "react";
import { Reorder } from "motion/react";
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Clipboard, Plus, Trash2 } from "lucide-react";
import { experienceGroupingSuggestions, normalizeExperienceTree } from "../packages/domain/experience.ts";
import { layouts } from "../packages/templates/index.ts";
import { supportsTrailingDetail, trailingDetailMax } from "../packages/domain/trailing-detail.ts";
import { richTextForNode, safeHref } from "../packages/domain/rich-text.ts";
import type { ResumeDraft, ResumeNode, ResumeNodeType, TrailingDetailTypography } from "../packages/domain/types.ts";
import GoogleFontPicker from "./GoogleFontPicker.tsx";
import { InlineField, StyleOverrides } from "./EditorFields.tsx";
import { allowedEditorChildren, itemLabel, moveSibling, nodePath } from "./editor-tree.ts";
import Portrait from "./Portrait.tsx";

import { Block, Icon } from "./WorkspaceUI.tsx";
const find = (draft: ResumeDraft, id: string) => nodePath(draft.children, id).at(-1);

interface ContentProps {
  draft: ResumeDraft;
  section?: ResumeNode;
  selected?: string;
  dirty: boolean;
  collapsedGroups: ReadonlySet<string>;
  setCollapsedGroups: Dispatch<SetStateAction<Set<string>>>;
  setSelected: (id: string | null) => void;
  setDragging: (active: boolean) => void;
  show: (...args: ["Rename section", { item: ResumeNode }] | ["Save fact", { text: string; category: string; content: ResumeNode }] | ["Insert fact", { section: string }] | ["New section"]) => void;
  edit: (mutate: (draft: ResumeDraft) => void, key?: string) => void;
  move: (id: string, delta: number) => void;
  addNode: (parentId: string, type: ResumeNodeType) => void;
  copyBlock: (id: string) => void;
  toast: (message: string) => void;
}

export function WorkspaceContent({
  draft, section, selected, dirty, collapsedGroups, setCollapsedGroups, setSelected,
  setDragging, show, edit, move, addNode, copyBlock, toast,
}: ContentProps) {
  function editField(s: ResumeNode, n: ResumeNode, siblings?: ResumeNode[], i?: number, hidden = false) {
    const child = i !== undefined,
      active = selected === n.id,
      textLabel = itemLabel(n.type);
    const props = {
      id: "field-" + n.id,
      "aria-label": textLabel,
      maxLength: 10000,
      placeholder: n.type === "role" ? "Software Engineer" : "Add " + textLabel.toLowerCase(),
      onFocus: () => setSelected(n.id),
    };
    function change<K extends 'dates' | 'trailingDetail' | 'listStyle' | 'typography' | 'pageBreakBefore'>(key: K, value: ResumeNode[K]) {
      edit((d) => {
        const node = find(d, n.id);
        if (!node) return;
        if (value === undefined) delete node[key];
        else node[key] = value;
      }, n.id + ":" + key);
    }
    function detailStyle<K extends keyof TrailingDetailTypography>(key:K,value:TrailingDetailTypography[K]|undefined){
      if(!n.trailingDetail)return;
      const typography={...n.trailingDetail.typography};if(value===undefined)delete typography[key];else typography[key]=value;
      change("trailingDetail",{...n.trailingDetail,typography:Object.keys(typography).length?typography:undefined});
    }
    return (
      <div key={n.id} className={"edit-field " + (active ? "chosen" : "")} id={n.type === "list" ? props.id : undefined} tabIndex={n.type === "list" ? -1 : undefined}>

        <div className="row between">
          <Label htmlFor={n.type === "list" ? undefined : props.id}>
            {textLabel}
            {n.hidden && " · Hidden"}
          </Label>
          <div className="row controls">
            {n.type === "section" && (
              <Button variant="link" type="button" className="link" onClick={() => show("Rename section", { item: n })}>
                Rename section
              </Button>
            )}
            {!active && !hidden && (
              <Icon icon={Clipboard} label="Copy block ID" disabled={dirty} onClick={() => copyBlock(n.id)} />
            )}
            {child &&
              [-1, 1].map((delta) => (
                <Icon
                  key={delta}
                  icon={delta < 0 ? ArrowUp : ArrowDown}
                  label={"Move " + textLabel.toLowerCase() + (delta < 0 ? " up" : " down")}
                  disabled={!siblings?.[i + delta]}
                  onClick={() => edit((d) => moveSibling(d.children, n.id, delta))}
                />
              ))}
            <Icon
              icon={Trash2}
              label={"Remove " + textLabel.toLowerCase() + (n.children?.length ? " and its contents" : "")}
              onClick={() => {
                const path = nodePath(draft.children, n.id);
                const parentId = path.at(-2)?.id;
                edit((d) => {
                  const list = parentId ? find(d, parentId)?.children : d.children;
                  const index = list?.findIndex((x) => x.id === n.id);
                  if (list && index !== undefined && index >= 0) list.splice(index, 1);
                });
                setSelected(parentId || null);
                toast("Removed. Undo to bring it back.");
              }}
            />
          </div>
        </div>
        {n.type === "section" ? (
          <Button variant="ghost" id={props.id} type="button" className="editor-section-name" onClick={() => show("Rename section", { item: n })}>
            {n.text || "Untitled section"}
          </Button>
        ) : n.type !== "list" || n.text ? (
          <InlineField
            {...props}
            node={n}
            active={active}
            rows={n.type === "role" ? 1 : 2}
            multiline={["paragraph", "bullet", "role"].includes(n.type)}
            onText={(plain, richText) => edit((d) => {
              const node = find(d, n.id);
              if (!node) return;
              node.text = plain;
              node.richText = richText;
            }, n.id)}
          />
        ) : null}
        {n.type === "section" && draft.children.some((root) => root.id === n.id) && (
          <div className="row wrap">
            <Button type="button" variant="outline" aria-pressed={!!n.pageBreakBefore}
              disabled={!!draft.design.layout && !!layouts[draft.design.layout]?.side && !n.pageBreakBefore}
              onClick={() => change("pageBreakBefore", n.pageBreakBefore ? undefined : true)}>
              Start on a new page
            </Button>
            {draft.design.layout && layouts[draft.design.layout]?.side &&
              <small className="muted">Page breaks apply in one-column layouts.</small>}
          </div>
        )}
        {n.type === "role" && nodePath(draft.children, n.id).at(-2)?.type === "experience" && (
          <Label className="editor-role-dates">
            Dates
            <Input aria-label="Role dates" maxLength={100} value={n.dates ?? ""} onChange={(event) => change("dates", event.target.value || undefined)} placeholder="Jan 2025 – Present" />
          </Label>
        )}
        {active && supportsTrailingDetail(n.type) && !n.dates?.trim() && (
          <>
            <Label>
              Right-side detail
              <Input aria-label="Right-side detail" maxLength={trailingDetailMax}
                value={n.trailingDetail?.text ?? ""}
                placeholder="Optional short label"
                onChange={({ target }) => change("trailingDetail", target.value
                  ? { ...n.trailingDetail, text: target.value } : undefined)} />
            </Label>
            {!!n.trailingDetail?.text.trim() && <Label>
              Right-side link
              <Input type="url" aria-label="Right-side link" maxLength={2048}
                value={n.trailingDetail.href ?? ""}
                aria-invalid={!!n.trailingDetail.href && !safeHref(n.trailingDetail.href)}
                placeholder="Optional URL"
                onChange={({ target }) => change("trailingDetail", {
                  ...n.trailingDetail!,
                  text: n.trailingDetail!.text,
                  href: target.value || undefined,
                })} />
            </Label>}
            {!!n.trailingDetail?.text.trim()&&<details><summary>Right-side text style</summary><div className="editor-style-grid">
              <GoogleFontPicker inherit value={n.trailingDetail.typography?.font} onChange={font=>detailStyle("font",font)}/>
              {([['size','Right-side size (pt)',6,60,.01],['weight','Right-side weight',100,900,100]] as const).map(([key,label,min,max,step])=><Label key={key}>{label}<Input aria-label={label} type="number" min={min} max={max} step={step} placeholder="Inherit" key={key+String(n.trailingDetail?.typography?.[key]??"")} defaultValue={n.trailingDetail?.typography?.[key]??""} onBlur={({currentTarget})=>{if(currentTarget.value==="")detailStyle(key,undefined);else if(currentTarget.validity.valid&&Number.isFinite(currentTarget.valueAsNumber))detailStyle(key,currentTarget.valueAsNumber);else currentTarget.value=String(n.trailingDetail?.typography?.[key]??"");}}/></Label>)}
              <Label>Right-side italic<NativeSelect value={n.trailingDetail.typography?.italic===undefined?"":String(n.trailingDetail.typography.italic)} onChange={({currentTarget})=>detailStyle("italic",currentTarget.value===""?undefined:currentTarget.value==="true")}><NativeSelectOption value="">Inherit</NativeSelectOption><NativeSelectOption value="true">On</NativeSelectOption><NativeSelectOption value="false">Off</NativeSelectOption></NativeSelect></Label>
              <Label>Right-side color <span className="row"><Input type="color" value={n.trailingDetail.typography?.color??"#000000"} onChange={({currentTarget})=>detailStyle("color",currentTarget.value)}/>{n.trailingDetail.typography?.color&&<Button variant="link" type="button" onClick={()=>detailStyle("color",undefined)}>Inherit</Button>}</span></Label>
            </div></details>}
          </>
        )}
        {active && (
          <>
            <StyleOverrides node={n} change={(property, value) => change(property, value as ResumeNode[typeof property])} />
            <div className="row between field-tools">
              {n.type !== "list" && (
                <Button variant="link" className="link" disabled={!n.text.trim()} onClick={() => show("Save fact", { text: n.text, category: s.type === "header" ? "Header" : s.text, content: n })}>
                  Add to knowledge base
                </Button>
              )}
              <Button
                variant="default"
                className="primary"
                disabled={dirty || hidden}
                title="Copy resume, revision and block ID for your agent"
                onClick={() => copyBlock(n.id)}
              >
                <Clipboard size={14} />
                Copy block ID
              </Button>
            </div>
          </>
        )}
      </div>
    );
  }

  function addChildControls(s: ResumeNode, parent: ResumeNode) {
    const allowed = allowedEditorChildren(parent);
    if (!allowed.length) return null;
    return (
      <div className="row editor-add-child">
        {allowed.length === 1 ? (
          <Button variant="link" type="button" className="link" onClick={() => addNode(parent.id, allowed[0])}>
            + Add {itemLabel(allowed[0]).toLowerCase()}
          </Button>
        ) : (
          <NativeSelect aria-label={parent.id === s.id ? "Add item" : "Add item to " + itemLabel(parent.type).toLowerCase()} value="" onChange={(event) => { const type = allowed.find((value) => value === event.target.value); if (type) addNode(parent.id, type); }}>
            <NativeSelectOption value="" disabled>+ Add item</NativeSelectOption>
            {allowed.map((type) => (
              <NativeSelectOption key={type} value={type}>{itemLabel(type)}</NativeSelectOption>
            ))}
          </NativeSelect>
        )}
        {allowed.includes("bullet") && (
          <Button variant="link" type="button" className="link" onClick={() => show("Insert fact", { section: parent.id })}>
            Insert fact
          </Button>
        )}
      </div>
    );
  }

  function renderBranch(s: ResumeNode, parent: ResumeNode, inheritedHidden = false): ReactNode {
    const siblings = parent.children || [];
    return siblings.map((n, i) => {
      const hidden = inheritedHidden || Boolean(n.hidden);
      const group = ["experience", "list"].includes(n.type) || n.type === "role" && parent.type === "experience" || n.children?.length;
      if (!group) return editField(s, n, siblings, i, hidden);
      const expanded = !collapsedGroups.has(n.id);
      return (
        <section key={n.id} className="editor-branch">
          <Button
            variant="ghost"
            type="button"
            className="row editor-branch-toggle"
            aria-expanded={expanded}
            aria-controls={"branch-" + n.id}
            onClick={() => {
              setSelected(n.id);
              setCollapsedGroups((previous) => {
                const next = new Set(previous);
                if (next.has(n.id)) next.delete(n.id);
                else next.add(n.id);
                return next;
              });
            }}
          >
            {expanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
            <span className="truncate">
              {n.type === "list"
                ? "Bullet list · " + (n.children?.length ?? 0)
                : richTextForNode(n).map((run) => run.text).join("") || itemLabel(n.type)}
            </span>
          </Button>
          <div id={"branch-" + n.id} className="editor-branch-body" hidden={!expanded}>
            {editField(s, n, siblings, i, hidden)}
            {renderBranch(s, n, hidden)}
            {(n.type !== "role" || parent.type === "experience") && addChildControls(s, n)}
          </div>
        </section>
      );
    });
  }

  const suggestions = new Set(
      experienceGroupingSuggestions(draft.children).map(({ sectionId }) => sectionId),
    );
    return (
      <>
        <Collapsible className="snippet stack">
          <div className="row between">
            <h3>Portrait</h3>
            <CollapsibleTrigger asChild>
              <Button type="button" variant="outline" className="line">
                {draft.photo ? "Edit portrait" : "Add portrait"}
              </Button>
            </CollapsibleTrigger>
          </div>
          <CollapsibleContent>
            <Portrait
              key={draft.id}
              draft={draft}
              change={(photo) => edit((next) => { next.photo = photo; })}
            />
          </CollapsibleContent>
        </Collapsible>
        <Reorder.Group
          axis="y"
          values={draft.children.map((n) => n.id)}
          onReorder={(order: string[]) =>
            edit(
              (d) => { d.children = order.flatMap((id) => find(d, id) ?? []); },
              "reorder",
            )
          }
          className="section-outline"
        >
          {draft.children.map((s, i) => (
            <Block
              key={s.id}
              id={s.id}
              dragging={setDragging}
              first={i === 0}
              last={i === draft.children.length - 1}
              label={s.type === "header" ? "Contact details" : s.text || "Untitled section"}
              open={section?.id === s.id}
              toggle={() => setSelected(section?.id === s.id ? null : s.id)}
              move={(delta) => move(s.id, delta)}
            >
              {editField(s, s, undefined, undefined, s.hidden)}
              {suggestions.has(s.id) && (
                <Collapsible className="editor-grouping">
                  <CollapsibleTrigger type="button">Grouping suggestion</CollapsibleTrigger>
                  <CollapsibleContent>
                    <p>Group the clearly labeled employers, roles and bullet lists. Unclear blocks stay where they are.</p>
                    <Button
                      variant="link"
                      type="button"
                      className="link"
                      onClick={() => {
                        edit((d) => { d.children = normalizeExperienceTree(d.children, { sectionId: s.id }); });
                        toast("Grouped work experience. Undo to revert.");
                      }}
                    >
                      Apply grouping
                    </Button>
                  </CollapsibleContent>
                </Collapsible>
              )}
              {renderBranch(s, s, s.hidden)}
              {addChildControls(s, s)}
            </Block>
          ))}
        </Reorder.Group>
        <Button variant="outline" className="line" onClick={() => show("New section")}>
          <Plus size={16} />
          Add section
        </Button>
      </>
    );
}
