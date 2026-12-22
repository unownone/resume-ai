# Public attribution credit

Resume AI shows a visible author credit in the React UI (after hydration), not inside resume paper or PDF export.

| Surface | Placement |
| --- | --- |
| Guest and signed-in workspace | Quiet `footer.shell-attribution` below the workspace column, outside `.resume-sheet` |
| Sign-in, guest save dialog, OAuth consent, workspace errors, 404 | `GateAttribution` below card actions, separated by a top border |
| Published reader | `PublicReaderFooter` with product link (`resumes.ikr.one`) and credit line |

Visible credit copy: **Made with love by ikr.one · GitHub · jobOS · Prosume · Hire a Cat**

- `ikr.one` → `https://ikr.one/`
- `GitHub` → `https://github.com/unownone` (public profile; no link to private `unownone/resume-ai`)
- `jobOS` → `https://jobs.ikr.one/`
- `Prosume` → `https://resume.ikr.one/`
- `Hire a Cat` → `https://hire-a-cat.com/`

Product name remains **Resume AI**.

Shared markup lives in `web/Attribution.tsx` and `web/attribution.css`. SSR HTML may duplicate the credit separately (engineering-owned).