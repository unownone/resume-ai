# Integrity-pinned portable font faces

These are unmodified **Latin static TrueType WOFF** assets from the official
Fontsource npm package tarballs. They are redistributable under the exact
SIL Open Font License files shipped here. See
`packages/fonts/portable-bundled.json` for every source package, version,
registry package integrity, original filename, asset SHA-256, and license SHA-256.

- Inter: [@fontsource/inter 5.3.2](https://www.npmjs.com/package/@fontsource/inter/v/5.3.2).
  Its normal 400 face is `Inter-Regular`, release version 4.001
  (git-66647c0bb), units/em 2048. These exact Latin assets also back the
  existing static editor Inter face imports from the locked npm dependency.
- Raleway: [@fontsource/raleway 5.3.1](https://www.npmjs.com/package/@fontsource/raleway/v/5.3.1).
  Its normal 400 face is `Raleway-Regular`, version 4.026, units/em 1000.
  The registry tarball integrity was independently checked before copying.
  The browser's pinned static family route and portable export use the
  identical WOFF faces, without remote-font substitution.

Neither the source fixture PDFs nor their locally installed input font files
are modified. The official static WOFF versions/PostScript names/metrics are
consistent with the corresponding local fixture faces, but the Latin WOFF
subsets are not claimed byte-identical to the full upstream TTF files.
Only selected visible referenced family faces and their exact license
bytes are converted to editable portable TrueType font assets at export.
