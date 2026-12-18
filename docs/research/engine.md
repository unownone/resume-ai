# Resume layout and export • research decision brief

**Status** — Candidate for a post-review experiment. No renderer selected or deployed. Package sizes below are measurements. Performance numbers are proposed acceptance criteria.

## Recommendation

Start with **Forme in a dedicated browser worker and the hosted MCP runtime**. Generate a text PDF and layout metadata in one pass. Show those exact PDF bytes with PDF.js and download those same bytes for that revision. This removes a whole class of bugs where a browser fits one page but the exported file spills onto a second page. React owns editable blocks and accessible controls. The PDF owns line breaks. The CRUD service has no layout responsibilities.

[Reactive Resume](https://github.com/AmruthPillai/Reactive-Resume#readme) documents a working precedent for browser and server Forme, PDF.js previews, MCP, and Workers. Its [PDF package](https://github.com/AmruthPillai/Reactive-Resume/blob/main/packages/pdf/package.json) is useful for integration research. Its infrastructure and product model need not become ours. [Forme](https://github.com/formepdf/forme) provides shaping, pagination and embedded fonts. Its [browser](https://github.com/formepdf/forme/blob/main/packages/core/src/browser.ts) and [Worker](https://github.com/formepdf/forme/blob/main/packages/core/src/worker.ts) entries handle WASM differently. Initialize the latter with Wrangler's precompiled module. Confirm identical layout in both environments before adoption.

| Alternative | What it buys | Deciding test |
| --- | --- | --- |
| [React PDF](https://react-pdf.org/advanced) + PDF.js | Established React primitives, explicit page breaks, wrapping, browser and Node outputs | Run the same fixtures if Forme misses targets. Verify Worker bundling, complex scripts and block geometry access. |
| HTML/CSS + [Chromium PDF](https://pptr.dev/api/puppeteer.pdfoptions) | Familiar native editing, CSS print controls | Reference output for experiments. Matching fonts, print settings, engine versions and pagination across devices is expensive. Hosted Chromium adds startup and compute. |
| Direct LaTeX compilation | Closest reproduction of a specific supported TeX project with its original toolchain | Use trusted fixtures offline to evaluate import fidelity. Arbitrary user TeX requires isolation, package management and resources incompatible with our lightweight edit loop. |

## One document, two callers

1. Resolve the requested immutable revision of resume JSON, template JSON, section order, locale, paper and font manifest. Assign stable IDs to sections, entries and bullets. Apply overrides in order from document defaults through section, entry and span. Explicit reset restores inheritance. Template changes preserve unknown sections in a generic flow. Show unmapped content before accepting a switch.
2. Compile to typed blocks such as stack, columns, row, rich text, list, rule and link. Constrain widths and gaps, support wrapping, anchors, keep-with-next and page breaks. Indicate unsupported constructs by source location. Keep the compiler independent of React DOM, D1, R2 and MCP. Bind the output to Forme through a replaceable adapter.
3. Return PDF bytes, page sizes, warnings, layout boxes and revision. Verify that split nodes can be traced back to their IDs. Forme's [layout metadata](https://github.com/formepdf/forme/blob/main/packages/core/src/index.ts) need not mirror the input tree. If identity cannot be recovered reliably, keep dragging in the ordered block editor and omit canvas hit targets until solved.
4. In React, update text immediately. Coalesce typing for 80 ms, allow one active render and one replaceable pending request, discard stale revisions, and keep the previous page visible with a pending indicator. Reuse the initialized engine, cache font bytes, transfer buffers, rasterize visible pages only with [PDF.js](https://mozilla.github.io/pdf.js/examples/), retain a text layer and cap backing resolution. Zoom and scrolling never trigger layout. Mobile folder management should fetch no renderer.
5. In MCP, use the same compiler and engine. A preview includes the revision, page count, fit warnings and requested page. Offer an [MCP Apps](https://github.com/modelcontextprotocol/ext-apps) viewer via a ui:// resource, a standard [image content block](https://modelcontextprotocol.io/specification/2025-06-18/server/tools#image-content) for image consumers, or a summary with an authenticated download resource for text-only clients. Accept explicit format and page because host capability discovery is incomplete. Generate PNG from the PDF only on demand. Test [PDFium](https://github.com/embedpdf/embed-pdf-viewer/tree/main/packages/pdfium) plus a Worker-compatible PNG encoder separately. If incompatible, isolate rasterization in a portable MCP-side process. Do not publish a private draft to make a preview.
6. Cache by owner, revision, canonical content hash, template hash, font hashes, locale and engine version. Include page and scale for bitmaps. Recheck authorization on reads. Use short-lived private derivatives only. Published links pin a separate sanitized immutable snapshot. Export requires the requested revision even when another client has edited since preview.

## Page geometry and fit

Use PDF points throughout, 72 per inch. A4 measures 210 × 297 mm or about 595.276 × 841.890 pt. US Letter measures 612 × 792 pt. [Reference page sizes](https://github.com/diegomura/react-pdf/blob/master/packages/layout/src/page/getSize.ts). Convert once at the boundary and retain fractional coordinates. A 16 mm margin on all sides leaves 178 × 265 mm on A4. Preview scale equals available CSS width divided by page width in points. Device pixel ratio changes only the backing bitmap. An 800 × 1132 RGBA buffer costs about 3.46 MiB, quadrupling at double scale.

Use pinned [Google Fonts](https://github.com/google/fonts) files and redistribution notices. Begin with static TTF faces for normal, bold and italic, plus explicit script fallbacks. Record font version, weight, style and digest. Avoid OS substitutions, synthetic bold and unpinned network CSS. Missing glyphs or faces must produce actionable diagnostics before export. Test RTL shaping, combining marks, CJK, URLs, ligatures and extraction order independently.

Default to natural pagination. Keep headings with the first entry, avoid splitting short entries, allow long bullets to continue and detect unbreakable overflow. For a requested page count, report the offending block, excess height and proposed adjustment. Try at most three bounded presets varying gaps and margins within template limits on explicit request. Show the change and require acceptance. Never silently cut text, rewrite claims, shrink below a declared minimum or scale a PDF to hide overflow.

## LaTeX compatibility

[unified-latex](https://github.com/siefkenj/unified-latex) can read and print a syntax tree but documents assumptions around macro redefinitions. [Jake's template](https://github.com/jakegut/resume/blob/master/resume.tex) uses custom four-argument headings, tables and negative spacing. [Awesome-CV](https://github.com/posquit0/Awesome-CV#readme) depends on LuaLaTeX, HarfBuzz, class files and specific fonts. A parser cannot infer all those layout semantics.

- Begin with a documented profile for sections, lists, links, emphasis, named headings, rules, page geometry and Google Font mapping. Import known macro signatures through versioned adapters. Preserve the original privately. Reject file access, shell commands, includes and recursive expansion. Bound source size, nesting, node count and parse time.
- Display exact, approximated and unsupported mappings with locations. Require review for approximations. Never drop unsupported content silently. The JSON remains editable and authoritative.
- Generate escaped LuaLaTeX with explicit font instructions and dimensions in bp. [TeX's conversion constants](https://github.com/TeX-Live/texlive-source/blob/trunk/texk/web2c/tex.web) give 72.27 TeX pt per inch versus 72 PDF bp. Test semantic round trips on the supported subset and compile trusted exports in isolated CI. Separate TeX output may wrap differently. The shared engine's PDF is the contractual visual result.

## Cost evidence and experiment

Measured by downloading npm tarballs, reading one WASM member in memory and recompressing with gzip level 6. These are **individual payload sizes**, excluding glue, viewer, fonts, PNG encoder and runtime memory.

| Package | WASM member | Raw bytes | Gzip bytes |
| --- | --- | ---: | ---: |
| [@formepdf/core 0.34.1](https://www.npmjs.com/package/@formepdf/core/v/0.34.1) | pkg-web/forme_bg.wasm | 7,701,113 | 3,444,190 |
| [@embedpdf/pdfium 2.15.1](https://www.npmjs.com/package/@embedpdf/pdfium/v/2.15.1) | dist/pdfium.wasm | 4,646,932 | 2,142,382 |

At 10 Mbit/s the Forme binary alone takes roughly 2.76 seconds to transfer before initialization. Prefetch on desktop editor intent and cache by digest. Keep PDFium out of the React bundle. [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) include 128 MB per isolate and 10 ms CPU per free HTTP invocation. Do not promise free-tier rendering. Measure actual bundle, initialization, peak concurrent memory and billed CPU on the intended plan.

**After design review**, run 3 template families × 2 paper sizes × 6 fixtures (sparse, exact boundary, one extra line, long links, mixed scripts, multi-page) in Chromium, Safari/iOS and deployed Workers. Capture cold and warm runs separately with environment, versions and font hashes. Use 30 cold starts and 100 warm single-bullet edits per representative platform. Record p50/p95, main-thread stalls, peak memory, transferred bytes, CPU and cost per 1,000 uncached renders.

- **Must pass** — MediaBox within 0.1 pt, same line and page breaks across callers, no omitted text or clipped glyphs, embedded fonts, searchable and correctly ordered extracted text, safe links and stale-preview rejection. Compare normalized PDF coordinates and rasterized diffs with antialias tolerance. Check using pdfinfo, pdffonts, pdftotext and a separate rasterizer. Include authorization and deletion tests.
- **Proposed targets** — Warm one-page edit to visible preview p95 under 250 ms desktop and 500 ms mobile including debounce. No editor main-thread task above 50 ms. Warm MCP PDF p95 under 500 ms and first-page PNG under 1 s excluding network. Stress two concurrent renders under 96 MiB total isolate memory. Report cold loads separately.
- **Decision** — Reject any candidate failing correctness. If only rasterization fails, move the bitmap adapter, retaining the shared PDF path. If warm edits exceed budget, profile compilation, shaping, PDF writing and painting separately before considering incremental layout or another engine.
