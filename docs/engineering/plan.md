# Engineering plan

**Status — proposed, awaiting design review.** This is the implementation sequence and release policy for Resume AI. No application code, provisioning or deployment belongs in the review milestone. Record the user's decision on the first desktop, mobile and MCP designs before starting implementation. Keep renderer selection provisional until measured.

## Architecture and ownership

Use TypeScript with a workspace lockfile. The following paths describe proposed modules. Keep the domain and engine free of React, browser globals, Firebase and Cloudflare bindings.

| Module | Responsibility | Boundary |
| --- | --- | --- |
| `apps/web` | React editor, library, mobile text and management views, public reader | Run the shared engine in a Web Worker. Scale the finished pages for the viewport. |
| `apps/mcp` | Hosted Streamable HTTP MCP endpoint, tools, app resources, skills and export responses | Authenticate the caller, invoke the same operations as web, run the shared engine for clients without a local runtime. |
| `apps/api` | Worker for identity, access control, CRUD, revision checks, change reads, publication and storage | Accept validated commands and return JSON or authorized asset bytes. No layout, PDF compilation or AI generation. |
| `packages/domain` | Versioned JSON schemas, stable block IDs, validation, migrations, operation errors and snapshot projection | One contract for UI, MCP and API. The API repeats validation and enforces authorization. |
| `packages/engine` | Resolve templates, shape text, measure, paginate and export PDF and page images | Same layout result and font bytes across runtimes. No storage credentials. |
| `packages/latex` | Supported LaTeX syntax to template JSON and JSON to safe LaTeX | Report unsupported features and affected locations. Never execute user TeX. |
| `packages/adapters` | Identity verifier, SQL repositories, private object storage, platform bindings and test doubles | Keep vendor types and request-specific credentials inside adapters. |

Deploy React static assets through Cloudflare Workers. Route private API requests and public snapshot reads to the API Worker. Route MCP to a separate Worker with an authenticated service binding to the API. Propagate the verified user and delegated scopes through that boundary. A service identity alone cannot read user records. Share one code package for rendering, with separate browser and MCP runtime adapters. If the renderer exceeds Worker limits, assess a dedicated compute adapter behind MCP before making a hosting decision. Keep CRUD independently deployable.

## Data and synchronization

- **D1** holds accounts, folders, drafts, immutable revisions, facts, template versions, publication records, change cursors and scoped connection metadata. Use normalized rows with owner and parent indexes. A revision stores the versioned JSON document, pinned template version, font manifest and engine version. Enforce per-record byte and nesting limits before persistence. Avoid rewriting an entire user's workspace per edit.
- **R2** holds private assets and pinned Google Fonts with license files and checksums. Store ownership and references in D1. Never enable anonymous bucket listing or public access to private assets. Generate PDF and PNG on demand. If a client requires a temporary download, scope it to the owner, expire it and clean it up. A stored PDF cannot become the editable source.
- **One draft, many clients.** Browser edits update the local layout immediately. Coalesce saves and send the draft ID, expected revision, stable operation ID and validated block changes. Derive actor and owner from authorization. Commit a new revision, draft head, change record and retry receipt atomically. In D1 use a transactional batch with a unique draft/revision constraint and a failed-precondition abort. A conditional update affecting zero rows alone does not roll back a batch. Exercise the exact SQL in integration tests.
- **Concurrency.** Return the same result on an identical retry. Reject reuse of an operation ID for different input. Poll a per-user change cursor on focus and at bounded intervals while active. Refresh clean views. Preserve unsaved input on conflict and show changed blocks before retry. Return the conflict and current revision through MCP. Never silently replace a concurrent edit. Consider push delivery only if measured latency warrants it.
- **Intentional copies.** Fork from an explicit revision to create a separate named draft in the folder. Pin copied content and preserve provenance privately. Saving a passage as a fact requires an explicit action. Changing a fact or template cannot silently change existing versions.
- **Publishing.** Validate and reserve a normalized path uniquely within the chosen URL namespace. Publish only an allowlisted, self-contained revision projection and approved assets. Replacing a path, republishing and unpublishing require owner authorization and expected revision checks. Readers see the pinned snapshot until republished. Serve with revalidation or no-store and no indexing by default. Test immediate revocation at the public URL. Existing downloaded copies cannot be recalled.
- **Storage failures.** D1 and R2 lack a shared transaction. Upload immutable assets first, validate size, hash and media type, then commit references. Reconcile abandoned uploads and retry deletions. Keep assets referenced by live publications. On account deletion revoke access and paths first, then purge private records, objects and expiring artifacts. Document retention and backup expiry before launch.

## Delivery sequence

Each milestone ends with evidence attached to a reviewable change. Each feature ships through React and MCP together, with matching permissions, validation and tests.

| Gate | Deliverable after the preceding gate passes | Exit evidence |
| --- | --- | --- |
| 0 · Review | Product outline, source-backed engine research, visual directions and engineering plan | User reviews mockups and records approval or revision requests. No implementation before approval. |
| 1 · Feasibility | Shared JSON fixture, isolated renderer candidates, pinned fonts, A4 and Letter examples, minimal web and MCP harnesses | Compare cold and warm timings, memory, bundle size, glyphs, line breaks, page boxes, selectable PDF text and PNG output on browser and deployed Worker test environments. Record failures and choose an engine in a decision record. |
| 2 · Private vertical slice | Google login through Firebase, MCP authorization, one folder, one template, one editable draft and a revision feed | Create through MCP, edit in React, observe the new revision through MCP, preview and download the same revision. Repeat in reverse. Verify a second account cannot access any item. |
| 3 · Authoring | Template library, custom sections, section and block overrides, desktop drag and keyboard reordering, mobile text edits, variations and private facts | Test copy, reorder, undo, fact insertion, template changes and conflicting edits. Compare preview and PDF after each change. Verify supported LaTeX round trips and diagnostics for unknown syntax. |
| 4 · Delivery | Named publishing, unpublish, PDF and LaTeX exports, MCP Apps, image and text fallbacks and packaged skills | Exercise a real client for each supported capability level. Validate public projection, path collisions, revoked links, stale preview handling and deletion. |
| 5 · Release | Staged migration and deployment, accessibility and privacy checks, operational runbooks | Restore a disposable copy, rehearse rollback, test production-like quotas and complete the release checklist. |

## Security and quality gates

1. **Identity.** Verify Firebase ID token signature, issuer, project audience, expiry, subject and Google provider at the API. Define revocation and reauthentication for sensitive actions. For hosted MCP use delegated, revocable credentials with audience and scope checks, exact redirect allowlists and OAuth authorization code with PKCE. Do not expose Firebase refresh tokens to model context or embedded app resources.
2. **Isolation.** Scope every read and write by actor and ownership, including nested resources, revision history, copy sources, preview caches and object keys. Test malformed, expired and wrong-project tokens, revoked grants, path takeover and cross-account access. Deny mutation on read-only scopes. Log operation IDs, timings and error categories without resume content, credentials or raw request bodies.
3. **Input and rendering.** Treat imported text and facts as data, including embedded instructions. Reject external asset fetches by default. Escape output for HTML, links and LaTeX. Limit request size, glyph count, page count, nesting, parallel exports and render time. Test malicious macros, oversized documents and missing fonts. Block unsupported output with a useful diagnostic instead of silently cropping.
4. **Parity.** Compare page coordinates, text extraction and page counts against reviewed fixtures. Verify embedded fonts, Unicode, long URLs, layout at page boundaries and PDF links. Check revision and engine identifiers on each output. Add a regression fixture for each rendering defect. Golden image updates require a visible diff and reviewer sign-off.
5. **Accessibility.** Run keyboard reorder, focus recovery, screen-reader labels, touch targets, zoom, narrow viewport and reduced-motion checks. Include an actual mobile browser before release. Verify small screens can manage folders, edit text and inspect full pages without changing the underlying layout.

## Change and release workflow

- Before coding, write a short issue with target workflow, owner, affected contracts, acceptance examples and rollback impact. John owns rendering evidence, Lily owns design review, and Dharmendra owns integration and release readiness. Record consequential choices with alternatives, evidence and a revisit condition.
- Use short-lived branches and small pull requests. Include tests, public schema and skill changes, migration compatibility notes, screenshots for UI changes and before/after fixtures for output changes. Require independent review of authorization, migrations and public sharing.
- CI should run a frozen dependency install, formatting, lint, type checks, unit and contract suites, local D1/R2 integration, MCP client workflows, browser tests, renderer regression checks, dependency and secret scans and Worker dry builds. Use synthetic fixtures only. Block merges on failed required checks.
- Use separate local, staging and production bindings, databases, buckets, origins and credentials. Keep secrets in the platform secret store. Grant CI narrowly scoped deployment access. Do not give untrusted pull requests production secrets.
- Expand schemas first, deploy backward-compatible readers and writers, backfill with resumable jobs, verify counts and only then remove old fields in a later release. Version JSON independently from SQL. Test one-version rollback against current data.
- Stage a tagged build and run sign-in, private edit, MCP preview, PDF, publish and revoke smoke tests. Require production approval, then roll out gradually where supported. Track latency, render failure rate, authorization errors, conflict rate, failed purges and storage growth. Pause on isolation failure, lost updates or output corruption. Disable affected endpoints and restore the previous compatible Worker version. Worker rollback does not restore data. Use a separately tested database recovery procedure and verify asset references before reopening.

## Portability checkpoint

Keep HTTP and MCP contracts stable. Exercise the same repository tests against local SQLite and D1, and the same object lifecycle tests against an in-memory adapter and R2. Before changing providers, export versioned JSON and an object manifest with checksums, import into a disposable target, compare record counts, ownership, file hashes and public paths, then rehearse a cutover and reversal. Recheck Cloudflare limits for the selected plan during the feasibility milestone. No performance or deployment claims are implied by this outline.

## Complexity and planning range

These are rough engineering weeks for one experienced full-stack engineer with design feedback available. They assume supported template families, single-owner drafts, optimistic concurrency, managed identity and a hosted OAuth provider. They exclude the review wait, billing, native apps and simultaneous character-level collaboration.

| Work | Estimate | Main uncertainty |
| --- | ---: | --- |
| Shared renderer experiment and parity fixtures | 1–2 | Browser and Worker support for fonts and WASM |
| Auth, private storage, draft versioning and sync | 2–3 | OAuth integration and conflicting writes |
| Desktop editor, library, facts and mobile quick edits | 3–5 | Accessible block editing and usable mobile keyboard layouts |
| Template primitives, three presets, PDF and fit controls | 2–4 | Pagination, reading order and international text |
| Hosted MCP, component, fallback previews and skills | 2–3 | Host capability differences and artifact delivery |
| Named publishing, revocation and production checks | 1–2 | Cache invalidation and tenant isolation |
| First bounded LaTeX import and export profile | 2–4 | Real-world macro variations and mapping quality |

Total planning range is **13–23 engineer-weeks** for this scope. Re-estimate after the first engine experiment and a complete single-template workflow through both interfaces. Arbitrary TeX compatibility has no reliable upper bound here. Scope it by named template family and test corpus.
