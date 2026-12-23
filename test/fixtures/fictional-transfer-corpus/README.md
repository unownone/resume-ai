# Independently authored strict transfer fixture corpus

This is the identical v1 synthetic reference set from `input-manifest.json`, not a new baseline. All six case input/reference hashes and the two rejection input hashes match the recorded canonical manifest. The independently regenerated PDFs were byte-identical after restoring the original compiler working directory. No application export is used as a reference, and no personal or public resume content was copied.

Distribution review: all source body text, structure, and examples are newly authored fictional content. The upstream MIT attribution is included as `UPSTREAM-LICENSE.txt`. The independently compiled reference PDFs contain embedded subsets of Inter, Raleway, and Noto Sans; their local OFL notices explicitly permit embedding and do not restrict the licensing of documents created with those fonts. Exact notices are included in `font-license-evidence/`. No standalone source font binaries are added here. This addendum records review of the generated reference PDFs previously held locally; the original provenance and pinned manifest bytes remain unchanged.

The two rejection ZIPs are exclusively test inputs for the bounded parser; never extract or execute them. Compile only app-generated exports in the isolated native renderer. Keep references immutable, and treat any input hash mismatch as a failure.
