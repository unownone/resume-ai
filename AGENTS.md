# Working in resume-ai

Read README.md and the relevant linked documents before changing anything. The current gate is user review of the first design. Until the user approves, limit this repo to research, design artifacts, documentation and agent configuration. No app scaffolding, deployments or production data.

## Delegation

When the user requests team execution, use the project roles in .codex/agents. Start John, Lily and Dharmendra with separate file ownership. Each lead can delegate one bounded check to its paired reviewer. Use the lower-cost tier for extraction and checklists and the higher-capability tier for synthesis, design and tradeoffs. Keep the total at seven including the coordinator. If a model is unavailable, state the substitution. Do not pass credentials, private resumes or unrelated workspace context.

| Lead | Reviewer | Responsibility |
| --- | --- | --- |
| john | latex_reviewer | docs/research, engine evidence and interoperability |
| lily | ux_reviewer | docs/design, Taste Skill, visual studies and user review |
| dharmendra | security_reviewer | docs/engineering, SDLC, provider boundaries and verification |

The coordinator resolves disagreements, checks links and scope, updates the decision log and owns integration. Leads report evidence, uncertainties and next decisions. Do not claim measurements from estimates. Keep fixtures fictional. Never publish a resume or expose facts while testing.

## After approval

Record exactly what was approved and the next milestone in README.md. Preserve old review iterations. Start with the engine feasibility tests. Each feature must include the manual and MCP paths, shared validation and access checks, tests and updated skill instructions. For every handoff record what changed, what was verified, what remains uncertain and the next decision.
