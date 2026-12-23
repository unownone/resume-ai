import GoogleFontPicker from "./GoogleFontPicker.tsx";
import {
  Button,
  Input,
  Label,
  NativeSelect,
  NativeSelectOption,
  Textarea,
} from "@unownone/destiny";
import { useId, useRef, useState } from "react";
import type { MouseEvent } from "react";
import { List, SlidersHorizontal, X } from "lucide-react";
import {
  parseInlineMarkdown,
  serializeInlineMarkdown,
} from "../packages/domain/rich-text.ts";
import type {
  ListStyle,
  ResumeNode,
  RichTextRun,
  Typography,
} from "../packages/domain/types.ts";

type Mark = "**" | "*" | "++" | "~~" | "link" | "color" | "size";
const marks = [
  ["**", "Bold"],
  ["*", "Italic"],
  ["++", "Underline"],
  ["~~", "Strikethrough"],
  ["link", "Link selected text"],
  ["color", "Color selected text"],
  ["size", "Size selected text (pt)"],
] satisfies [Mark, string][];

interface InlineFieldProps {
  node: Pick<ResumeNode, "text" | "richText">;
  active: boolean;
  multiline: boolean;
  onText: (text: string, marks: RichTextRun[]) => void;
  id: string;
  "aria-label": string;
  maxLength: number;
  placeholder: string;
  rows: number;
  onFocus?: () => void;
}

export function InlineField({
  node, active, multiline, onText, rows, ...props
}: InlineFieldProps) {
  const [focused, setFocused] = useState(false);
  const [source, setSource] = useState("");
  const ref = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const markdown = node.richText
    ? serializeInlineMarkdown(node.richText)
    : node.text;
  function update(value: string) {
    setSource(value);
    const richText = parseInlineMarkdown(value);
    onText(richText.map((run) => run.text).join(""), richText);
  }
  function decorate(mark: Mark) {
    const input = ref.current;
    if (!input) return;
    const value = input.value;
    const from = input.selectionStart ?? value.length;
    const to = input.selectionEnd ?? from;
    const selected = value.slice(from, to);
    if ((mark === "link"||mark==="color"||mark==="size") && !selected.trim()) return;
    const prefix = mark === "link"||mark==="color"||mark==="size" ? "[" : mark;
    const suffix = mark === "link" ? "](https://)" : mark==="color"?"]{#000000}":mark==="size"?"]{12pt}":mark;
    const next = value.slice(0, from) + prefix + selected + suffix + value.slice(to);
    if (next.length > props.maxLength) return;
    update(next);
    input.focus();
    setSource(next);
    const start = mark === "link" ? from + selected.length + 3 : mark==="color"?from+selected.length+4:mark==="size"?from+selected.length+3:from + prefix.length;
    const end = mark === "link" ? start + 8 : mark==="color"?start+6:mark==="size"?start+2:start + selected.length;
    input.setSelectionRange(start, end);
  }
  const control = {
    ...props,
    ref: (element: HTMLInputElement | HTMLTextAreaElement | null) => {
      ref.current = element;
    },
    value: focused ? source : markdown,
    onFocus: () => {
      setSource(markdown);
      setFocused(true);
      props.onFocus?.();
    },
    onBlur: () => setFocused(false),
    onChange: (event: { currentTarget: HTMLInputElement | HTMLTextAreaElement }) =>
      update(event.currentTarget.value),
  };
  return (
    <>
      {multiline ? <Textarea {...control} rows={rows} /> : <Input {...control} />}
      {active && (
        <div className="editor-format-tools" aria-label="Inline formatting">
          {marks.map(([mark, label]) => (
            <Button
              variant="link"
              type="button"
              className="link"
              key={mark}
              title={label}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => decorate(mark)}
            >
              {label}
            </Button>
          ))}
        </div>
      )}
    </>
  );
}

type StyleKey = keyof ListStyle | keyof Typography;
type StyleValue = string | number | boolean;
type StyleFields = Partial<Record<StyleKey, StyleValue>>;
type SelectControl = {
  key: StyleKey; label: string; type: "select"; options: readonly string[];
};
type NumberControl = {
  key: StyleKey; label: string; type: "number"; min: number; max: number; step: string;
};
type Control =
  | SelectControl
  | NumberControl
  | { key: StyleKey; label: string; type: "toggle" }
  | { key: StyleKey; label: string; type: "color" };

const listControls = [
  { key: "marker", label: "Marker", type: "select", options: ["bullet", "circle", "square", "dash", "decimal", "none"] },
  { key: "indent", label: "Indent (em)", type: "number", min: 0, max: 8, step: "0.1" },
  { key: "markerInset", label: "Marker inset (pt)", type: "number", min: 0, max: 30, step: "0.01" },
  { key: "gap", label: "Item spacing (pt)", type: "number", min: 0, max: 40, step: "0.5" },
  { key: "color", label: "Marker color", type: "color" },
] satisfies Control[];
const textControls = [
  { key: "size", label: "Size (pt)", type: "number", min: 6, max: 60, step: "0.5" },
  { key: "weight", label: "Weight", type: "number", min: 100, max: 900, step: "100" },
  { key: "align", label: "Alignment", type: "select", options: ["left", "center", "right", "justify"] },
  { key: "lineHeight", label: "Line height", type: "number", min: 1, max: 3, step: "0.05" },
  { key: "letterSpacing", label: "Letter spacing (pt)", type: "number", min: -2, max: 6, step: "0.01" },
  { key: "spaceBefore", label: "Space before (pt)", type: "number", min: 0, max: 80, step: "0.01" },
  { key: "tabWidth", label: "Tab stop width (pt)", type: "number", min: 12, max: 240, step: "0.01" },
  { key: "color", label: "Color", type: "color" },
  { key: "italic", label: "Italic", type: "toggle" },
  { key: "underline", label: "Underline", type: "toggle" },
  { key: "strike", label: "Strikethrough", type: "toggle" },
] satisfies Control[];

interface StyleOverridesProps {
  node: Pick<ResumeNode, "type" | "listStyle" | "typography">;
  change: (property: "listStyle" | "typography", value: StyleFields | undefined) => void;
}

export function StyleOverrides({ node, change }: StyleOverridesProps) {
  const panelId = useId();
  const panel = useRef<HTMLDivElement>(null);
  const isList = node.type === "list";
  const title = isList ? "List style" : "Text style";
  const Icon = isList ? List : SlidersHorizontal;
  function position(event: MouseEvent<HTMLButtonElement>) {
    const element = panel.current;
    if (!element) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const below = window.innerHeight - rect.bottom - 16;
    const above = rect.top - 16;
    const placeAbove = below < 290 && above > below;
    element.dataset.side = placeAbove ? "above" : "below";
    element.style.setProperty("--tool-x", rect.left + "px");
    element.style.setProperty("--tool-y", (placeAbove ? window.innerHeight - rect.top + 6 : rect.bottom + 6) + "px");
    element.style.setProperty("--tool-room", Math.max(88, placeAbove ? above : below) + "px");
  }
  const property = isList ? "listStyle" : "typography";
  const value: StyleFields = node[property] ?? {};
  const controls: readonly Control[] = isList ? listControls : textControls;
  function update(key: StyleKey, next: StyleValue | undefined) {
    const updates = { ...value };
    if (next === "" || next === undefined) delete updates[key];
    else updates[key] = next;
    change(property, Object.keys(updates).length ? updates : undefined);
  }
  return (
    <div className="editor-style">
      <Button variant="ghost" size="sm" type="button" className="editor-style-trigger" popoverTarget={panelId}
        onClick={position} title={title}>
        <Icon size={15} aria-hidden="true" />{title}
      </Button>
      <div id={panelId} ref={panel} popover="auto" className="editor-style-popover"
        role="group" aria-label={title}>
        <div className="editor-style-heading">
          <strong>{title}</strong>
          <Button variant="ghost" size="icon" type="button" className="icon" popoverTarget={panelId}
            popoverTargetAction="hide" aria-label={"Close " + title.toLowerCase()}>
            <X size={16} aria-hidden="true" />
          </Button>
        </div>
        <div className="editor-style-grid">
        {!isList && <GoogleFontPicker inherit value={typeof value.font === "string" ? value.font : undefined}
          onChange={(font) => update("font", font)} />}
        {controls.map((control) => {
          const { key, label } = control;
          const field = value[key];
          return (
            <Label key={key}>
              {label}
              {control.type === "select" || control.type === "toggle" ? (
                <NativeSelect
                  aria-label={label}
                  value={field === undefined ? "" : String(field)}
                  onChange={(event) => {
                    const selected = event.currentTarget.value;
                    update(key, selected === "" ? "" : control.type === "toggle" ? selected === "true" : selected);
                  }}
                >
                  <NativeSelectOption value="">Inherit</NativeSelectOption>
                  {(control.type === "toggle" ? ["true", "false"] : control.options).map((item) => (
                    <NativeSelectOption key={item} value={item}>
                      {item === "true" ? "On" : item === "false" ? "Off" : item}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              ) : control.type === "color" ? (
                <span className="row">
                  <Input
                    aria-label={label}
                    type="color"
                    value={typeof field === "string" ? field : "#000000"}
                    onChange={(event) => update(key, event.currentTarget.value)}
                  />
                  {field && <Button variant="link" type="button" className="link" onClick={() => update(key, "")}>Inherit</Button>}
                </span>
              ) : control.type === "number" ? (
                <Input
                  aria-label={label}
                  type="number"
                  placeholder={key === "spaceBefore" ? "Default" : "Inherit"}
                  min={control.min}
                  max={control.max}
                  step={control.step}
                  key={key + ":" + (field ?? "")}
                  defaultValue={typeof field === "number" ? field : ""}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") event.currentTarget.blur();
                  }}
                  onBlur={(event) => {
                    const input = event.currentTarget;
                    const num = input.valueAsNumber;
                    if (input.value === "" && !input.validity.badInput) update(key, "");
                    else if (input.validity.valid && Number.isFinite(num)) update(key, num);
                    else input.value = typeof field === "number" ? String(field) : "";
                  }}
                />
              ) : null}
            </Label>
          );
        })}
        </div>
      </div>
    </div>
  );
}
