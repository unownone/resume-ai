"""Author a fictional corpus; none of these documents is a Resume AI export.

Only standard installed TeX packages are used. The aesthetic is inspired by
Sourabh Bajaj's MIT-licensed single-column resume (pinned upstream commit in
PROVENANCE.md). All text, layout code, fixture assets and tests below are new.
"""
from pathlib import Path
import zipfile
import argparse
import shutil

parser=argparse.ArgumentParser(description="Write the independently authored fictional source corpus")
parser.add_argument("output",type=Path)
args=parser.parse_args()
repo=Path(__file__).resolve().parent.parent
ROOT=args.output.resolve()
if ROOT.is_relative_to(repo) or (ROOT.exists() and (not ROOT.is_dir() or any(ROOT.iterdir()))):
    parser.error("Use a new empty output directory outside the repository")
ROOT.mkdir(parents=True,exist_ok=True)
for source,dest in [("fictional-resume-provenance.md","PROVENANCE.md"),("fictional-resume-font-provenance.md","FONT-PROVENANCE.md")]:
    shutil.copyfile(repo/"test/fixtures"/source,ROOT/dest)
license_text="""The MIT License (MIT)

Copyright (c) 2026 Sourabh Bajaj

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

"""
(ROOT/"UPSTREAM-LICENSE.txt").write_text(license_text)
def project(name, documentclass, style, parts):
    out=ROOT/name
    source=out/"project"
    source.mkdir(parents=True, exist_ok=True)
    entries={"fictional-resume-layout.sty":"% Independently authored test layout; see UPSTREAM-LICENSE.txt\n\\ProvidesPackage{fictional-resume-layout}[2026/12/22 fictional fixture]\n"+style.replace("\\usepackage","\\RequirePackage"),
             "main.tex":documentclass+"\n\\usepackage{fictional-resume-layout}\n\\begin{document}\n"+"\n".join("\\input{"+k.removesuffix(".tex")+"}" for k in parts if k.count("/") == 1)+"\n\\end{document}\n",
             "UPSTREAM-LICENSE.txt":license_text,
             **parts}
    # A nested project is explicitly authored, no symlinks or outside files.
    for path,content in entries.items():
        p=source/path; p.parent.mkdir(parents=True, exist_ok=True);p.write_text(content,encoding="utf-8")
    def fold(content, stack=()):
        # Only our authored static input statements are expanded to create
        # equivalent loose TeX. This is NOT a generic TeX importer.
        import re
        def replace(match):
            key=match.group(1)+".tex"
            if key in stack:raise RuntimeError("fixture recursion")
            return fold(entries[key],stack+(key,))
        return re.sub(r"\\input\{([a-zA-Z0-9/_-]+)\}",replace,content)
    loose=documentclass+"\n"+style+"\n\\begin{document}\n"+"\n".join(fold(value,(k,)) for k,value in parts.items() if k.count("/") == 1)+"\n\\end{document}\n"
    (out/"resume.tex").write_text(loose,encoding="utf-8")
    def archive(path,files):
        with zipfile.ZipFile(path,"w",compression=zipfile.ZIP_DEFLATED,compresslevel=9) as dst:
            for filename,value in sorted(files.items()):
                entry=zipfile.ZipInfo(filename,(2026,12,22,0,0,0));entry.compress_type=zipfile.ZIP_DEFLATED;entry.external_attr=0o100644<<16;entry.create_system=3
                dst.writestr(entry,value.encode())
    archive(out/"resume.zip",entries)
    # Missing content and hostile paths are never extracted or compiled.
    if name=="fictional-platform-5y":
        archive(out/"missing-required-source.zip",{k:v for k,v in entries.items() if k!="parts/roles/core.tex"})
        archive(out/"hostile-traversal.zip",{"main.tex":entries["main.tex"],"../fixture-escape.tex":"Fictional hostile path marker."})
    return out

common=r"""
\usepackage{fontspec}
\usepackage{geometry}
\usepackage{enumitem}
\usepackage{xcolor}
\usepackage{hyperref}
\definecolor{ink}{HTML}{192B3B}
\definecolor{accent}{HTML}{175B83}
\hypersetup{colorlinks=true,urlcolor=accent,linkcolor=accent,pdfborder={0 0 0}}
\setlength{\parindent}{0pt}
\setlength{\parskip}{2pt}
\pagestyle{empty}
\raggedright
\setlist[itemize]{leftmargin=14pt,itemsep=2pt,topsep=3pt,parsep=0pt,partopsep=0pt}
\newcommand{\fixtureSection}[1]{\vspace{5pt}{\large\bfseries\color{ink}#1}\par\vspace{-2pt}{\color{accent}\rule{\linewidth}{0.55pt}}\vspace{1pt}\par}
\newcommand{\fixtureRole}[2]{\textbf{#1}\hfill\textit{#2}\par}
"""
five_style=common+r"""
\geometry{letterpaper,top=0.52in,bottom=0.53in,left=0.62in,right=0.62in}
\setmainfont{Inter}
\hypersetup{pdftitle={Fictional platform engineering resume},pdfauthor={Synthetic fixture}}
"""
# The source root references a nested roles file (relative-to-root as in typical
# TeX projects). Loose variant contains identical expanded visible text.
five={
"parts/header.tex":r"""
{\Huge\bfseries\color{ink} MIRA EXAMPLE}\par
{\large Platform Engineer}\par
\href{mailto:mira@example.test}{mira@example.test}\quad
\href{https://example.test/mira?view=projects\&lang=en}{Project portfolio}\quad
Example City\par
\fixtureSection{Summary}
Backend-focused engineer with five years of experience delivering dependable multitenant services, migration tooling and developer workflows. Enjoys measurable operational outcomes and clear incident documentation.
""",
"parts/roles.tex":r"""
\fixtureSection{Experience}
\input{parts/roles/core}
""",
"parts/skills.tex":r"""
\fixtureSection{Skills}
\textbf{Languages:} Go, TypeScript, Python, SQL.\par
\textbf{Systems:} PostgreSQL, Kafka, OpenTelemetry, Kubernetes, GitHub Actions.\par
\textbf{Practices:} API design, idempotency, migration safety, observability, peer mentoring.\par
\fixtureSection{Education}
\fixtureRole{B.S. Computer Science, Fictional Institute}{2017--2021}
\fixtureSection{Projects}
\href{https://example.test/labs/replay?format=readme\&version=2}{Replay Lab} --- Demonstration of deterministic event replay, with \underline{documented recovery boundaries}.
""",
"parts/roles/core.tex":r"""
\fixtureRole{Cobalt Harbor Labs --- Platform Engineer}{Jan 2024--Dec 2026}
\begin{itemize}
\item Designed an idempotent event ingestion service for eight fictional service teams; reduced duplicate downstream writes by 35\% in load tests.
\item Introduced tenant-aware rate limits and circuit breakers, documenting failure modes and rollback paths.
\item Replaced a manual migration checklist with versioned schema validation and automated pre-deploy comparisons.
\item Built a searchable incident evidence index with structured logging, trace links and ownership tags.
\end{itemize}
\fixtureRole{Northwind Example Systems --- Software Engineer}{Dec 2021--Dec 2023}
\begin{itemize}
\item Implemented REST endpoints and worker queues in Go; added integration coverage for retry and timeout paths.
\item Tuned PostgreSQL reporting queries and introduced a cache for frequently repeated aggregate reads.
\item Partnered with support engineers to identify three recurring onboarding failures and ship guided recovery steps.
\item Led small code reviews and wrote internal guides on asynchronous jobs, logging and durable state transitions.
\end{itemize}
"""}
project("fictional-platform-5y",r"\documentclass[letterpaper,10pt]{article}",five_style,five)

ten_style=common+r"""
\geometry{a4paper,top=14mm,bottom=16mm,left=15mm,right=15mm}
\setmainfont{Noto Sans}
\newfontfamily\displayfont{Raleway}
\definecolor{sidebar}{HTML}{E7F0F5}
\hypersetup{pdftitle={Fictional senior operations resume},pdfauthor={Synthetic fixture}}
"""
ten={
"parts/header.tex":r"""
{\displayfont\Huge\bfseries\color{ink} JORDAN EXAMPLE}\par
{\Large Senior Financial Operations Lead}\par
\href{mailto:jordan@example.test}{jordan@example.test}\quad
\href{https://example.test/jordan?view=work\&year=2026}{Professional portfolio}\quad
Example City\par
\vspace{5pt}
""",
"parts/page-one.tex":r"""
\noindent\begin{minipage}[t]{0.27\linewidth}
\colorbox{sidebar}{\begin{minipage}[t]{0.91\linewidth}
\vspace{5pt}
\fixtureSection{Expertise}
Financial planning\par
Management reporting\par
Controls testing\par
Change governance\par
Data reconciliation\par
Vendor risk\par
\fixtureSection{Tools}
SQL\par Excel\par Power BI\par Python\par
\fixtureSection{Credentials}
Fictional Financial Analysis Certificate, 2022\par
\fixtureSection{Education}
B.Com. Finance\par
Example College\par 2012--2016\par
\fixtureSection{Languages}
English\par
Spanish (working)\par
\vspace{5pt}
\end{minipage}}
\end{minipage}\hfill
\begin{minipage}[t]{0.69\linewidth}
\fixtureSection{Profile}
Ten years improving reporting reliability, risk controls and cross-functional financial operations. Combines hands-on analytical work with pragmatic process leadership, coaching and governance. These results are fictional illustrations, not claims about a real employer.
\fixtureSection{Experience}
\fixtureRole{Juniper Example Partners --- Senior Lead}{2022--2026}
\begin{itemize}
\item Oversaw reporting operations across six fictional product groups and established a weekly review rhythm for data completeness, variance explanations and action owners.
\item Designed a reconciliation service-level agreement that reduced month-end review delays from four days to two in the fictional pilot.
\item Introduced a budget variance library with clear definitions, source lineage and exception routing for every reported metric.
\item Reviewed operational controls and maintained an evidence register linking each approval to its owning process.
\item Coached three analysts and developed a reusable walkthrough for recurring forecast questions and scenario assumptions.
\item Built a stakeholder feedback loop for reporting requests, balancing urgent changes against documented quality checks.
\end{itemize}
\fixtureRole{Silver Meadow Example Group --- Manager}{2019--2022}
\begin{itemize}
\item Coordinated monthly planning cycles with finance and product leads; documented assumptions and dependencies before release.
\item Created a weekly exception dashboard for invoice reconciliation and consolidated manual trackers into a repeatable workflow.
\item Improved evidence quality through formula checks, named data owners and independent peer review before distribution.
\end{itemize}
\end{minipage}
""",
"parts/page-two.tex":r"""
\newpage
\fixtureSection{Experience continued}
\input{parts/roles/earlier}
\fixtureSection{Selected initiatives}
\textbf{Forecast reliability program}\par
Built a catalog of scenario assumptions, validation cases and review deadlines. Developed a reporting cadence that made forecast changes visible to both technical and nontechnical stakeholders.
\begin{itemize}
\item Documented ownership of source feeds and created a reproducible reconciliation checklist for each scenario.
\item Introduced a documented workflow for late data corrections without overwriting approved reports or evidence.
\item Published an illustrative \href{https://example.test/jordan/forecast?doc=method\&v=1}{forecast methodology} for feedback and peer review.
\end{itemize}
\textbf{Controls and evidence roadmap}\par
Mapped high-risk controls to specific evidence, frequencies and reviewers. Created reporting templates for remediation work and surfaced exceptions during planning meetings.
\begin{itemize}
\item Designed a sampling framework that captured unusual transactions, high-risk counterparties and repeated exceptions.
\item Established a rotating quality review to help analysts detect inconsistent calculations before publication.
\end{itemize}
\fixtureSection{Professional development}
\fixtureRole{Fictional certification in financial analysis}{2022}
\fixtureRole{Data storytelling workshop, Example Academy}{2020}
\fixtureSection{Community and mentoring}
Organized six fictional analyst workshops covering spreadsheet review, plain-language reporting and responsible data handling. Maintained a \href{https://example.test/jordan/mentoring}{mentoring notebook} with sample questions and \underline{illustrative} datasets.
""",
"parts/roles/earlier.tex":r"""
\fixtureRole{Elm Bay Example Services --- Financial Analyst}{2016--2019}
\begin{itemize}
\item Prepared recurring management reports by validating account mappings and reconciling totals against the general ledger.
\item Streamlined a monthly data collection process using standardized queries and a signed-off exception log.
\item Supported annual budget planning with comparable historical tables and clear documentation of changes in assumptions.
\item Analyzed expense trends and wrote concise commentaries that helped managers identify unusual movements.
\item Improved invoice aging reports by clarifying due-date logic, status filters and recurring vendor discrepancies.
\item Built a training guide for new analysts that explained source-to-report lineage and reproducible checks.
\end{itemize}
"""
}
project("fictional-finops-10y",r"\documentclass[a4paper,10pt]{article}",ten_style,ten)
