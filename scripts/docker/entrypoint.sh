#!/usr/bin/env bash
set -uo pipefail
mkdir -p "$HOME" /tmp/resume-ai-run /results
cd /tmp/resume-ai-run || exit 1
tar -xf /input/source.tar || exit 1
cmp package-lock.json /opt/deps/package-lock.json || exit 1
cmp package.json /opt/deps/package.json || exit 1
cmp scripts/fidelity-requirements.txt /opt/deps/fidelity-requirements.txt || exit 1
cp -r /opt/deps/node_modules . || exit 1
CHROME="$(find "$PLAYWRIGHT_BROWSERS_PATH" -type f -name chrome-headless-shell | head -1)"
[[ -n "$CHROME" && -x "$CHROME" ]] || exit 1
export CHROME RESUME_NATIVE_LATEX=1 TRANSFER_EDITOR_SCREENSHOTS=1
export SCENE_REPORT_DIR=/results/local-scene-report
export PDF_STYLE_DIAGNOSTIC_ARTIFACTS=/results/style-report
export PDF_BODY_DIAGNOSTIC_ARTIFACTS=/results/body-report
export PDF_MEASURED_ARTIFACTS=/results/measured-report
export MATRIX_LAYOUT_DIR=/results/public-layout SOURCE_DATE_EPOCH=1735689600 FORCE_SOURCE_DATE=1
{
  node --version; npm --version; python --version; "$CHROME" --version
  lualatex --version | head -1; pdflatex --version | head -1
  libreoffice --version; python -m pip freeze
} > /results/environment.txt
for f in fontspec.sty geometry.sty xcolor.sty ulem.sty hyperref.sty; do kpsewhich "$f" || exit 1; done
fail=0
check(){ local name="$1"; shift; echo "=== $name ==="; if "$@"; then echo "PASS $name" | tee -a /results/summary.txt; else echo "FAIL $name" | tee -a /results/summary.txt; fail=1; fi; }
browser(){ check "$1" node scripts/ci-browser.mjs "$1"; }
: > /results/summary.txt
mode="${1:-focused}"; shift || true
case "$mode" in
 matrix)
   check native-fonts python scripts/materialize-native-test-fonts.py "$HOME/.local/share/fonts/resume-ai"
   (( fail == 0 )) || exit "$fail"
   check refresh-fonts fc-cache -f
   check strict-gate-controls python -m unittest discover -s scripts -p 'test_fidelity*.py'
   check consistent-raster-controls python -m unittest discover -s scripts -p 'test_consistent_raster*.py'
   check strict-transfer-matrix python scripts/run-transfer-corpus.py test/fixtures/fictional-transfer-corpus/input-manifest.json /results/strict-transfer --trusted-fictional-downloads
   ;;
 browser)
   (( $# > 0 )) || exit 2
   for suite in "$@"; do [[ "$suite" =~ ^[a-z-]+$ && -f "scripts/$suite.mjs" ]] || exit 2; browser "$suite"; done ;;
 focused|full)
   check typecheck npm run typecheck
   check destiny npm run audit:destiny
   check unit npm test
   if [[ -f packages/latex/portable.test.ts ]]; then check native-tex node --test packages/latex/portable.test.ts; fi
   if [[ -f test/docx-export.test.ts ]]; then check native-docx-unit node --test test/docx-export.test.ts; check native-docx /usr/local/bin/docx-native.sh; fi
   check python-link-fidelity python -m unittest discover -s scripts -p 'test_fidelity_link_findings.py'
   check python-docx-structure python -m unittest discover -s scripts -p 'test_validate_docx_structure.py'
   check python-consistent-raster python -m unittest discover -s scripts -p 'test_consistent_raster*.py'
   for suite in import-review-checks pdf-editor-import-checks import-warning-review-checks source-section-break-checks source-continuation-browser-checks source-continuation-raw-pdf-checks pdf-role-suggestion-checks pdf-measured-import-checks portable-role-source-checks portable-section-source-checks portable-zip-reimport-checks portable-zip-canonical-checks pdf-positioned-scene-checks pdf-known-style-dense-checks pdf-body-rhythm-dense-checks pdf-size-dense-checks; do
     [[ ! -f "scripts/$suite.mjs" ]] || browser "$suite"
   done
   if [[ -f test/fixtures/fictional-public-layout.tex && -f scripts/transfer-public-layout-checks.mjs ]]; then
     mkdir -p "$MATRIX_LAYOUT_DIR"
     pdflatex --version >"$MATRIX_LAYOUT_DIR/renderer.txt"
     check reference-pdflatex bash -c 'src="$PWD/test/fixtures/fictional-public-layout.tex"; cd "$MATRIX_LAYOUT_DIR" && pdflatex -no-shell-escape -interaction=nonstopmode -halt-on-error "$src" && sha256sum "$src" fictional-public-layout.pdf > checksums.txt'
     browser transfer-public-layout-checks
     check strict-public-layout python scripts/check-transfer-public-layout.py "$MATRIX_LAYOUT_DIR"
   fi
   if [[ "$mode" == full ]]; then
     check build npm run build
     check all-browser npm run test:browser
     check synthetic-fidelity node scripts/run-resume-fidelity.mjs synthetic /results/fidelity-synthetic
     check visual-fidelity node scripts/run-resume-fidelity.mjs visual /results/fidelity-visual
   fi ;;
 *) echo "Unknown mode: $mode" >&2; exit 2 ;;
esac
if [[ -d transfer-editor-screenshots ]]; then cp -r transfer-editor-screenshots /results/; fi
exit "$fail"
