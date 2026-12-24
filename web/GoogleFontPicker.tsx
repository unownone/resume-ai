import { Button, Input, Label, NativeSelect, NativeSelectOption } from "@unownone/destiny";
import { useEffect, useId, useMemo, useState } from "react";
import { bundledFontNames, defaultFontName, getGoogleFont, resumeFontCatalog, isResumeFont, pdfSupportedFamily } from "../packages/fonts/catalog.ts";
import { previewRemoteFont, resumeCssFont } from "./remote-resume-fonts.ts";
import "./document-fonts.css";

const pageSize = 30;
const sampleText = "The quick brown fox · 0123456789";
function sampleVariant(family: string) {
  const variants = getGoogleFont(family)?.variants ?? [];
  return variants.includes("400") ? "400" : variants.find((variant) => !variant.endsWith("i")) ?? variants[0] ?? "400";
}

function FamilySample({ family }: { family: string }) {
  const [result, setResult] = useState<"ready" | "unavailable">();
  useEffect(() => {
    let active = true;
    const entry = getGoogleFont(family);
    if (!entry) return;
    const variant = sampleVariant(family);
    const style = variant.endsWith("i") ? "italic " : "";
    const weight = Number.parseInt(variant, 10);
    const cssFamily = '"' + (entry.color ? family : family + " Resume") + '"';
    const bundled = bundledFontNames.some((name) => name === family);
    void (bundled ? Promise.resolve() : previewRemoteFont(family))
      .then(() => document.fonts.load(style + weight + " 16px " + cssFamily, sampleText))
      .then((faces) => { if (active) setResult(faces.length > 0 ? "ready" : "unavailable"); },
        () => { if (active) setResult("unavailable"); });
    return () => { active = false; };
  }, [family]);
  const first = sampleVariant(family);
  if (result !== "ready") return <small className="muted font-picker-sample" role="status">
    {result === "unavailable" ? "Font sample unavailable." : "Loading font sample…"}
  </small>;
  return <span className="font-picker-sample" aria-label={"Font sample for " + family}
    style={{ fontFamily: resumeCssFont(family), fontWeight: Number.parseInt(first, 10), fontStyle: first.endsWith("i") ? "italic" : "normal", fontSynthesis: "none" }}>{sampleText}</span>;
}

export default function GoogleFontPicker({
  value, onChange, inherit = false, sample = !inherit,
  label = inherit ? "Font" : "Google font", searchLabel = "Search Google Fonts", inheritLabel = "Inherit",
}: { value?: string; onChange: (font: string) => void; inherit?: boolean; sample?: boolean;
  label?: string; searchLabel?: string; inheritLabel?: string }) {
  const note = useId();
  const [query, setQuery] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [page, setPage] = useState(0);
  const selected = value || (inherit ? "" : defaultFontName);
  const search = query.trim().toLowerCase();
  const matching = useMemo(() => search
    ? resumeFontCatalog.filter(({ family }) => family.toLowerCase().includes(search))
    : resumeFontCatalog, [search]);
  const selectedEntry = getGoogleFont(selected);
  const browsing = !!search || showAll;
  const count = browsing ? matching.length : resumeFontCatalog.length;
  const start = Math.min(page, Math.max(0, Math.ceil(matching.length / pageSize) - 1)) * pageSize;
  const visible = browsing ? matching.slice(start, start + pageSize).map(({ family }) => family) : [...bundledFontNames];
  // Keep the current choice mounted so search and pagination don't visually
  // change the font. List controls on each block never mount the whole catalog.
  const fonts = selected && !visible.includes(selected) ? [selected, ...visible] : visible;
  return <div className="stack google-font-picker" style={inherit ? { gridColumn: "1 / -1" } : undefined}>
    <Label>
      {searchLabel}
      <Input type="search" aria-label={searchLabel} placeholder="Search by family name"
        value={query} onChange={(event) => { setQuery(event.currentTarget.value); setPage(0); }} />
    </Label>
    <Label>
      {label}
      <NativeSelect aria-label={label} aria-describedby={note} value={selected}
        onChange={(event) => {
          const next = event.currentTarget.value;
          if (isResumeFont(next) || (inherit && next === "")) {
            onChange(next); setQuery(""); setShowAll(false); setPage(0);
          }
        }}>
        {inherit && <NativeSelectOption value="">{inheritLabel}</NativeSelectOption>}
        {fonts.map((family) => <NativeSelectOption value={family} key={family} disabled={!isResumeFont(family)}>{family}</NativeSelectOption>)}
      </NativeSelect>
    </Label>
    <div className="row wrap">
      <small className="muted" id={note} aria-live="polite">
        {search ? count + " matching families" : count + " available font families"}
        {selected && !selectedEntry ? " · Font unavailable in the catalogue." : ""}
        {selectedEntry?.historicalVersion ? " · Historical licensed static version." : ""}
        {selectedEntry && !pdfSupportedFamily(selected) ? " · Color font: preview only; select a different family for PDF." : ""}
      </small>
      {!search && <Button type="button" size="sm" variant="link"
        onClick={() => { setShowAll((previous) => !previous); setPage(0); }}>
        {showAll ? "Show common fonts" : "Show all fonts"}
      </Button>}
    </div>
    {browsing && count > pageSize && <div className="row between">
      <Button type="button" variant="link" size="sm" aria-label="Previous font results" disabled={!start}
        onClick={() => setPage((previous) => previous - 1)}>Previous</Button>
      <small className="muted" aria-live="polite">{start + 1}–{Math.min(start + pageSize, count)} of {count}</small>
      <Button type="button" variant="link" size="sm" aria-label="Next font results" disabled={start + pageSize >= count}
        onClick={() => setPage((previous) => previous + 1)}>Next</Button>
    </div>}
    {sample && selectedEntry && <div>
      <FamilySample key={selected} family={selected} />
      <small className="muted">Catalog variants: {selectedEntry.variants.map((variant) =>
        variant.endsWith("i") ? variant.slice(0, -1) + " italic" : variant).join(", ")}.</small>
    </div>}
  </div>;
}
