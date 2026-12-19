# Google Fonts for resumes

The searchable family list is a checked-in metadata snapshot of the
[Google Fonts catalog](https://fonts.google.com/metadata/fonts). It does not
bundle thousands of font files or need a user API key. Run
`node scripts/refresh-google-fonts.mjs` to refresh the catalog before a release.
Only catalog names are accepted from the UI, MCP, saved documents and
the LaTeX interchange profile.

The core three families remain bundled. Other selected families resolve their
static variants through the same-origin API and load only faces the document
uses. The resolver asks the [Google Fonts CSS API](https://developers.google.com/fonts/docs/css2)
for static full faces and only accepts TTF/WOFF asset URLs on
`fonts.gstatic.com`. Browser preview and PDF export use those same faces.
Requests do not include resume text, account information or arbitrary URLs.
The browser contacts Google's font CDN to retrieve the selected font binaries.
If a family has no separate italic or upright face, both styles use the
available face rather than inventing browser-only outlines.

The family picker includes specialized and color families, but the PDF
renderer supports static TTF/WOFF outlines, not color-font painting.
Color families are identified as preview-only. If a static face is blocked or
unavailable, preview shows a fallback warning and PDF export asks for a
different family rather than silently embedding an unrelated font. Ability to
select a font does not guarantee coverage of all scripts, emoji, mixed
font fallback, or custom axes. LaTeX still requires installing the selected
family locally. No font files or resume text are sent to Google by MCP.
