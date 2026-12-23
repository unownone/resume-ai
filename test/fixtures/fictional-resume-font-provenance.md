# Native reference font provenance

The independently compiled PDFs embed subsets of the following **local installed font files**, confirmed by the LuaLaTeX compilation logs and `pdffonts` (all embedded, subset, Unicode mapped). The installed accompanying licenses were examined. They identify Inter and Raleway as SIL OFL 1.1; Debian's Noto copyright assigns upstream Noto fonts OFL 1.1 (its Debian packaging has a separate license). Local license-text copies and hashes are kept only as evidence; original font binaries are not copied into these projects or ZIP archives.

| Native font file (actual compiler path tail) | SHA-256 |
| --- | --- |
| artifacts/inter/Inter_400Regular.ttf | a414b48aa577ef2c62ebb135341ddeef33ee26a4f5dc9f787f93c1aab08ebb50 |
| artifacts/inter/Inter_400Regular_Italic.ttf | c8c09e4bd08de7b901b4561f16ce9bb1ab3ffa420cfaef9f2a40286e14300e75 |
| artifacts/inter/Inter_700Bold.ttf | fbe825cbfc749317f57a1433d3905aa9d3f388732fd29b8e8a36f34845e3bc3e |
| artifacts/raleway/Raleway_700Bold.ttf | dc26a12a68cb78a83d13dcea38848af687b6d0260fa2df7ace13381508516ae1 |
| noto/NotoSans-Regular.ttf | 89c3c497f618fdaa0b2d1e98fef93582f28c71debd2c4a8cdf41f190ced2909d |
| noto/NotoSans-Bold.ttf | e83493c945848ecd4a9ad0f6d19164541a0d3e23a9c952304a00a46e00272ac5 |
| noto/NotoSans-Italic.ttf | 5d7618dda819443fd07301c84adcee9fe8960c873ea5e5e1f0f59db384b78082 |

The local license copies are:
- `font-license-evidence/Inter-OFL.txt`, SHA-256 5b9321a4298cfeb6b34354164a1c3afc3db114569984c502b9b35d988fd58c57, Copyright 2020 The Inter Project Authors, https://github.com/rsms/inter.
- `font-license-evidence/Raleway-OFL.txt`, SHA-256 7e946cf1171784d1015279e7dc35f827957a6b5d1f1f659ae0c98e5f5e37ed9b, Copyright 2010 The Raleway Project Authors, with Reserved Font Name “Raleway”.
- `font-license-evidence/Noto-Debian-copyright.txt`, SHA-256 075f91382875da1c4b491f1facf2586f55448705133264d98ce15cab6211b125, upstream Google Inc./Google LLC; https://github.com/googlei18n/noto-fonts.

SIL OFL 1.1 licenses permit font embedding in documents; exact byte-for-byte association of the locally installed TTFs with upstream tagged releases was not independently established. Keep generated PDFs (which contain embedded font subsets), all font evidence copies, and any native render artifacts local pending repository distribution review. The independently authored TeX source and input manifests can be versioned with the upstream template attribution; regeneration requires installed named fonts, the documented toolchain and validation of local file hashes. Do not copy font binaries into the fixture repository or claim a named font is the same byte identity without checking hashes.
