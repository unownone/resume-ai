# Can a browser preview LaTeX in under a second?

Sometimes. On this shared two-core Linux VM with headless Chromium 156.0.8078.79, 24 of 30 warm edits produced a visible-frame proxy under one second. This was a small synthetic A4 resume with Computer Modern. The tested [tstex](https://github.com/lsd-cat/tstex) implementation is a TypeScript pdfTeX port and does not accept Google Fonts TTF directly. Its GPL terms need review before distribution. This is a feasibility measurement, not a renderer selection.

| Time from edit in ms | First local load | Warm median | Warm p95 |
| --- | ---: | ---: | ---: |
| PDF bytes ready | 4720 | 680 | 1221 |
| PDF.js canvas plus two animation frames | 5004 | 763 | 1306 |

[Raw pairs](browser-results.json) show compile and cumulative canvas times. One untimed navigation, one initial render including module imports from localhost, then 30 sequential text edits with persistent TeX and PDF.js workers. The test includes no internet transfer, typing debounce, autosave or application state updates. It verifies one page and waits for paint opportunities, without measuring physical display latency. Median rounded to nearest millisecond and p95 by nearest rank. Earlier overlapping test runs with new viewer workers were slower. Results are sensitive to machine load. The [native experiment](native.md) uses different fixtures, fonts and output stages.

## Reproduce

Copy [browser.mjs](browser.mjs) to a disposable directory. Install Chromium and set CHROME if needed. Use Node 24.

```sh
npm install --ignore-scripts @lsd-cat/tstex@0.1.0 pdfjs-dist@4.10.38 puppeteer-core@24.43.1
git clone --filter=blob:none --sparse https://github.com/lsd-cat/tstex.git
git -C tstex sparse-checkout set bundles/minimal
git -C tstex checkout 95397797f681e817c3a7c6d6aa847b0401226ea6
node browser.mjs
```

The isolated development VM required Chromium's no-sandbox flag. Use normal browser isolation on a workstation. Only compile the fixed fixture.

## Decision

Use a private link first. Keep one layout implementation for both preview and export. Test Forme with pinned Google Fonts and block geometry before selecting the engine. Keep LaTeX interchange separate. Revisit a TeX-first approach if a browser candidate meets the p95 target with Google Fonts, reliable node coordinates and a reasonable initial download on representative laptops.
