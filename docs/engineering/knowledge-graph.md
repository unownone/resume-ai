# Personal Knowledge Graph & Grounded Resume Derivation

**Epic:** `IKR-93` (`P-IKR-4: jobOS & Resume AI roadmap`)  
**Product boundary:** Owned in `resume-ai` first, exposed over MCP so `jobOS` and any connected agent can read, match, link, and derive grounded resumes.

## 1. Product Model

A resume should be a **derivation** of what is known about a person, not a disconnected stack of rewritten copies.

- **Atomic primitives live in the Knowledge Graph:** `Role`, `Project`, `Achievement / Metric`, `Skill`, `Education`, `Story`, `Identity / Link`, and `Unsorted` notes.
- **Resumes are views:** Drafts and bullets remain editable structured trees, with toggleable presence on the graph canvas and bidirectional backlinks showing exactly which resume lines depend on each primitive.
- **Search → Link → Auto-Recreate flywheel (instead of punitive "no lies" blockers):**
  - Humans can write freely in the editor without modal walls.
  - External MCP agents are pushed to query/match existing graph nodes first and cite `grounding[]` on every claim write.
  - When a new or modified claim has no matching graph node, the system **materializes an `unverified` candidate node** (rendered with a dashed ring, matching the *Low confidence* visual state) linked to that claim. Owners then **Confirm**, **Merge / Re-link**, or **Reject** it—never silently unlinked, never fabricating truth.

## 2. Data Contract

Defined in `packages/knowledge/types.ts`, augmented onto `packages/domain/types.ts` via `types/knowledge.d.ts` (keeping `packages/domain/` unchanged so the strict template renderer fingerprint stays intact), and validated by `packages/knowledge/index.ts` + `server/resume-contract.ts`:

```ts
export type GroundingStrength = "strong" | "loose";
export type GroundingOrigin = "manual" | "auto" | "mcp" | "ai" | "import";
export type FactStatus = "verified" | "unverified";
export type FactSourceKind = "manual" | "import" | "resume_extract" | "auto_recreated" | "mcp";

export interface FactLink {
  factId: string;
  factRevision?: number;
  strength: GroundingStrength;
  confidence?: number; // 0..100
  origin?: GroundingOrigin;
  note?: string;
}
```

- **`ResumeNode.grounding?: FactLink[]`**: Supports `1..N` linked primitives per resume claim while preserving legacy `factId?: string`. `normalizeNodeGrounding()` lifts `factId` into `grounding[]` when absent and deduplicates by `factId`.
- **`KnowledgeFact` extensions** (all optional for full backward compatibility):
  - `status?: FactStatus` (`"verified"` | `"unverified"`)
  - `sourceKind?: FactSourceKind`
  - `confidence?: number` (`0..100`)
  - `tags?: string[]`
  - `entities?: string[]` (employers, tools, schools, metrics)
  - `locked?: boolean`
  - `updatedAt?: number`
- **`KnowledgeEdge` extensions**: `id?: string`, `weight?: number` (`0..1`), `auto?: boolean`. Self-loops (`from === to`) and unknown endpoints are rejected.
- **Public/export privacy invariant:** `projectVisibleNode()` and `projectVisibleNodes()` strictly strip `factId`, `grounding`, and `provenance`. Public snapshots, PDFs, Word, and LaTeX exports never expose graph metadata, unused facts, or edges.
- **Drift detection:** Because `FactLink.factRevision` pins the fact revision when linked, advancing a fact revision flags dependent resume bullets as `stale` in `factBacklinks()` so owners can review diffs per occurrence.
- **Merge & delete safety:**
  - `mergeFactsInWorkspace()` merges tags/entities into the target fact, bumps its revision, removes the source fact, remaps edges (dropping self-loops and deduplicating `(from, to, type)`), and rewrites draft `factId`/`grounding[]` references (preferring `"strong"` over `"loose"`). Refuses if a full-locked draft references the source fact.
  - `removeFactReferences()` removes touching edges and clears dangling `factId`/`grounding[]` links on unlocked drafts while **preserving all resume text** (consistent with `docs/product.md`).

## 3. Persistence & Migration `0009_knowledge_graph.sql`

Relational D1/SQLite storage keeps personal knowledge graphs fast, deterministic, offline/guest-safe, and free (a typical career graph holds 50–500 nodes). The schema keeps weighted `similarity` edges so optional vector embeddings can plug in later without redesigning tables.

Migration `migrations/0009_knowledge_graph.sql` adds:
- `knowledge_nodes` — indexed mirror of workspace facts (`uid`, `id`, `category`, `text`, `status`, `source_kind`, `confidence`, `tags_json`, `entities_json`, `locked`, `revision`, `updated_at`), indexed by `(uid, category, status)`.
- `knowledge_edges` — typed graph edges (`uid`, `id`, `from_id`, `to_id`, `type`, `weight`, `auto`, `updated_at`), `UNIQUE(uid, from_id, to_id, type)`.
- `knowledge_groundings` — reverse provenance index (`uid`, `draft_id`, `node_id`, `fact_id`, `fact_revision`, `strength`, `confidence`, `origin`), indexed by `(uid, fact_id)`.
- `knowledge_tokens` — relational inverted token-prefix index (`uid`, `fact_id`, `token`, `field`, `weight`), indexed by `(uid, token)` and scored deterministically across `category` (`2.5`), `entities` (`2.2`), `tags` (`2.0`), and `text` (`1.0`) with exact-match bonus (`+1.5`). Uses standard idempotent `CREATE TABLE/INDEX IF NOT EXISTS` statements to satisfy `scripts/d1_migrate.py` automated migration guardrails (no `VIRTUAL TABLE` or `TRIGGER`).
- `knowledge_ai_usage` — daily global + per-user quota ledger (`bucket_day`, `scope`, `calls`, `neurons`, `updated_at`) for the zero-billing Workers AI circuit breaker (`IKR-99`).
- **Workspace cleanup:** Handled in application code via `deleteKnowledgeIndexForUid(db, uid)` across `knowledge_tokens`, `knowledge_groundings`, `knowledge_edges`, and `knowledge_nodes`.

**Rollout & rollback safety:** `server/knowledge-index.ts` catches `no such table` errors so unmigrated D1 instances degrade gracefully until Migration `0009` is applied. Local SQLite (`server/local-db.ts`) runs `0009` automatically. Every query scopes strictly by `uid`.

## 4. Two-Tier Linker & Classifier

1. **Tier 1 — Deterministic Linker & Structural Classifier (`IKR-95`, always on, free, offline/guest-safe):**
   - Infers category from resume section/block context and lexical cues (dates, `%`/`$`/`×` metrics, tools, employers).
   - Scores matches via FTS5 + token/number/date/entity overlap (`0..100%` confidence).
   - Links high-confidence matches; otherwise materializes a categorized `unverified` candidate node (`sourceKind: "auto_recreated"`).
   - Generates heuristic `similarity` and `tag_or_entity` edges.
   - Powers 1-click "Extract to Graph" decomposition for existing and imported resumes.
2. **Tier 2 — Optional Free Cloudflare Workers AI Semantic Classifier (`IKR-99`, opt-in):**
   - Uses Cloudflare Workers AI's free daily allocation (10,000 free neurons/day) behind an opt-in `AI` binding and explicit user consent.
   - **Hard zero-billing circuit breaker:** Atomic pre-reservation against `knowledge_ai_usage` blocks calls well below the free daily cap (e.g., 6,000 estimated neurons/day global and 25 calls/day per user) and falls back cleanly to Tier 1 so charges are impossible.
   - Never logs resume text or retains raw prompts.

## 5. UI & Visual Specification (`IKR-96`, `IKR-97`)

**100% `@unownone/destiny`-driven UI:** All production UI for `IKR-96` and `IKR-97` must be composed exclusively from `@unownone/destiny` components and canonical `.destiny` / `.destiny.dark` CSS custom properties — zero raw HTML controls (`<button>`, `<input>`, `<textarea>`, `<select>`, `<label>`, `<dialog>`, `<progress>`, `<table>`) and zero direct `@radix-ui/*` or third-party UI imports. Enforced by `npm run audit:destiny`. If a reusable primitive is missing, add it to `unownone/destiny` first. See the exact component map in [`docs/design/knowledge-graph.md`](../design/knowledge-graph.md).

Adapted from Denys Sergushkin's [Design Case Study #9 — Knowledge Graph](https://dribbble.com/shots/27796641-Design-Case-Study-9-Knowledge-Graph) onto Resume AI's light/dark Destiny design tokens:

- **Top bar:** `Graph | List | Categories` switcher, command-palette search trigger (`Find a fact, skill, company, or resume…`), layer toggles (`Clusters`, `Links`, `Similarity`, `Tags & Skills`, `Resumes`), and `Fit`.
- **Spatial canvas:** Organic translucent cluster hulls wrapping circular hub + satellite nodes scaled by connectivity.
- **Edge taxonomy:**
  - **Solid hairline:** explicit links & resume derivations.
  - **Dashed line:** similarity / semantic relatedness.
  - **Dotted line:** shared tags, skills, or entities.
- **Node states:** Selected node focus ring; **dashed ring** for `unverified` / `auto_recreated` / low-confidence nodes.
- **Right-hand Inspector drawer (~320px):** Source kind, category dot, confidence progress bar, lock state, **Confirm / Merge / Reject** verification controls, tags/entities, and **Derived Resumes** backlinks (with stale revision markers).
- **Floating legend + interaction hint + `Needs review` queue filter.**
- **Editor integration (`IKR-97`):** Quiet inline link chip on editable blocks, 1-click `Confirm / Link / Merge / Promote` popover, stale-fact drift diff banner, "Extract resume to Knowledge Graph" action, and "Derive from Graph" composer.

## 6. MCP Toolset & Agent Workflow (`IKR-98`)

- **Reads (`read` scope):** `knowledge_graph`, `knowledge_search`, `knowledge_match`
- **Writes (`write` scope):** `fact_save` (enriched), `fact_verify`, `fact_merge`, `edge_save`, `edge_delete`, `resume_extract_facts`, `resume_derive`
- **Grounded write flywheel:** `draft_save`, `block_propose`, and `selection_propose` push agents to include `grounding[]`; any ungrounded claim runs server-side Search → Link → Auto-Recreate, creating `sourceKind: "mcp"`, `status: "unverified"` nodes for owner review.

## 7. Phased Ticket Breakdown

| Ticket | Phase | Scope |
| --- | --- | --- |
| `IKR-93` | Epic | Personal Knowledge Graph & Grounded Resume Derivation |
| `IKR-94` | 1 | Domain model, multi-fact grounding & D1/SQLite persistence (Migration `0009`, `knowledge_tokens`) |
| `IKR-95` | 2 | Deterministic linker, structural classifier & resume-to-graph decomposer |
| `IKR-96` | 3 | Knowledge Graph spatial UI, cluster canvas, list/category views & inspector drawer |
| `IKR-97` | 4 | Editor grounding UX: inline link chips, popover, drift diff & extract-to-graph |
| `IKR-98` | 5 | MCP tools, grounded write flywheel & updated agent skills |
| `IKR-99` | 6 | Free Cloudflare Workers AI semantic classifier & hard zero-billing safety guard |
