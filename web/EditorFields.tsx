import {
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  Input,
  Label,
  NativeSelect,
  NativeSelectOption,
  Textarea,
} from "@unownone/destiny";
import { useRef, useState } from "react";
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

type Mark = "**" | "*" | "++" | "~~" | "link";
const marks = [
  ["**", "Bold"],
  ["*", "Italic"],
  ["++", "Underline"],
  ["~~", "Strikethrough"],
  ["link", "Link selected text"],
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
    if (mark === "link" && !selected.trim()) return;
    const prefix = mark === "link" ? "[" : mark;
    const suffix = mark === "link" ? "](https://)" : mark;
    const next = value.slice(0, from) + prefix + selected + suffix + value.slice(to);
    if (next.length > props.maxLength) return;
    update(next);
    input.focus();
    setSource(next);
    const start = mark === "link" ? from + selected.length + 3 : from + prefix.length;
    const end = mark === "link" ? start + 8 : start + selected.length;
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
  { key: "gap", label: "Item spacing (pt)", type: "number", min: 0, max: 40, step: "0.5" },
  { key: "color", label: "Marker color", type: "color" },
] satisfies Control[];
const textControls = [
  { key: "font", label: "Font", type: "select", options: ["Instrument Sans", "Inter", "Source Serif 4"] },
  { key: "size", label: "Size (pt)", type: "number", min: 6, max: 60, step: "0.5" },
  { key: "weight", label: "Weight", type: "number", min: 100, max: 900, step: "100" },
  { key: "align", label: "Alignment", type: "select", options: ["left", "center", "right", "justify"] },
  { key: "lineHeight", label: "Line height", type: "number", min: 1, max: 3, step: "0.05" },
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
  const isList = node.type === "list";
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
    <Collapsible className="editor-style">
      <CollapsibleTrigger type="button">{isList ? "List style" : "Text style"}</CollapsibleTrigger>
      <CollapsibleContent>
        <div className="editor-style-grid">
          {controls.map((control) => {
            const { key, label } = control;
            const field = value[key];
            return (
              <Label key={key}>
                {label}
                {control.type === "select" || control.type === "toggle" ? (
                  <NativeSelect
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
                    type="number"
                    placeholder="Inherit"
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
      </CollapsibleContent>
    </Collapsible>
  );
}
