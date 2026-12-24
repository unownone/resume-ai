import {
  resumeFontCatalog,
  isResumeFont,
  getGoogleFont,
  pdfSupportedFamily,
} from "../packages/fonts/catalog.ts";
import {
  Button,
  CompactField,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  FontPicker,
  Input,
  Label,
  NativeSelect,
  NativeSelectOption,
  Textarea,
} from "@unownone/destiny";
import { useId, useRef, useState } from "react";
import {
  Bold,
  Italic,
  Underline,
  Strikethrough,
  Link,
  Palette,
  Type,
  ChevronRight,
  AlignLeft,
  AlignCenter,
  AlignRight,
  AlignJustify,
} from "lucide-react";
import {
  parseInlineMarkdown,
  serializeInlineMarkdown,
  safeHref,
  safeInlineColor,
  safeInlineSize,
} from "../packages/domain/rich-text.ts";
import type {
  ListStyle,
  ResumeNode,
  RichTextRun,
  Typography,
} from "../packages/domain/types.ts";

export type Mark = "**" | "*" | "++" | "~~" | "link" | "color" | "size";
export const inlineMarks = [
  ["**", "Bold", Bold],
  ["*", "Italic", Italic],
  ["++", "Underline", Underline],
  ["~~", "Strikethrough", Strikethrough],
  ["link", "Link selected text", Link],
  ["color", "Color selected text", Palette],
  ["size", "Size selected text (pt)", Type],
] as const;
export type InlineSelection = {
  nodeId: string;
  value: string;
  fingerprint: string;
  from: number;
  to: number;
  element: HTMLInputElement | HTMLTextAreaElement;
  apply: (mark: Mark, parameter?: string) => boolean;
};

/** Recognize balanced immediate delimiter runs. In particular **bold** is
 * not italic; removing one star from ***mixed*** leaves the bold mark. */
export function selectionHasMark(
  value: string,
  from: number,
  to: number,
  mark: Mark,
): boolean {
  if (!["**", "*", "++", "~~"].includes(mark) || from === to) return false;
  const glyph = mark[0];
  let left = 0,
    right = 0;
  for (let i = from - 1; i >= 0 && value[i] === glyph; i--) left++;
  for (let i = to; i < value.length && value[i] === glyph; i++) right++;
  if (left !== right) return false;
  if (mark === "*") return left % 2 === 1;
  if (mark === "**") return left >= 2;
  return left === mark.length;
}

interface InlineFieldProps {
  node: Pick<ResumeNode, "id" | "text" | "richText">;
  multiline: boolean;
  onText: (text: string, marks: RichTextRun[]) => void;
  onSelection: (selection: InlineSelection) => void;
  id: string;
  "aria-label": string;
  maxLength: number;
  placeholder: string;
  rows: number;
  onFocus?: () => void;
}

export function InlineField({
  node,
  multiline,
  onText,
  onSelection,
  rows,
  ...props
}: InlineFieldProps) {
  const [focused, setFocused] = useState(false);
  const [source, setSource] = useState("");
  const ref = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const markdown = node.richText
    ? serializeInlineMarkdown(node.richText)
    : node.text;
  // Portal actions may outlive a render. Always edit using current props and
  // reject a stale node/text/element snapshot rather than writing a wrong range.
  const latest = useRef({
    markdown,
    nodeId: node.id,
    onText,
    onSelection,
    maxLength: props.maxLength,
  });
  latest.current = {
    markdown,
    nodeId: node.id,
    onText,
    onSelection,
    maxLength: props.maxLength,
  };
  function update(value: string) {
    setSource(value);
    const richText = parseInlineMarkdown(value);
    latest.current.onText(richText.map((run) => run.text).join(""), richText);
  }
  function capture(
    input: HTMLInputElement | HTMLTextAreaElement,
    fingerprint = latest.current.markdown,
  ) {
    const snapshot: InlineSelection = {
      nodeId: latest.current.nodeId,
      value: input.value,
      fingerprint,
      from: input.selectionStart ?? input.value.length,
      to: input.selectionEnd ?? input.value.length,
      element: input,
      apply: (mark, parameter) => decorate(snapshot, mark, parameter),
    };
    latest.current.onSelection(snapshot);
  }
  function decorate(snapshot: InlineSelection, mark: Mark, parameter?: string) {
    const input = ref.current;
    if (
      !input ||
      !input.isConnected ||
      input !== snapshot.element ||
      snapshot.nodeId !== latest.current.nodeId ||
      snapshot.fingerprint !== latest.current.markdown ||
      input.value !== snapshot.value
    )
      return false;
    const { value, from, to } = snapshot;
    const selected = value.slice(from, to);
    if (!selected.trim()) return false;
    const link = mark === "link" ? safeHref(parameter) : undefined;
    const color = mark === "color" ? safeInlineColor(parameter) : undefined;
    const size =
      mark === "size" ? safeInlineSize(Number(parameter)) : undefined;
    if (
      (mark === "link" && !link) ||
      (mark === "color" && !color) ||
      (mark === "size" && size === undefined)
    )
      return false;
    const parameterized =
      mark === "link" || mark === "color" || mark === "size";
    const prefix = parameterized ? "[" : mark;
    const suffix =
      mark === "link"
        ? "](" + link!.replace(/[()]/g, (c) => "\\" + c) + ")"
        : mark === "color"
          ? "]{" + color + "}"
          : mark === "size"
            ? "]{" + size + "pt}"
            : mark;
    const remove = !parameterized && selectionHasMark(value, from, to, mark);
    const next = remove
      ? value.slice(0, from - prefix.length) +
        selected +
        value.slice(to + suffix.length)
      : value.slice(0, from) + prefix + selected + suffix + value.slice(to);
    if (next.length > latest.current.maxLength) return false;
    update(next);
    input.focus({ preventScroll: true });
    setSource(next);
    const start = remove ? from - prefix.length : from + prefix.length;
    const end = start + selected.length;
    requestAnimationFrame(() => {
      if (
        ref.current === input &&
        input.isConnected &&
        input.value === next &&
        document.activeElement === input
      ) {
        input.setSelectionRange(start, end);
        capture(input);
      }
    });
    return true;
  }
  const control = {
    ...props,
    ref: (element: HTMLInputElement | HTMLTextAreaElement | null) => {
      ref.current = element;
    },
    value: focused ? source : markdown,
    onFocus: (
      event: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>,
    ) => {
      setSource(markdown);
      setFocused(true);
      props.onFocus?.();
      capture(event.currentTarget);
    },
    onBlur: () => setFocused(false),
    onSelect: (
      event: React.SyntheticEvent<HTMLInputElement | HTMLTextAreaElement>,
    ) => capture(event.currentTarget),
    onMouseUp: (
      event: React.MouseEvent<HTMLInputElement | HTMLTextAreaElement>,
    ) => capture(event.currentTarget),
    onKeyUp: (
      event: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>,
    ) => capture(event.currentTarget),
    onChange: (event: {
      currentTarget: HTMLInputElement | HTMLTextAreaElement;
    }) => {
      const input = event.currentTarget;
      update(input.value);
      capture(input, serializeInlineMarkdown(parseInlineMarkdown(input.value)));
    },
  };
  return multiline ? (
    <Textarea {...control} rows={rows} />
  ) : (
    <Input {...control} />
  );
}

type StyleKey = keyof ListStyle | keyof Typography;
type StyleValue = string | number | boolean;
type StyleFields = Partial<Record<StyleKey, StyleValue>>;
type SelectControl = {
  key: StyleKey;
  label: string;
  type: "select";
  options: readonly string[];
};
type NumberControl = {
  key: StyleKey;
  label: string;
  type: "number";
  min: number;
  max: number;
  step: string;
};
type Control =
  | SelectControl
  | NumberControl
  | { key: StyleKey; label: string; type: "toggle" }
  | { key: StyleKey; label: string; type: "color" };

const listControls = [
  {
    key: "marker",
    label: "Marker",
    type: "select",
    options: ["bullet", "circle", "square", "dash", "decimal", "none"],
  },
  {
    key: "indent",
    label: "Indent (em)",
    type: "number",
    min: 0,
    max: 8,
    step: "0.1",
  },
  {
    key: "markerInset",
    label: "Marker inset (pt)",
    type: "number",
    min: 0,
    max: 30,
    step: "0.01",
  },
  {
    key: "gap",
    label: "Item spacing (pt)",
    type: "number",
    min: 0,
    max: 40,
    step: "0.5",
  },
  { key: "color", label: "Marker color", type: "color" },
] satisfies Control[];
const textControls = [
  {
    key: "size",
    label: "Size (pt)",
    type: "number",
    min: 6,
    max: 60,
    step: "0.5",
  },
  {
    key: "weight",
    label: "Weight",
    type: "number",
    min: 100,
    max: 900,
    step: "100",
  },
  {
    key: "align",
    label: "Alignment",
    type: "select",
    options: ["left", "center", "right", "justify"],
  },
  {
    key: "lineHeight",
    label: "Line height",
    type: "number",
    min: 1,
    max: 3,
    step: "0.05",
  },
  {
    key: "letterSpacing",
    label: "Letter spacing (pt)",
    type: "number",
    min: -2,
    max: 6,
    step: "0.01",
  },
  {
    key: "spaceBefore",
    label: "Space before (pt)",
    type: "number",
    min: 0,
    max: 80,
    step: "0.01",
  },
  {
    key: "tabWidth",
    label: "Tab stop width (pt)",
    type: "number",
    min: 12,
    max: 240,
    step: "0.01",
  },
  { key: "color", label: "Color", type: "color" },
  { key: "italic", label: "Italic", type: "toggle" },
  { key: "underline", label: "Underline", type: "toggle" },
  { key: "strike", label: "Strikethrough", type: "toggle" },
] satisfies Control[];

interface StyleOverridesProps {
  node: Pick<ResumeNode, "type" | "listStyle" | "typography">;
  change: (
    property: "listStyle" | "typography",
    value: StyleFields | undefined,
  ) => void;
}

const families = resumeFontCatalog
  .map(({ family }) => family)
  .filter(isResumeFont);
export function StyleOverrideFields({
  node,
  change,
  inheritedFamily,
}: StyleOverridesProps & { inheritedFamily?: string }) {
  const isList = node.type === "list";
  const property = isList ? "listStyle" : "typography";
  const value: StyleFields = node[property] ?? {};
  const controls: readonly Control[] = isList ? listControls : textControls;
  const [advanced, setAdvanced] = useState(false);
  const prefix = useId();
  function update(key: StyleKey, next: StyleValue | undefined) {
    const updates = { ...value };
    if (next === "" || next === undefined) delete updates[key];
    else updates[key] = next;
    change(property, Object.keys(updates).length ? updates : undefined);
  }
  const advancedKeys = new Set<StyleKey>([
    "lineHeight",
    "letterSpacing",
    "spaceBefore",
    "tabWidth",
    "indent",
    "markerInset",
    "gap",
  ]);
  const family = typeof value.font === "string" ? value.font : undefined,
    entry = family && getGoogleFont(family);
  function render(control: Control) {
    const { key, label } = control,
      field = value[key],
      id = prefix + key;
    return (
      <CompactField
        key={key}
        htmlFor={id}
        label={label}
        hint={field === undefined ? "Inherited" : undefined}
      >
        {control.type === "select" || control.type === "toggle" ? (
          <NativeSelect
            id={id}
            aria-label={label}
            value={field === undefined ? "" : String(field)}
            onChange={(event) => {
              const selected = event.currentTarget.value;
              update(
                key,
                selected === ""
                  ? ""
                  : control.type === "toggle"
                    ? selected === "true"
                    : selected,
              );
            }}
          >
            <NativeSelectOption value="">Inherit</NativeSelectOption>
            {(control.type === "toggle"
              ? ["true", "false"]
              : control.options
            ).map((item) => (
              <NativeSelectOption key={item} value={item}>
                {item === "true" ? "On" : item === "false" ? "Off" : item}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        ) : control.type === "color" ? (
          <span className="row">
            <Input
              id={id}
              aria-label={label}
              type="color"
              value={typeof field === "string" ? field : "#000000"}
              onChange={(event) => update(key, event.currentTarget.value)}
            />
            {field !== undefined && (
              <Button
                variant="ghost"
                size="sm"
                type="button"
                onClick={() => update(key, undefined)}
              >
                Inherit
              </Button>
            )}
          </span>
        ) : control.type === "number" ? (
          <Input
            id={id}
            aria-label={label}
            type="number"
            placeholder={key === "spaceBefore" ? "Default" : "Inherit"}
            min={control.min}
            max={control.max}
            step={control.step}
            key={key + ":" + String(field ?? "")}
            defaultValue={typeof field === "number" ? field : ""}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.currentTarget.blur();
            }}
            onBlur={(event) => {
              const input = event.currentTarget,
                num = input.valueAsNumber;
              if (input.value === "" && !input.validity.badInput)
                update(key, undefined);
              else if (input.validity.valid && Number.isFinite(num))
                update(key, num);
              else input.value = typeof field === "number" ? String(field) : "";
            }}
          />
        ) : null}
      </CompactField>
    );
  }
  return (
    <div className="context-style-fields">
      <small className="muted">
        Unset properties inherit the resume design or parent block.
      </small>
      {!isList && (
        <>
          <FontPicker
            families={families}
            value={family}
            inheritedFamily={inheritedFamily}
            label="Font"
            onChange={(font) => {
              if (!font || isResumeFont(font)) update("font", font);
            }}
          />
          {family && (
            <small className="muted">
              {!entry
                ? "Font unavailable in the catalogue."
                : entry.historicalVersion
                  ? "Historical licensed static version."
                  : !pdfSupportedFamily(family)
                    ? "Color font: preview only; select a different family for PDF."
                    : ""}
            </small>
          )}
        </>
      )}
      <div className="context-style-grid">
        {controls
          .filter(
            (c) =>
              !advancedKeys.has(c.key) &&
              (!isList
                ? !["align", "italic", "underline", "strike"].includes(c.key)
                : true),
          )
          .map(render)}
      </div>
      {!isList && (
        <>
          <div className="context-style-icon-group">
            <div className="row between">
              <small>Alignment</small>
              <small className="muted">{value.align ?? "Inherited"}</small>
            </div>
            <div
              className="context-style-icons"
              role="group"
              aria-label="Alignment"
            >
              {(
                [
                  ["left", AlignLeft],
                  ["center", AlignCenter],
                  ["right", AlignRight],
                  ["justify", AlignJustify],
                ] as const
              ).map(([align, Icon]) => (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  key={align}
                  aria-label={"Align " + align}
                  title={
                    value.align === align
                      ? "Reset to inherited alignment"
                      : "Align " + align
                  }
                  aria-pressed={value.align === align}
                  onClick={() =>
                    update("align", value.align === align ? undefined : align)
                  }
                >
                  <Icon size={17} aria-hidden="true" />
                </Button>
              ))}
            </div>
          </div>
          <div className="context-style-icon-group">
            <small>Decorations</small>
            <div
              className="context-style-icons"
              role="group"
              aria-label="Text decorations"
            >
              {(
                [
                  ["italic", "Italic", Italic],
                  ["underline", "Underline", Underline],
                  ["strike", "Strikethrough", Strikethrough],
                ] as const
              ).map(([key, label, Icon]) => {
                const state =
                  value[key] === undefined
                    ? "Inherit"
                    : value[key]
                      ? "On"
                      : "Off";
                return (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    key={key}
                    aria-label={label + ": " + state}
                    title={
                      label +
                      " · " +
                      state +
                      "; click to cycle Inherit, On, Off"
                    }
                    data-decoration={state.toLowerCase()}
                    aria-pressed={value[key] === true}
                    onClick={() =>
                      update(
                        key,
                        value[key] === undefined
                          ? true
                          : value[key] === true
                            ? false
                            : undefined,
                      )
                    }
                  >
                    <Icon size={17} aria-hidden="true" />
                    <small>{state}</small>
                  </Button>
                );
              })}
            </div>
          </div>
        </>
      )}
      <Collapsible
        open={advanced}
        onOpenChange={setAdvanced}
        className="context-advanced"
      >
        <CollapsibleTrigger asChild>
          <Button type="button" variant="ghost" size="sm">
            <ChevronRight size={15} aria-hidden="true" /> Advanced{" "}
            {isList ? "list style" : "typography"}
          </Button>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div className="context-style-grid">
            {controls.filter((c) => advancedKeys.has(c.key)).map(render)}
          </div>
        </CollapsibleContent>
      </Collapsible>
    </div>
  );
}
