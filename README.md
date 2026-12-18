# resume-ai

Create a resume by hand or through a connected agent. Open the same draft from either interface, tailor a private variation using verified facts, then publish a specific revision or export a PDF.

**Working local build.** The editor, OAuth MCP service and synthetic demo run locally. Cloud deployment is pending.

## Local development

Use Node 24 and npm. Run `npm ci`, `npm test` and `npm run dev`. Open the loopback URL printed by Vite. The development server uses a shared fictional account and SQLite in local.sqlite. Keep it on localhost. Set RESUME_DB to a fresh file to isolate a demo. Never use real candidate data in this mode.

The React editor autosaves content, supports keyboard and pointer reorder, templates, knowledge blocks, private forks, history, reviewed MCP edits and named public snapshots. Export PDF uses the browser print dialog. Choose Save as PDF, default scaling and CSS paper size. LaTeX import reads only global design metadata exported by this app. LuaLaTeX export requires the named Google Fonts locally.

### Reproduce the recording

Start the local demo with a new SQLite path on port 5188. With Chromium and Playwright FFmpeg available, run `node scripts/demo.mjs`. Set CHROME and DEMO_DIR to customize the executable and output. The script uses a real OAuth grant, MCP SDK and a fixed proposed edit against fictional data. Only run in isolated development environments.

### Connect an agent

Configure a Streamable HTTP client for `/mcp` on the app origin. Use OAuth authorization code with S256 PKCE and public client registration. Request `selection` to see all pending selections and propose edits. For the broader workspace request `read`, add `write` for edits and `publish` to share. Agent access lists grants and supports revocation. See [the skill](skills/resume-ai/SKILL.md) and [live tool definitions](server/service.mjs). The proposal workflow uses the user's external agent. There is no bundled LLM. Preview links require the same signed-in account.

### Cloudflare staging

Enable Google sign-in in Firebase, authorize the deployment domain, and provide VITE_FIREBASE_CONFIG as JSON in the build environment. Configure FIREBASE_PROJECT with the matching project ID in wrangler.jsonc. Create a D1 database and replace the placeholder database ID. Apply server/schema.sql and server/oauth.sql using Wrangler D1 execute with the intended environment. Build with `npm run build`, inspect `npx wrangler deploy --dry-run`, then use `npm run deploy` with authorized Cloudflare credentials. Production never enables dev login. Configure edge rate limits for registration and token endpoints before public exposure.

This first build stores JSON in D1 and generates pages on device. There is no persistent binary artifact store yet. R2 and inline MCP images are deferred. The workspace has an 850 KB JSON cap, a 30-entry recent history view and polling for changes. Direct forks support text and sibling-order comparison. Structural conflicts need manual review. Live Firebase, Cloudflare and third-party agent hosts need staging verification.


| Start here | Decision it supports |
| --- | --- |
| [Design review](docs/design/review.md) | Which desktop, mobile and agent interactions should we build? |
| [Product brief](docs/product.md) | What stays synchronized, private or public? |
| [MCP contract](docs/mcp.md) | How does an agent complete the whole workflow? |
| [Rendering research](docs/research/engine.md) | Which engine should we measure first? |
| [Browser timing](docs/research/browser.md) and [native TeX](docs/research/native.md) | Can local preview stay below one second? |
| [Delivery plan](docs/engineering/plan.md) | How will we verify and ship on Cloudflare? |
| [Team instructions](AGENTS.md) | How do we resume work across sessions? |

![Desktop editor design study](docs/design/editor.png)

![Mobile library, quick edit and MCP preview](docs/design/companion.png)

## Decision log

- **Requested** · React web and mobile web, hosted MCP, Firebase Google sign-in, Google Fonts, structured JSON, LaTeX interchange, PDF export, Cloudflare Workers, D1 and R2. Keep provider details replaceable.
- **Proposed** · A variation starts independent. A published link pins a snapshot. A copied fact retains provenance and requires an explicit refresh. A single layout engine serves web and MCP.
- **Open** · Supported LaTeX families, rendering library after measurements and acceptable layout tolerances. Record the user's design feedback here before starting implementation.
