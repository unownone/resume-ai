import { dateSizePt } from "../packages/domain/date-typography.ts";
import { edgeMarginMm, nameSizePt, pageMarginKeys } from "../packages/domain/page-design.ts";
import GoogleFontPicker from "./GoogleFontPicker.tsx";
import { Button, Input, Label, NativeSelect, NativeSelectOption, Slider } from "@unownone/destiny";
import React, { useState } from "react";
import { Check, Search } from "lucide-react";
import { TemplatePreview } from "./Preview.tsx";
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
const designKeys: (keyof ResumeDesign)[] = [...Object.keys(base) as (keyof ResumeDesign)[], ...pageMarginKeys, "nameSize"];
function DecimalOverride({ label, value, fallback, unit, min, max, onCommit }: {
  label: string; value?: number; fallback: string; unit: string; min: number; max: number;
  onCommit: (value: number | undefined) => void;
}) {
  return <Label>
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
        if (!input.validity.valid) { input.value = value?.toString() ?? ""; return; }
        const next = input.value.length ? input.valueAsNumber : undefined;
        if (next !== value) onCommit(next);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); }
      }}
    />
  </Label>;
}
export function Design({ value, change }: { value: Partial<ResumeDesign>; change: (patch: Partial<ResumeDesign>) => void }) {
  return (
    <div className="stack">
      <GoogleFontPicker value={value.font} onChange={(font) => change({ font })} />
      {([
        ["size", "Type size", 8, 20, "pt"],
        ["gap", "Section gap", 0, 40, "pt"],
        ["margin", "Margins", 6, 35, "mm"],
      ] as const).map(([k, name, min, max, unit]) => (
        <Label key={k}>
          <span className="row between">
            {name}
            <strong>
              {value[k] ?? base[k]} {unit}
            </strong>
          </span>
          <Slider
            aria-label={name}
            min={min}
            max={max}
            value={[value[k] ?? base[k]]}
            onValueChange={([next]) => change({ [k]: next })}
          />
        </Label>
      ))}
      <details>
        <summary>Exact name size and page edges</summary>
        <div className="stack">
          <DecimalOverride label="Name size" value={value.nameSize} fallback="Template default" unit="pt"
            {...nameSizePt} onCommit={(nameSize) => change({ nameSize })} />
          {pageMarginKeys.map((key) => <DecimalOverride key={key} label={key.slice(6) + " margin"}
            value={value[key]} fallback={String(value.margin ?? base.margin)} unit="mm" {...edgeMarginMm}
            onCommit={(next) => change({ [key]: next })} />)}
        </div>
      </details>
      <details>
        <summary>Role dates</summary>
        <div className="stack">
          <DecimalOverride label="Date size" value={value.typography?.date?.size} fallback="89% of role size"
            unit="pt" {...dateSizePt}
            onCommit={(size) => change({ typography: { ...value.typography, date: { ...value.typography?.date, size } } })} />
          <Label>
            Date style
            <NativeSelect value={value.typography?.date?.italic === undefined ? "default" : value.typography.date.italic ? "italic" : "regular"}
              onChange={({ currentTarget }) => change({ typography: { ...value.typography, date: {
                ...value.typography?.date, italic: currentTarget.value === "default" ? undefined : currentTarget.value === "italic",
              } } })}>
              <NativeSelectOption value="default">Default (italic)</NativeSelectOption>
              <NativeSelectOption value="regular">Regular</NativeSelectOption>
              <NativeSelectOption value="italic">Italic</NativeSelectOption>
            </NativeSelect>
          </Label>
        </div>
      </details>
      <div className="row">
        {([
          ["paper", "Paper", ["A4", "Letter"]],
          ["align", "Heading", ["left", "center"]],
        ] as const).map(([k, name, values]) => (
          <Label className="grow" key={k}>
            {name}
            <NativeSelect
              value={value[k]}
              onChange={(e) => {
                const selected = values.find((v) => v === e.target.value);
                if (selected) change({ [k]: selected });
              }}
            >
              {values.map((x) => (
                <NativeSelectOption key={x} value={x}>
                  {title(x)}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Label>
        ))}
      </div>
      <Label>
        Accent color
        <Input
          type="color"
          value={value.color}
          onChange={(e) => change({ color: e.target.value })}
        />
      </Label>
    </div>
  );
}
export const Sample = React.memo(function Sample({ design }: { design: ResumeDesign }) {
  return (
    <div
      className={"sample" + (design.paper === "Letter" ? " letter" : "")}
      aria-hidden="true"
    >
      <TemplatePreview design={design} />
    </div>
  );
});
function Template({ item, apply, active }: { item: TemplateChoice; apply: () => void; active: boolean }) {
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
  | { value: Partial<ResumeDesign>; change: (design: Partial<ResumeDesign>) => void; children?: never }
  | { value?: never; change?: never; children: (item: TemplateChoice) => React.ReactNode }
);
export function TemplateBrowser({ library, value, change, children }: TemplateBrowserProps) {
  const matches = (t: TemplateChoice) =>
    value !== undefined &&
    value.layout === t.design.layout &&
    value.typography?.date?.size === t.design.typography?.date?.size &&
    value.typography?.date?.italic === t.design.typography?.date?.italic &&
    designKeys.every((k) => value[k] === t.design[k]);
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
export function Thumb({ draft }: { draft: Pick<ResumeDraft, "children" | "design"> }) {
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
