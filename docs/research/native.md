# Native TeX baseline

Run `python3 docs/research/native.py` with Python 3.9+, TeX Live including latex-recommended, latex-extra, luatex, Latin Modern, and Poppler utilities on PATH. The script downloads [Google Fonts Lato](https://github.com/google/fonts/tree/main/ofl/lato) Regular and Bold, checks SHA-256 before loading, and works in a temporary directory. Only run the fixed synthetic input. Shell escape is off, which alone would not sandbox untrusted TeX.

The Linux development VM has AMD EPYC 9V74 CPUs and a two-core cgroup quota. Tools were pdfTeX 1.40.26, LuaHBTeX 1.18.0, TeX Live 2025/dev/Debian, and Poppler pdftoppm 26.05.0. The VM lacked luaotfload, so we unpacked [Debian texlive-luatex](https://deb.debian.org/debian/pool/main/t/texlive-base/texlive-luatex_2024.20250309-1_all.deb) in a temporary directory and pointed TEXMFHOME to its usr/share/texlive/texmf-dist. A complete TeX installation avoids that step.

Each run starts a new native process for one LaTeX pass, then a new process for first-page PNG at 96 dpi. Timings include process startup and local file I/O. They exclude font downloads, checks, network delivery and viewer paint. First means first invocation in a fresh working directory with fresh TEXMFVAR, not a cold machine. Twelve subsequent runs reuse auxiliary files and caches. Joint medians come from paired sums. These are local observations, not Worker, browser WASM, mobile or production estimates.

## Measurements

All times are milliseconds. The final complete run used LuaLaTeX first. Both files had one 595.276 × 841.89 pt A4 page, 247 whitespace-delimited words extracted by pdftotext, embedded subset regular and bold fonts with Unicode maps, and no overfull boxes or missing-character warnings. The fixture includes three jobs, nine bullets, two projects, education, skills and a mail link.

| Engine and font | First compile + PNG | Warm compile median | Warm PNG median | Warm total median | Warm total range | PDF / PNG bytes |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| LuaLaTeX, Lato | 16,099 | 5,340 | 481 | 5,824 | 3,329–11,435 | 36,791 / 129,039 |
| pdfLaTeX, Latin Modern Sans | 1,115 | 905 | 469 | 1,422 | 848–2,295 | 55,093 / 117,974 |

An earlier pdfLaTeX-only run before loading the extra TeX tree measured 349 ms warm compilation, 261 ms warm PNG and 624 ms paired median. Large observed variation, differing fonts and the user-space TeX tree prevent isolating the engine effect. The simpler pdfLaTeX case is a control and does not implement Google Fonts. Recheck with a normal system install on an idle target laptop.

**Takeaway** — Even the faster run missed the proposed 250 ms desktop preview target. Keep fresh-process TeX compilation outside the typing loop. Measure direct PDF display separately from PNG creation and rasterize only for clients needing images. This experiment does not rule out a persistent TeX engine, nor establish the speed of any alternative.
