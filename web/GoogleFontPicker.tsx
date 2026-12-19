import { Button, Input, Label, NativeSelect, NativeSelectOption } from "@unownone/destiny";
import { useId, useState } from "react";
import { bundledFontNames, defaultFontName, getGoogleFont, googleFontCatalog, isResumeFont, pdfSupportedFamily } from "../packages/fonts/catalog.ts";

export default function GoogleFontPicker({
  value, onChange, inherit = false,
}: { value?: string; onChange: (font: string) => void; inherit?: boolean }) {
  const note = useId();
  const [query, setQuery] = useState("");
  const [showAll, setShowAll] = useState(false);
  const selected = value || (inherit ? "" : defaultFontName);
  const search = query.trim().toLocaleLowerCase("en");
  const matching = search ? googleFontCatalog.filter(({ family }) => family.toLocaleLowerCase("en").includes(search)) : [];
  const selectedEntry = getGoogleFont(selected);
  const defaults = [...new Set([...bundledFontNames, selected])].flatMap((name) => getGoogleFont(name) ?? []);
  // Block style popovers exist for every row; don't mount thousands of
  // options on every inactive block. Full list is one action away.
  const fonts = search
    ? selectedEntry && !matching.includes(selectedEntry) ? [selectedEntry, ...matching] : matching
    : showAll ? googleFontCatalog : defaults;
  return <div className="stack google-font-picker" style={inherit ? { gridColumn: "1 / -1" } : undefined}>
    <Label>
      Search Google Fonts
      <Input type="search" aria-label="Search Google Fonts" placeholder="Search by family name"
        value={query} onChange={(event) => setQuery(event.currentTarget.value)} />
    </Label>
    <Label>
      {inherit ? "Font" : "Google font"}
      <NativeSelect aria-label={inherit ? "Font" : "Google font"} aria-describedby={note} value={selected}
        onChange={(event) => {
          const next = event.currentTarget.value;
          if (isResumeFont(next) || (inherit && next === "")) { onChange(next); setQuery(""); setShowAll(false); }
        }}>
        {inherit && <NativeSelectOption value="">Inherit</NativeSelectOption>}
        {fonts.map(({ family }) => <NativeSelectOption value={family} key={family}>{family}</NativeSelectOption>)}
      </NativeSelect>
    </Label>
    <div className="row wrap">
      <small className="muted" id={note} aria-live="polite">
        {search ? matching.length + " matching families" : googleFontCatalog.length + " Google Fonts families"}
        {selected && !pdfSupportedFamily(selected) ? " · Color font: preview only; select a different family for PDF." : ""}
      </small>
      {!search && <Button type="button" size="sm" variant="link" onClick={() => setShowAll((previous) => !previous)}>
        {showAll ? "Show common fonts" : "Show all fonts"}
      </Button>}
    </div>
  </div>;
}
