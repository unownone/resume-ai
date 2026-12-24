# Native Word source-reviewed lexical spacing (experimental)

The planner consumes only explicitly opted-in, checksum-verified licensed historical
font assets already selected for embedding. It does not create source review
evidence. Ordinary export retains existing whitespace fallback behavior.

## Shared source contract

Consume only an actual accepted `RichTextRun.spacePt` for a literal lexical
blank. The import review must measure internal source-row word geometry against
the exact same editable row text and selected face/size, preserve natural
continuation separators, and verify actual line membership before saving. Do
not create blank widths merely to fit a desired page. Reordered, edited,
unsupported or ambiguous source rows must be re-reviewed or use natural spaces.

## Native transport

- Preserve actual lexical spaces and visible text, not tabs, hidden glyphs,
  screenshots, font scaling, or fixed page placement.
- Positive native `w:spacing` applies only to the literal space, quantized to
  legal signed twips relative to the selected installed font’s space advance.
- Pinned LibreOffice ignores negative tracking on a run containing only a
  literal blank. A negative change may instead use the terminal visible
  character plus the exact same literal blank, only after checking the full
  adjacent words' OpenType shapes before and after the split: identical glyph
  IDs, advances, offsets, font/style, hyperlink boundary and supported Latin
  text. Ligature, kerning, combining/unknown glyphs, conflicting run marks and
  unavailable exact font bytes reject rather than guess.
- Receiving apps may substitute fonts; a family/PostScript name does not prove
  version identity. The shaper must retain the exact checksum, name, font
  version and source asset. Word's native output must independently verify the
  embedded/installed face. Optional font embedding is a separate policy and
  size-constrained feature; no cap changes are justified by this planner.
- The explicit historical-font loader supplies bounded, verified assets to both
  encoder and preflight. Missing/unavailable shaping falls back to ordinary
  literal whitespace with a compatibility warning. Safe proportional body
  pitch remains available only when every local explicit blank is independently
  verified, and current glyph heights and existing body constraints hold.

## Evidence

The fictional 10-year source's right-column line starting “Introduced ...”
has nine explicit measured internal gaps around 1.843–2.003 pt. Ordinary Word
reflow placed the final word on the next line. Isolated native experiments
using the original source gaps and shaping-safe terminal-pair changes restored
the source line, with the final word's start at the same measured position
to 0.01 pt, without changing text or font size. This was a diagnostic, not
an accepted UI source review or a full-matrix pass. The existing strict
per-page RGB, structural and style requirements remain unchanged.

Actual pinned LibreOffice rendering with the licensed original 2.004 historical
font restored the last word at x518.500pt (source x518.4997), preserved 12pt
reviewed body pitch, two pages, all normalized text and four exact URI targets.
The compressed DOCX remained 813724 bytes. The full fixture remains well above
the strict visual threshold; this narrowly validates source word geometry only.
