# Font management and editable-import fidelity

## Editor workflow

Design is where users choose document fonts, inspect the current family,
and revisit fonts already in use. A selection is a draft edit: it should
preview immediately, support Undo/Redo, and only persist to the account
after Save draft. The same saved revision must determine the PDF.
Fonts used for the workspace UI do not change authored document fonts.

## Next data-model increments

1. Add revisioned, stable document font references. Migrate existing family
   strings without changing appearance. Record source and concrete faces,
   and distinguish intentional fallbacks from unavailable assets.
2. Add workspace assets keyed by immutable IDs, with size and format checks,
   workspace permissions, and explicit embedding rights. Check what each
   renderer supports before promising TTF/OTF/WOFF/WOFF2, PDF embedding,
   variable axes, or glyph coverage. Keep unsupported assets discoverable
   with warnings rather than presenting substituted fonts as exact.
3. Add stable semantic tokens and a property-by-property resolver for document,
   role, section, group, element, then inline overrides. Start with independent
   dates, then extend to body, name, headings, company and role. Support
   rename/duplicate, per-property reset, and reverse usage lookup. Changing a
   colour must not break inherited font, size, or weight.
4. Run the resolver across the editor, reader, screenshot, PDF and LaTeX.
   Wait on the resolved assets, surface actual loading and substitution
   failures, and compare resolved typography and affected elements across
   revisions. MCP capabilities should expose the same validated operations;
   don't add write APIs ahead of the asset and revision models.

## Acceptance gates

Exercise a synthetic document with multiple families, weights, styles and
inline overrides through import, explicit Save, reload, preview and export.
Compare the same saved revision's embedded faces, clickable occurrences,
line positioning, physical page geometry and breaks. Report differences that
could not be preserved rather than claiming WYSIWYG for arbitrary input.
Use fictional fixtures for CI. Third-party corpus files remain local unless
reuse rights are established; personal documents never become fixtures.

The original requested scope includes reusable custom uploads, a full
font registry, generic typography tokens and overrides, variable axes,
glyph checks, and typography-aware diffs. A passing incremental test suite
does not mean these capabilities or lossless native PDF/DOCX/LaTeX import
are complete.

## First-party faces and precise block settings

The Noto Sans and Space Grotesk static families ship as pinned first-party
assets. Their manifests identify the upstream files, the bundled WOFF
hashes, and the packaged licenses. This avoids a live Google CSS dependency
for those families. Other catalog families still use the Google resolver.
This guarantees the pinned faces, not a match against every version of a
font embedded in an imported document.

The Date font can be set independently from the role title or left to
inherit it. Text style exposes optional fractional letter spacing and
local space before a block. Letter spacing inherits; space before does
not. Clearing either field restores its previous default or inheritance.
The test suite checks preview styling and the PDF text plan, and verifies
the exact pinned faces inside a selectable PDF with Google blocked.

An optional **Tab stop width** sets physical editor/PDF column spacing
for text that already contains a tab. The renderer keeps text selectable
and uses the measured second-column origin; spaces are not treated as tabs.
