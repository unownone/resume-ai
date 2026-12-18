"""Run the fixed synthetic resume through native TeX and Poppler. Python 3.9+."""
import hashlib
import os
import re
import statistics
import subprocess
import tempfile
import time
import urllib.request
from pathlib import Path

FONTS = {
    "Regular": "d636e4683231f931eda222d588e944d082bfd3bdba02f928bee461c0f185b251",
    "Bold": "8a0aace75d33794eece4b28187bfc1df0bbd2888b5d8a56e01788c8d65d16be1",
}
TEX = r"""\documentclass[10pt,a4paper]{article}
\usepackage[margin=18mm]{geometry}
\usepackage{iftex}
\ifLuaTeX
\usepackage{fontspec}
\setmainfont{Lato-Regular.ttf}[Path=./,BoldFont=Lato-Bold.ttf]
\else
\usepackage[T1]{fontenc}
\usepackage{lmodern}
\renewcommand{\familydefault}{\sfdefault}
\fi
\usepackage{enumitem}
\usepackage[hidelinks]{hyperref}
\pagestyle{empty}
\setlength{\parindent}{0pt}
\setlist{leftmargin=15pt,topsep=3pt,itemsep=2pt,parsep=0pt}
\newcommand{\parttitle}[1]{\par\vspace{10pt}{\large\bfseries #1}\par\hrule\vspace{5pt}}
\newcommand{\role}[2]{\par\vspace{4pt}\textbf{#1}\hfill #2\par}
\begin{document}
{\LARGE\bfseries Example Candidate}\par
Product Engineer \quad London \quad \href{mailto:example@example.org}{example@example.org}
\parttitle{Profile}
Product engineer building collaborative writing tools, search systems and accessible mobile experiences.
Experienced in maintaining high volume document pipelines and mentoring cross-functional teams.
\parttitle{Experience}
\role{Senior Engineer, Example Studio}{2022 -- Present}
\begin{itemize}
\item Designed a versioned document editor with optimistic concurrency checks, allowing an agent and a human to review revisions without silently overwriting edits.
\item Introduced performance dashboards for page layout, highlighting expensive fallback font requests on lower-powered mobile devices.
\item Paired with designers to make keyboard reordering available in the block editor.
\item Led release reviews and documented rollback procedures for a shared document service.
\end{itemize}
\role{Software Engineer, Example Library}{2019 -- 2022}
\begin{itemize}
\item Built a searchable catalog that grouped duplicate documents and retained stable public links across content migrations.
\item Developed regression tests for two printable page sizes and verified text extraction after each change to the export pipeline.
\item Wrote migration guides for API clients and supported partner teams through staged rollout.
\end{itemize}
\role{Associate Engineer, Example Press}{2017 -- 2019}
\begin{itemize}
\item Maintained publication workflows across editorial teams and analyzed production issues using anonymized logs.
\item Automated link validation and added warnings for overflowing text before publication.
\end{itemize}
\parttitle{Projects}
\role{Offline Reading List}{2023}
An accessible reading queue with offline search, reading progress and optional synchronization.
\role{Type Lab}{2021}
A small tool for comparing glyph coverage and measuring paragraph wrapping across typefaces.
\parttitle{Education}
\role{Example University, BSc Computer Science}{2014 -- 2017}
\parttitle{Skills}
TypeScript, React, SQL, automated testing, accessibility, version control and documentation.
\end{document}
"""


def run(*args):
    start = time.perf_counter()
    p = subprocess.run(args, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    elapsed = (time.perf_counter() - start) * 1000
    if p.returncode:
        raise RuntimeError(p.stdout.decode(errors="replace")[-1800:])
    return elapsed, p.stdout.decode(errors="replace")


def report(label, samples):
    warm = samples[1:]
    print(label, "first / warm median / warm min / warm max (ms)",
          *(round(x, 1) for x in (samples[0], statistics.median(warm), min(warm), max(warm))))


def benchmark():
    for face, digest in FONTS.items():
        name = f"Lato-{face}.ttf"
        data = urllib.request.urlopen(
            "https://raw.githubusercontent.com/google/fonts/main/ofl/lato/" + name, timeout=20
        ).read()
        if hashlib.sha256(data).hexdigest() != digest:
            raise ValueError(f"Font digest mismatch for {name}")
        Path(name).write_bytes(data)
    Path("sample.tex").write_text(TEX)
    for engine in ("lualatex", "pdflatex"):
        print(run(engine, "--version")[1].splitlines()[0])
        compile_times, raster_times = [], []
        pdf = engine + ".pdf"
        for _ in range(13):
            elapsed, log = run(engine, "-no-shell-escape", "-halt-on-error",
                               "-interaction=nonstopmode", "-jobname=" + engine, "sample.tex")
            if "Overfull" in log or "Missing character" in log:
                raise ValueError("Inspect page overflow or font coverage")
            compile_times.append(elapsed)
            raster_times.append(run("pdftoppm", "-png", "-singlefile", "-r", "96", pdf, engine)[0])
        info = run("pdfinfo", pdf)[1]
        assert re.search(r"Pages:\s+1\b", info)
        text = run("pdftotext", pdf, "-")[1]
        assert "Example Candidate" in text and "version control" in text
        print(re.search(r"Page size:.*", info)[0], len(text.split()), "words")
        print(run("pdffonts", pdf)[1])
        print(Path(pdf).stat().st_size, "PDF bytes,", Path(engine + ".png").stat().st_size, "PNG bytes")
        report("compile", compile_times)
        report("raster", raster_times)
        report("total", [a + b for a, b in zip(compile_times, raster_times)])


if __name__ == "__main__":
    old = Path.cwd()
    with tempfile.TemporaryDirectory() as tmp:
        try:
            os.chdir(tmp)
            os.environ["TEXMFVAR"] = tmp + "/texmf-var"
            benchmark()
        finally:
            os.chdir(old)
