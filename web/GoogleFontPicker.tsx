import { FontPicker } from "@unownone/destiny";
import { useEffect, useState } from "react";
import {
  bundledFontNames,
  defaultFontName,
  getGoogleFont,
  resumeFontCatalog,
  isResumeFont,
  pdfSupportedFamily,
} from "../packages/fonts/catalog.ts";
import { previewRemoteFont, resumeCssFont } from "./remote-resume-fonts.ts";
import "./document-fonts.css";

const sampleText = "The quick brown fox · 0123456789";
function sampleVariant(family: string) {
  const variants = getGoogleFont(family)?.variants ?? [];
  return variants.includes("400")
    ? "400"
    : (variants.find((variant) => !variant.endsWith("i")) ??
        variants[0] ??
        "400");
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
      .then(() =>
        document.fonts.load(style + weight + " 16px " + cssFamily, sampleText),
      )
      .then(
        (faces) => {
          if (active) setResult(faces.length > 0 ? "ready" : "unavailable");
        },
        () => {
          if (active) setResult("unavailable");
        },
      );
    return () => {
      active = false;
    };
  }, [family]);
  const first = sampleVariant(family);
  if (result !== "ready")
    return (
      <small className="muted font-picker-sample" role="status">
        {result === "unavailable"
          ? "Font sample unavailable."
          : "Loading font sample…"}
      </small>
    );
  return (
    <span
      className="font-picker-sample"
      aria-label={"Font sample for " + family}
      style={{
        fontFamily: resumeCssFont(family),
        fontWeight: Number.parseInt(first, 10),
        fontStyle: first.endsWith("i") ? "italic" : "normal",
        fontSynthesis: "none",
      }}
    >
      {sampleText}
    </span>
  );
}

// The catalog is supplied to Destiny, with the bundled families first. Its
// incremental search limits mounted choices without fetching any font bytes.
const families = [
  ...new Set<string>([
    ...bundledFontNames,
    ...resumeFontCatalog.map(({ family }) => family),
  ]),
];

export default function GoogleFontPicker({
  value,
  onChange,
  inherit = false,
  sample = !inherit,
  label = inherit ? "Font" : "Google font",
  inheritLabel = "Inherit",
}: {
  value?: string;
  onChange: (font: string) => void;
  inherit?: boolean;
  sample?: boolean;
  label?: string;
  inheritLabel?: string;
}) {
  const selected = value || (inherit ? undefined : defaultFontName);
  const entry = selected ? getGoogleFont(selected) : undefined;
  return (
    <div
      className="stack google-font-picker"
      style={inherit ? { gridColumn: "1 / -1" } : undefined}
    >
      <FontPicker
        label={label}
        families={families}
        value={selected}
        allowInherit={inherit}
        inheritedFamily={
          inherit && inheritLabel !== "Inherit"
            ? inheritLabel.replace(/^Inherit /, "")
            : undefined
        }
        onChange={(next) => {
          if (isResumeFont(next)) onChange(next);
          else if (inherit && next === undefined) onChange("");
        }}
      />
      {selected && !entry && (
        <small className="muted" role="status">
          Font unavailable in the catalogue.
        </small>
      )}
      {entry?.historicalVersion && (
        <small className="muted">Historical licensed static version.</small>
      )}
      {entry && selected && !pdfSupportedFamily(selected) && (
        <small className="muted" role="status">
          Color font: preview only; select a different family for PDF.
        </small>
      )}
      {sample && entry && selected && (
        <div className="font-picker-preview">
          <FamilySample key={selected} family={selected} />
          <small className="muted">
            Variants:{" "}
            {entry.variants
              .map((variant) =>
                variant.endsWith("i")
                  ? variant.slice(0, -1) + " italic"
                  : variant,
              )
              .join(", ")}
            .
          </small>
        </div>
      )}
    </div>
  );
}
