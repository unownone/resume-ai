# Authored fictional resume corpus, fixture v1

All names, employers, addresses, experience, metrics, projects and achievements are fictional. URLs use .test reserved domains. No resume content is copied from any real person or public resume.

The layout (compact headings with thin rules, right-aligned dates, concise experience bullets) is inspired by the public MIT-licensed **Sourabh Bajaj resume template**. Only its preamble through line 90 was inspected, not the resume's personal body. All TeX in these fixtures was newly authored; the two-page left sidebar, separate accent, mixed fonts, and local nested project structure are authored variants. The upstream license text is included for clear attribution and redistribution.

Verified primary-source references:
- [Repository at exact commit 7b70fe14876f97180034787f2a7f661597416a17](https://github.com/sb2nov/resume/commit/7b70fe14876f97180034787f2a7f661597416a17)
- [MIT license](https://github.com/sb2nov/resume/blob/7b70fe14876f97180034787f2a7f661597416a17/LICENSE) (Git blob SHA-1 cfcf91d5f9a5bad311cb46377b8f9b1d0bcc4560, Copyright 2026 Sourabh Bajaj)
- [Template source](https://github.com/sb2nov/resume/blob/7b70fe14876f97180034787f2a7f661597416a17/sourabh_bajaj_resume.tex#L1-L90) (Git blob SHA-1 07fdbe35ea12fbc0216056670d4948c973f5d0d6)

Independently compiled reference PDFs use only installed static fonts (Inter, Noto Sans and Raleway) and standard TeX packages, with LuaLaTeX shell escape explicitly disabled. No font binaries redistributed and no upstream author code was executed. PDF person/author metadata is fictional. ZIP archives are deterministically constructed from authored local TeX fragments; hostile controls are kept as archives and never extracted or compiled.

The source manifests record SHA-256 for input and native reference. A matrix runner must import each source using its actual production entry point, save an exact revision, capture its preview, download PDF/ZIP/DOCX and native-render separately before producing a parity report. These fixtures alone are not a parity pass.

## Reproduce independently

Use a new empty output directory outside the checked-out repository. Install trusted LuaLaTeX (the measured build used LuaHBTeX 1.18.0 / TeX Live 2025), standard packages named in source, named Inter/Noto Sans/Raleway fonts and Python PyMuPDF + NumPy. Verify installed font bytes against `fictional-resume-font-provenance.md`. Do not download or execute untrusted templates. The native builder validates exact archive contents against our known generated project before extracting it and always disables shell escape.

```sh
OUTPUT=/tmp/fictional-resume-corpus-new
python3 scripts/prepare-fictional-resume-inputs.py "$OUTPUT"
bash scripts/build-fictional-resume-references.sh "$OUTPUT" fictional-platform-5y
bash scripts/build-fictional-resume-references.sh "$OUTPUT" fictional-finops-10y
node scripts/inspect-fictional-resume-inputs.mjs "$OUTPUT"
python3 scripts/inspect-fictional-native-references.py "$OUTPUT"
```

Compare resulting source hashes and the page-wise text/annotation/size/raster findings against `fictional-resume-input-manifest.json`. Native PDFs are kept outside the repository; their hashes are the measured local reference, not a promise that another toolchain will produce the same bytes or even the same wrap. Do not overwrite an old expected reference or count a regenerated differing reference as a pass. A deliberately changed reference requires new provenance/version and documented review. ZIP and loose source references are separately compiled; in observed 10-year case their normalized word sequences and URLs are identical, but rendering differs from one another. Keep the appropriate independently native-rendered reference for each input rather than treating one as interchangeable.

The input manifest contains only source artifacts, not saved editor previews or exports. Run the transfer matrix capture/native export/check steps separately; genuine differences remain visible until fixed.
