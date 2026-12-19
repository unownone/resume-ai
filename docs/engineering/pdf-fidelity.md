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
