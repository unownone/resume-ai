# Local PDF import evidence

Using the optional PyMuPDF dependency from the fidelity environment, run:

```sh
python scripts/extract-pdf-evidence.py path/to/source.pdf > private-evidence.json
python -m unittest discover -s scripts -p test_pdf_import_evidence.py
```

The command reads one local file, performs no network requests, times out after 20 seconds, and rejects invalid, repaired, encrypted, unsupported blank and over-budget documents. Keep its output private. Pass **only** its `evidence` object to `import_stage`; stage does not save or publish anything. The accepted manifest remains capped at 60 rows. Split large sources deliberately rather than silently truncating any content.

Page diagnostics keep text and shape geometry, observed subset-normalized face names, font size/style/color, and image placement metadata; vector and image records are not staged as editable elements. Links attach only where the annotation matches glyph geometry; unsupported actions and uncertain multicolumn/rotated order are reported. Heading/bullet detection is conservative. This slice does not recover native image pixels as assets, verify font substitutions, infer employer/title/date groups, or claim preview/PDF fidelity. Review the extracted order and metadata before saving. Production browser integration and save/reload comparison remain separate.
