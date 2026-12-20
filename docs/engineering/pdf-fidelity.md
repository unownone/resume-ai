# Resume fidelity feedback loop
This is a local verification workflow, not a claim of lossless PDF reconstruction.

## Separate the two stages
1. **Source → imported tree → saved preview.** Page and word positions from a
   source PDF inform the diagnostic import adapter. It preserves original page
   boxes when isolating the reference. It does not silently infer a date split
   inside a plain title; `draft_verify` flags a likely combined title/date by
   block ID without echoing text or writing anything. Compare the source’s
   actual geometry before moving verified title and date into separate fields.
   Missing source fonts, extra pages, reading order and lost source links
   remain import findings, even when the export faithfully follows preview.
2. **Saved preview → PDF.** The editor and export use the same unscaled sheet,
   static paper font outlines, measured page assignment, and wrap positions.
   The PDF paints text and link annotations as vectors at measured positions,
   not as a screenshot. Anti-aliasing and PDF extraction can still differ.
   Both renders use pinned content; the test proves the saved revision before
   reading the actual PDF URL provided by the UI.

The synthetic fixture uses A4, Inter, 10 pt, 7 pt gap, 6 mm inset, left-aligned
headings and a red accent. The authored reference PDF is synthetic, generated
independently with ReportLab, and not a reconstruction of a private original.

## Run locally
Install the project dependencies and a Chromium executable. The analysis
scripts need Python 3 with `pymupdf`, `pillow`, `reportlab`, and `fonttools`.
Paths below should be outside this checkout.
 
```sh
CHROME=/path/to/chromium node scripts/run-resume-fidelity.mjs synthetic /tmp/resume-fidelity
FIDELITY_BOUNDARY=1 CHROME=/path/to/chromium node scripts/run-resume-fidelity.mjs synthetic /tmp/resume-boundary
CHROME=/path/to/chromium node scripts/run-resume-fidelity.mjs visual /tmp/resume-visual
CHROME=/path/to/chromium node scripts/run-resume-fidelity.mjs corpus /path/to/local-public-pdfs /tmp/resume-corpus
```

Use `FIDELITY_SAMPLE=hes-finance-10y` to run one public fixture. Use
`RESUME_TEST_PORT=5266` to isolate a browser run. Setting
`FIDELITY_STRICT_PIXELS=1` treats the independent raw RGB target as a hard
gate. Otherwise raw RGB and the strict result are still reported; the
separate layout gate considers the 2px ink-overlap tolerance. A raster
artifact mismatch is not automatically approved or written in as a new
baseline.

The visual matrix uses six original fixtures to exercise clickable links, the actual bold and italic font variants, underline, strike, combined decorations, photo crop and clipping, dark banners and sidebars, heading bands, paper tint, and accent edges. It compares sample pixels and whole-page ink overlap as well as PDF text and annotations.

The browser opens the same editor and export UI, and reads the offered
download Blob. The separate native-download suite still verifies the
download event, including a mobile-sized browser. Corpus JSON lists full
diagnostic differences, source and export font/style inventory, matchable
anchor offsets, link targets, dates, page changes, and raster comparisons.

## Add a public sample
In `test/fixtures/public-resume-corpus.json`, add a stable ID, primary source
URL, publisher, local input filename, verified inclusive **PDF** page range
(1-based), and experience evidence. Exclude separately labeled publisher
captions by explicit patterns, not by editing the reference pages. A sidebar
may specify a boundary fraction; truly complex reading order needs reviewed
mapping, not taller tolerances. PDF line baselines/boxes are the diagnostic
input; scanned samples without a text layer fail visibly. Isolation copies
original pages, retaining boxes, rotation, links, and annotations. Compare
physical geometry before scale-normalizing images. Collection and isolated
files have recorded hashes.

Harvard HES, EY, NMSU, NY DOL and UGA files are public examples, but no open
redistribution permission was established. Keep those PDF files, normalized
trees, renders and verbose text diffs out of the repo and public reports.
Only provenance and the synthetic fixtures are intended for version control.
The harness does not fetch public data on routine builds and never reads a
signed-in account or a private résumé.

## Remaining limitations
The diagnostic local PDF importer is not a WYSIWYG PDF-to-template editor.
Arbitrary fonts, multiple independent text columns, source-specific colors
on separate links, OCR-only pages, custom page sizes beyond A4/Letter,
gradients, advanced kerning/RTL and arbitrary non-Latin fonts are not proven.
The render-plan code uses measured geometry to keep source-derived role
dates and headings on the correct line/page; it does not retrofit old
combined title/date text or modify a saved resume.

### Hyperlink occurrence findings
The corpus comparator emits `schemaVersion: 2` and a `findings` array.
`link_occurrence_coverage` identifies the saved preview page, stable block ID,
occurrence and fragment when the exported PDF fails to retain enough clickable
area for that target. Comparison permits wrapped lines and split annotations
by checking their approximate combined coverage, not annotation count.
Older captures without geometry report `link_occurrence_unverified`.
A local `--require-render-parity` run fails on coverage errors. The link
findings do not yet establish exact source-to-preview hyperlink placement.
No private resume is used in the unit regression.

The `Resume fidelity (synthetic)` verification job runs both synthetic
comparisons on each pull request. Its downloadable artifacts contain only
fictional resumes and include screenshots, PDFs and diagnostic JSON.
The local public-corpus comparison remains separate because the collections
are not redistributable fixtures.
## Stage editable evidence before the loop

The MCP `import_stage` tool accepts a bounded, ordered evidence manifest from
an authorized source extractor: format, stable row IDs and kinds, text runs,
exactly attributed links, and optional page, date and observed font evidence.
It never opens PDF/DOCX/TeX data, executes a macro, fetches links, reads the
workspace or saves anything. The candidate can be passed to the existing
private `draft_save` flow after review. Keep the source manifest and report
private; only the candidate's children go into the draft.

Map kinds only where the source supports them. Dates with ambiguous
association stay visible and generate a warning; an explicit field or
separately positioned right-aligned cell may become a typed role date.
Annotate hyperlinks per run, not per document. Uncertain or unsupported
destinations leave the visible text intact. Font observations are reported
without silently substituting faces or implying that the real font was
identified, licensed, available, or embedded. This boundary does not
measure page fidelity, reconstruct unsupported formatting, ingest source
files, or report gaps in unprovided source evidence. Verify the exact
saved revision separately against the source and the exported PDF.

### Explicit section boundaries

For an editable imported resume, set `pageBreakBefore: true` on a top-level
section, or choose **Start on a new page** in that section's Content controls.
Use it only when the authorized source has a verified page boundary. This opt-in
is saved with the section and used by the shared web and PDF page layout for
one-column templates. It does not shrink, reorder, or discard preceding content:
if an earlier section overflows, the following section moves to the next
available page. The editor warns when a sidebar template cannot honor the
override; it retains the setting if the user returns to a one-column template.
LaTeX emits an explicit break, but line wrapping and page count can differ.

### Public reading view and published downloads

The public reader projects employer and role dates as a separate measured
span, including clearly date-shaped suffixes in older imports. Narrow
screens can put a long title over a right-aligned date. A previously
published PDF is an immutable artifact for the published revision;
deploying the reader or editing an unpublished draft does not replace it.
Generate and verify the new PDF before explicitly publishing a revision.

### Optional right-side details

A paragraph or subtitle can store a separate `trailingDetail` with a short
`text` label and an optional validated `href`. For example, an education row can
keep the degree as its editable title and the qualification as a plain detail; a
project can keep independent title and documentation links. Do not introduce an
alignment pipe or whitespace into the title. The detail inherits the row font,
size and weight; the existing link-color rule still applies to links. It belongs
to the first printed fragment of a long block and sits on its own right-aligned
line for narrow public reading. The exact page view and PDF keep it in the right
column. It is not an alternate date field and must not replace an explicit date.
Previously pinned PDFs remain unchanged until a new revision is published.

### Matching inline typography

Design → Typography can select an independent bold-text font and choose accent-only
links. The default still inherits the block font and underlines links. The settings
are document-wide, available to MCP via `design.typography.emphasisFont` and
`design.typography.underlineLinks`, and shared by the editor, public reader and PDF
export. An explicit underline mark still applies when automatic link underlines
are disabled. Verify the printed font and link destinations on the exported PDF;
the LaTeX interchange path does not reproduce the browser's inline styling.
