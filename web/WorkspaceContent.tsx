import {
  Button,
  CompactField,
  ResponsiveInspector,
  SelectionToolbar,
  type EditorAction,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  Input,
  Label,
  NativeSelect,
  NativeSelectOption,
} from "@unownone/destiny";
import { useEffect, useId, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { createPortal } from "react-dom";
import { Reorder } from "motion/react";
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Clipboard, Plus, Trash2, BookOpen, Pencil } from "lucide-react";
import { experienceGroupingSuggestions, normalizeExperienceTree } from "../packages/domain/experience.ts";
import { layouts } from "../packages/templates/index.ts";
import { supportsTrailingDetail, trailingDetailMax } from "../packages/domain/trailing-detail.ts";
import { richTextForNode, safeHref, safeInlineColor, safeInlineSize } from "../packages/domain/rich-text.ts";
import type { ResumeDraft, ResumeNode, ResumeNodeType, TrailingDetailTypography } from "../packages/domain/types.ts";
import GoogleFontPicker from "./GoogleFontPicker.tsx";
import { InlineField, StyleOverrideFields, inlineMarks, selectionHasMark, type InlineSelection, type Mark } from "./EditorFields.tsx";
import { allowedEditorChildren, itemLabel, moveSibling, nodePath } from "./editor-tree.ts";
import { EditorNodeGrounding } from "./EditorGrounding.tsx";
import type { KnowledgeFact } from "../packages/knowledge/index.ts";
import Portrait from "./Portrait.tsx";

import { Block } from "./WorkspaceUI.tsx";
const find = (draft: ResumeDraft, id: string) => nodePath(draft.children, id).at(-1);

interface ContentProps {
  draft: ResumeDraft;
  section?: ResumeNode;
  selected?: string;
  dirty: boolean;
  toolbarHost: HTMLElement | null;
  styleHost: HTMLElement | null;
  mobilePreview: boolean;
  reviewOpen?: boolean;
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
  facts?: readonly KnowledgeFact[];
  groundingBusy?: boolean;
  onVerifyFact?: (factId: string) => Promise<void> | void;
  onPromoteFact?: (node: ResumeNode, sectionTitle?: string) => Promise<KnowledgeFact | undefined>;
  onInspectFact?: (factId: string) => void;
  onExtractResume?: () => void;
  onOpenDerive?: () => void;
}

export function WorkspaceContent({
  draft, section, selected, dirty, toolbarHost, styleHost, mobilePreview, reviewOpen, collapsedGroups, setCollapsedGroups, setSelected,
  setDragging, show, edit, move, addNode, copyBlock, toast,
  facts, groundingBusy, onVerifyFact, onPromoteFact, onInspectFact, onExtractResume, onOpenDerive,
}: ContentProps) {
  const [selection,setSelection]=useState<InlineSelection|null>(null);
  const [markPrompt,setMarkPrompt]=useState<{mark:Mark;snapshot:InlineSelection;value:string}|null>(null);
  const markInputId=useId();
  const [styleNode,setStyleNode]=useState<string|null>(null);
  const returnFocus=useRef<HTMLElement|null>(null);
  useEffect(()=>{
    setSelection(old=>old?.nodeId===selected?old:null);
    setMarkPrompt(old=>old?.snapshot.nodeId===selected?old:null);
    setStyleNode(old=>old===selected?old:null);
  },[selected]);
  const activePath=selected?nodePath(draft.children,selected):[];
  const activeNode=activePath.length&&section?.id===activePath[0].id&&!activePath.slice(0,-1).some(n=>collapsedGroups.has(n.id))?activePath.at(-1):undefined;
  const selectedRange=selection&&activeNode?.id===selection.nodeId&&selection.from!==selection.to&&selection.element.isConnected&&selection.value.slice(selection.from,selection.to).trim()?selection:null;
  const styleOpen=!!activeNode&&styleNode===activeNode.id&&!mobilePreview&&!reviewOpen;
  useEffect(()=>{if(reviewOpen)setStyleNode(null)},[reviewOpen]);
  function capture(next:InlineSelection) {
    setSelection(old=>old&&old.nodeId===next.nodeId&&old.element===next.element&&old.value===next.value&&old.from===next.from&&old.to===next.to&&old.fingerprint===next.fingerprint?old:next);
  }
  function removeNode(id:string){
    const path=nodePath(draft.children,id),parentId=path.at(-2)?.id;
    edit(d=>{const list=parentId?find(d,parentId)?.children:d.children;const index=list?.findIndex(x=>x.id===id);if(list&&index!==undefined&&index>=0)list.splice(index,1)});
    setSelection(null);setStyleNode(null);setMarkPrompt(null);setSelected(parentId||null);toast("Removed. Undo to bring it back.");
  }
  const prompt=markPrompt?.snapshot.nodeId===activeNode?.id?markPrompt:null;
  const validPrompt=prompt&&(prompt.mark==="link"?Boolean(safeHref(prompt.value)):prompt.mark==="color"?Boolean(safeInlineColor(prompt.value)):safeInlineSize(Number(prompt.value))!==undefined);
  function applyPrompt(){
    if(!prompt||!validPrompt)return;
    if(!prompt.snapshot.apply(prompt.mark,prompt.value))toast("Select the text again before formatting.");
    setMarkPrompt(null);
  }
  const formatting:EditorAction[]=inlineMarks.map(([mark,label,Icon])=>({
    id:mark,label,icon:<Icon size={17} aria-hidden="true"/>,compact:mark==="~~"||mark==="size",
    disabled:!selectedRange,pressed:selectedRange&&["**","*","++","~~"].includes(mark)?selectionHasMark(selectedRange.value,selectedRange.from,selectedRange.to,mark):undefined,
    onAction:()=>{if(!selectedRange)return;if(mark==="link"||mark==="color"||mark==="size"){setMarkPrompt({mark,snapshot:selectedRange,value:mark==="link"?"https://":mark==="color"?"#000000":"12"});return}
      if(!selectedRange.apply(mark))toast("Select the text again before formatting.");}
  }));
  const actionMenu:EditorAction[]=[];
  if(activeNode){
    const n=activeNode,parent=activePath.at(-2),siblings=parent?.children??draft.children,index=siblings.findIndex(x=>x.id===n.id);
    const hidden=activePath.some(n=>n.hidden);
    if(n.type==="section")actionMenu.push({id:"rename",label:"Rename section",icon:<Pencil size={17}/>,onAction:()=>show("Rename section",{item:n})});
    actionMenu.push({id:"copy",label:"Copy block ID",icon:<Clipboard size={17}/>,disabled:dirty||hidden,onAction:()=>copyBlock(n.id)});
    if(n.type!=="list")actionMenu.push({id:"fact",label:"Add to knowledge base",icon:<BookOpen size={17}/>,disabled:!n.text.trim(),onAction:()=>show("Save fact",{text:n.text,category:section?.type==="header"?"Header":section?.text??"",content:n})});
    for(const [delta,Icon,word] of [[-1,ArrowUp,"up"],[1,ArrowDown,"down"]] as const)actionMenu.push({id:"move-"+word,label:"Move "+itemLabel(n.type).toLowerCase()+" "+word,icon:<Icon size={17}/>,disabled:!siblings[index+delta],onAction:()=>parent?edit(d=>moveSibling(d.children,n.id,delta)):move(n.id,delta)});
    actionMenu.push({id:"remove",label:"Remove "+itemLabel(n.type).toLowerCase()+(n.children?.length?" and its contents":""),icon:<Trash2 size={17}/>,destructive:true,onAction:()=>removeNode(n.id)});
  }
  const toolbar=<><SelectionToolbar context={selectedRange?"Selected text":activeNode?itemLabel(activeNode.type):"Choose a block"}
    hint={selectedRange?String(selectedRange.to-selectedRange.from)+" characters":"Select text to format"} actions={formatting} blockActions={actionMenu}
    onStyle={()=>{if(!activeNode)return;const field=document.getElementById("field-"+activeNode.id);returnFocus.current=field?.isConnected?field:document.querySelector<HTMLElement>("[data-slot=editor-style-action]");setStyleNode(styleOpen?null:activeNode.id)}}
    styleOpen={styleOpen} styleDisabled={!activeNode||reviewOpen}/>
    {prompt&&<div className="context-mark-prompt"><CompactField label={prompt.mark==="link"?"Link selected text":prompt.mark==="color"?"Color selected text":"Size selected text (pt)"} htmlFor={markInputId}>
      <Input id={markInputId} value={prompt.value} autoFocus type={prompt.mark==="size"?"number":"text"} min={prompt.mark==="size"?6:undefined} max={prompt.mark==="size"?60:undefined} step={prompt.mark==="size"?"any":undefined}
        onChange={e=>setMarkPrompt({...prompt,value:e.target.value})} onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();applyPrompt()}if(e.key==="Escape")setMarkPrompt(null)}}/>
      </CompactField><Button size="sm" type="button" disabled={!validPrompt} onClick={applyPrompt}>Apply</Button><Button size="sm" variant="ghost" type="button" onClick={()=>setMarkPrompt(null)}>Cancel</Button></div>}
    </>;
  const inspector=activeNode&&<ResponsiveInspector open={styleOpen} onOpenChange={open=>setStyleNode(open?activeNode.id:null)} title={itemLabel(activeNode.type)}
    description={activeNode.type==="list"?"List style":"Text style"} returnFocusRef={returnFocus}
    footer={<><Button type="button" variant="ghost" size="sm" onClick={()=>edit(d=>{const n=find(d,activeNode.id);if(n){if(n.type==="list")delete n.listStyle;else delete n.typography}},activeNode.id+":reset-style")}>Reset overrides</Button><Button type="button" size="sm" onClick={()=>setStyleNode(null)}>Done</Button></>}>
    <StyleOverrideFields key={activeNode.id} node={activeNode} inheritedFamily={activePath.slice(0,-1).reverse().find(n=>n.typography?.font)?.typography?.font??draft.design.font}
      change={(property,value)=>edit(d=>{const n=find(d,activeNode.id);if(n){if(value===undefined)delete n[property];else Object.assign(n,{[property]:value})}},activeNode.id+":"+property)}/>
  </ResponsiveInspector>;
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

        {n.type === "section" ? (
          <Button variant="ghost" size="sm" id={props.id} aria-label="Rename section" title="Rename section" type="button" className="editor-section-name" onClick={()=>show("Rename section",{item:n})}><Pencil size={15} aria-hidden="true"/> Rename section{n.hidden?" · Hidden":""}</Button>
        ) : n.type !== "list" || n.text ? (
          <CompactField label={textLabel+(n.hidden?" · Hidden":"")} htmlFor={props.id} active={active} hint={active?"Editing":undefined}>
            <InlineField {...props} node={n} rows={n.type==="role"?1:2} multiline={["paragraph","bullet","role"].includes(n.type)}
              onSelection={capture}
              onText={(plain,richText)=>edit(d=>{const node=find(d,n.id);if(node){node.text=plain;node.richText=richText}},n.id)}/>
          </CompactField>
        ) : <small className="muted">{textLabel}{n.hidden?" · Hidden":""}</small>}
        {n.type === "section" && draft.children.some((root) => root.id === n.id) && (
          <div className="row wrap">
            <Button type="button" variant="ghost" size="sm" aria-pressed={!!n.pageBreakBefore}
              disabled={!!draft.design.layout && !!layouts[draft.design.layout]?.side && !n.pageBreakBefore}
              onClick={() => change("pageBreakBefore", n.pageBreakBefore ? undefined : true)}>
              Start on a new page
            </Button>
            {draft.design.layout && layouts[draft.design.layout]?.side &&
              <small className="muted">Page breaks apply in one-column layouts.</small>}
          </div>
        )}
        {n.type === "role" && nodePath(draft.children, n.id).at(-2)?.type === "experience" && (
          <CompactField label="Dates" htmlFor={props.id+"-dates"} className="editor-role-dates">
            <Input id={props.id+"-dates"} aria-label="Role dates" maxLength={100} value={n.dates ?? ""} onChange={(event) => change("dates", event.target.value || undefined)} placeholder="Jan 2025 – Present" />
          </CompactField>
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
        {facts && ["bullet", "paragraph", "role", "experience"].includes(n.type) && (
          <EditorNodeGrounding
            node={n}
            sectionTitle={s.type === "section" ? s.text : undefined}
            facts={facts}
            busy={groundingBusy}
            onUpdateNode={(mutate) =>
              edit((d) => {
                const target = find(d, n.id);
                if (target) mutate(target);
              }, n.id + ":grounding")
            }
            onVerifyFact={onVerifyFact}
            onPromoteFact={onPromoteFact}
            onInspectFact={onInspectFact}
          />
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
              setSelection(null);setStyleNode(null);setMarkPrompt(null);setSelected(n.id);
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
        {toolbarHost?createPortal(toolbar,toolbarHost):toolbar}
        {styleHost?createPortal(inspector,styleHost):inspector}
        {(onExtractResume || onOpenDerive) && (
          <div className="eg-knowledge-bar">
            <span className="eg-knowledge-bar-lead">
              Knowledge grounding
            </span>
            <div className="eg-knowledge-bar-actions">
              {onExtractResume && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={dirty || groundingBusy}
                  onClick={onExtractResume}
                >
                  Extract to Graph
                </Button>
              )}
              {onOpenDerive && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={!facts?.length || groundingBusy}
                  onClick={onOpenDerive}
                >
                  Derive from Graph
                </Button>
              )}
            </div>
          </div>
        )}
        <Collapsible className="context-portrait stack">
          <div className="row between">
            <span className="muted">Portrait</span>
            <CollapsibleTrigger asChild>
              <Button type="button" variant="ghost" size="sm">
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
              toggle={() => {setSelection(null);setStyleNode(null);setMarkPrompt(null);setSelected(section?.id === s.id ? null : s.id)}}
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
