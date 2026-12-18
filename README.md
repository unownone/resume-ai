# resume-ai

Create a resume by hand or through a connected agent. Open the same draft from either interface, tailor a private variation using verified facts, then publish a specific revision or export a PDF.

**Stage 1 · First design approved.** Work has started on the [document model](packages/domain/index.mjs) and rendering experiments. Run `node --test packages/domain/*.test.mjs`. There is no deployed editor yet. See [round two](docs/design/round-two.md) for dark mode, folders, selected-block AI edits and MCP previews.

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
