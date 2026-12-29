# Personal Knowledge Graph & Editor Grounding Design Specification

**Issues:** `IKR-96` (Knowledge Graph UI) · `IKR-97` (Editor Grounding UX) · Epic `IKR-93`  
**Design System:** Destiny Paper (`docs/design/system.md`, `docs/design/round-two.md`)  
**Visual Reference:** Adapted from Denys Sergushkin's [Design Case Study #9 — Knowledge Graph](https://dribbble.com/shots/27796641-Design-Case-Study-9-Knowledge-Graph)  
**Engineering Contract:** [`docs/engineering/knowledge-graph.md`](../engineering/knowledge-graph.md)

---

## 1. Destiny-Driven UI Contract (Non-Negotiable)

Every interactive control and layout surface in `IKR-96` and `IKR-97` **must** come from `@unownone/destiny` and `@unownone/destiny/style.css`:

- **Zero raw HTML controls or third-party primitives:** Never author raw `<button>`, `<input>`, `<textarea>`, `<select>`, `<label>`, `<dialog>`, `<progress>`, or `<table>` tags, and never import `@radix-ui/*` or other UI kits directly. Enforced by `npm run audit:destiny` (`node_modules/@unownone/destiny/audit-ui.mjs`).
- **Missing primitive rule:** If a genuinely reusable UI control is needed during implementation, add and release it in `unownone/destiny` first instead of building bespoke controls inside `resume-ai`.
- **Spatial SVG exception:** Only the domain-specific graph geometry (`<svg role="group">` hulls, circular nodes, resume derivation cards, and edges) is rendered directly, and it **must** read exclusively from canonical `.destiny` / `.destiny.dark` CSS custom properties.
- **Prototype note:** The standalone HTML mockup artifact (`knowledge_graph_destiny_mockup.html`) is a visual/behavioral prototype only; production code uses `@unownone/destiny` components directly with zero bespoke `.dp-*` CSS token aliases.

### Exact `@unownone/destiny` Component Map

Verified against `node_modules/@unownone/destiny/dist/index.d.ts`, `workspace-controls.d.ts`, and `patterns.d.ts`:

| Surface / Feature | `@unownone/destiny` Components |
| --- | --- |
| Top workspace bar & breadcrumbs | `DocumentToolbar`, `Breadcrumb`, `Button`, `Badge`, `StatusPill` |
| View switcher (`Graph` \| `List` \| `Categories`) | `Tabs`, `TabsList`, `TabsTrigger`, `TabsContent` |
| Command-palette search (`Cmd/Ctrl+K`) | `CommandDialog`, `Command`, `CommandInput`, `CommandList`, `CommandEmpty`, `CommandGroup`, `CommandItem`, `Kbd` |
| Graph layer switches & zoom/fit controls | `Switch`, `Toggle`, `ToggleGroup`, `ButtonGroup`, `Button`, `Tooltip` |
| Right-hand Inspector drawer & mobile sheet | `ResponsiveInspector`, `KeyValueList`, `PropertyRow`, `DisclosureRow`, `Progress`, `Badge`, `StatusPill`, `Separator`, `ScrollArea`, `Alert`, `AlertDescription` |
| Modals (`+ New fact`, `Merge into…`, `Link existing`, `Extract resume` / diff preview) | `ResponsiveActionDialog`, `SplitReviewDialog`, `AlertDialog`, `Field`, `FieldLabel`, `FieldDescription`, `Input`, `Textarea`, `NativeSelect`, `NativeSelectOption`, `Checkbox` |
| `List` view | `DataTable` / `Table` (`TableHeader`, `TableRow`, `TableHead`, `TableBody`, `TableCell`) |
| `Categories` view & empty states | `Card`, `Badge`, `Empty` |
| Editor grounding (`IKR-97`) inline chip & popover | `Badge` / `StatusPill`, `Popover`, `PopoverTrigger`, `PopoverContent`, `Button`, `Alert`, `AlertDescription` |
| Notifications & `Undo` (`Reject & unlink`) | `Sonner` (toast) |

---

## 2. Surface Hierarchy & Canonical `.destiny` Tokens

All tokens are strictly scoped to `.destiny` / `.destiny.shell` and `.destiny.dark` (never overriding `:root`). Controls inherit crisp `2px` corners (`--radius`), hairline borders (`--border`), accessible input outlines (`--input`, WCAG 1.4.11 non-text contrast), tactile `--action-depth` shadows on primary CTAs, and an independent `2px solid var(--primary)` `:focus-visible` outline. Minimum readable text size is **`12px`** everywhere, including SVG `<text>` labels, badges, breadcrumbs, and legends.

| Canonical Token | Light (`.destiny`) | Dark (`.destiny.dark`) | Role |
| --- | --- | --- | --- |
| `--background` (`--bg` alias in `web/app.css`) | `#faf8f1` | `#15171c` | Primary surface: topbar, Inspector drawer, editor pane, node pills |
| `--nav` (`web/app.css` shell) | `color-mix(in srgb, var(--secondary) 55%, var(--background))` | `color-mix(in srgb, var(--secondary) 55%, var(--background))` | Quiet chrome: left navigation rail, table headers, footer, muted cards |
| `--stage` (`--secondary`) | `#ebe9e2` | `#292c33` | Recessed canvas: spatial graph stage (dot-grid), A4 preview stage |
| `--foreground` (`--ink`) | `#191a1d` | `#faf8f1` | Primary text, solid link edges, tactile shadow ink |
| `--muted-foreground` (`--quiet`) | `#53545a` | `#c2c5ce` | Metadata, hints, secondary edge lines, timestamps |
| `--primary` (`--accent`) | `#184de7` | `#8faeff` | Primary CTAs, active tabs, derivation edges, selection focus ring, stale diff accent |
| `--primary-foreground` (`--strong`) | `#ffffff` | `#15171c` | Ink placed on top of `--primary` surfaces |
| `--highlight` | `#dbe3ff` | `#303d62` | Active nav item, toggled layer chip, selected table row / bullet |
| `--border` | `#191a1d33` | `#ffffff44` | Hairline structural dividers & control borders |
| `--input` | `#777675` | `#989daa` | Form `<Input>`, `<NativeSelect>`, `<Textarea>` & search trigger borders (≥ 3:1 WCAG 1.4.11) |
| `--signal` | `#854700` | `#ffbc54` | `unverified` / `Needs review` dashed rings, badges, caution states |
| `--destructive` (`--danger`) | `#b42318` | `#ff9991` | Destructive actions (`Reject & unlink`), removed diff lines |
| `--radius` | `2px` | `2px` | Architectural control corners |
| `--action-depth` | `3px 3px 0 var(--foreground)` | `3px 3px 0 var(--foreground)` | Tactile offset shadow on primary actions & modal dialogs |

### Authored A4 Paper Rule
In **Editor grounding** (`IKR-97`), the A4 resume sheet (`#ffffff` background, `#191a1d` body ink, `#006b58` template accent from `server/seed.ts`) **always stays white in dark mode** so print fidelity and template contrast are inspected honestly against the recessed dark `--stage`. The stage caption reads **`A4 Paper Preview · 1 page`** with export privacy copy (*"PDF, Word & LaTeX strip all graph links"*).

---

## 2. Semantic Cluster Palette (7 Clusters)

Each atomic fact belongs to one of seven semantic clusters wrapped in smooth, dynamically recomputed organic translucent hulls (`convexHull` + quadratic midpoint curve smoothing). Dragging a node updates its enclosing hull live; hull labels clamp vertically to `y >= 18` so dragged nodes never clip titles above the SVG `viewBox`.

| Cluster | Light Hull Fill | Light Border / Dot | Light Label Ink | Dark Hull Fill | Dark Border / Dot | Dark Label Ink |
| --- | --- | --- | --- | --- | --- | --- |
| **Roles** | `rgba(24,77,231,0.08)` | `#184de7` | `#123bb5` | `rgba(143,174,255,0.13)` | `#8faeff` | `#c6d7ff` |
| **Projects** | `rgba(15,118,110,0.09)` | `#0f766e` | `#0b5852` | `rgba(94,214,198,0.13)` | `#5ed6c6` | `#9bf0e4` |
| **Metrics** | `rgba(133,71,0,0.09)` | `#854700` | `#6e3a00` | `rgba(255,188,84,0.13)` | `#ffbc54` | `#ffd591` |
| **Skills** | `rgba(91,61,184,0.08)` | `#5b3db8` | `#442b91` | `rgba(182,158,255,0.13)` | `#b69eff` | `#d9cbff` |
| **Education** | `rgba(38,102,48,0.09)` | `#266630` | `#1c4f24` | `rgba(130,214,140,0.13)` | `#82d68c` | `#b2edb9` |
| **Stories** | `rgba(156,46,98,0.08)` | `#9c2e62` | `#7a204b` | `rgba(245,146,191,0.13)` | `#f592bf` | `#fcc2dc` |
| **Unsorted** | `rgba(83,84,90,0.09)` | `#53545a` | `#3d3e44` | `rgba(194,197,206,0.12)` | `#a5abb8` | `#dadce2` |

**Contrast rationale:** Light label inks are darkened by 15–22% relative to stroke colors so cluster headers read at ≥ 4.5:1 over both `#ebe9e2` and tinted hulls. Dark label inks are lifted into high-luminance tints so they stay crisp over `#292c33` without neon glare.

---

## 3. Node States, Accessibility & Visual Grammar

The spatial SVG uses **`role="group"`** (not `role="img"`) so child `<g role="button" tabindex="0">` nodes remain exposed and navigable to assistive technologies. Re-rendering restores focus to the active `[data-node-id]`, and coordinate mapping uses `svgEl.getScreenCTM().inverse()` via `DOMPoint` so pointer drag and cursor-centered zoom stay locked across all aspect ratios.

Circular nodes represent atomic career primitives scaled by graph connectivity (hub nodes with degree ≥ 4 render at `r = 22px`; satellite nodes scale from `14px` to `20px`). Resume views render as distinct `2px`-corner architectural document cards showing live derived fact counts (including unverified linked facts).

| State | Visual Representation | Meaning |
| --- | --- | --- |
| **Verified fact** | Solid cluster-colored stroke (`2px` / `2.8px` hub), inner core dot, `--bg` fill, `12px` label pill | Owner-confirmed fact safe for derivation |
| **Unverified / Needs review** | Outer dashed `--signal` ring (`stroke-dasharray: 4 3`), `--signal` inner dot & label text | `auto_recreated`, `mcp`, or low-confidence candidate awaiting owner action |
| **Selected / Focused** | Outer `2.6px` solid `--accent` focus ring (`r + 7`), full opacity; unrelated nodes/edges dim to `0.18` | Active node mirrored in the Inspector drawer |
| **Locked** | Compact padlock badge anchored top-right of the node circle | Protected from destructive merges **and** `Reject & unlink` |
| **Resume derivation node** | `176×44px` `2px`-corner card with tactile offset shadow, white mini-document glyph, `--accent` border | Derived draft view (`Alder · Senior designer`, `Wren · Design systems`); mouse hover/click highlights derived subgraph (touch-safe via `pointerType === "mouse"`) |

---

## 4. Edge Taxonomy & Legend

Floating bottom-left legend on the canvas exposes the three edge encodings, matching the sub-topbar toggle switches (both collapse behind compact **`Layers`** / **`Legend`** toggles at `≤ 760px` to preserve canvas height on `360px` phones):

| Line Style | Stroke & Pattern | Layer Toggle | Meaning |
| --- | --- | --- | --- |
| **Solid** | `1.5–1.7px`, solid (`--accent` for resume derivations, `--ink` for explicit links) | `Links` | Explicit link or resume derivation edge |
| **Dashed** | `1.4px`, `stroke-dasharray: 5 4` (`--quiet`) | `Similarity` | Heuristic semantic similarity / lexical overlap |
| **Dotted** | `1.6px`, `stroke-dasharray: 2 4` (`--accent`) | `Tags & Skills` | Shared tag, skill, employer, or entity |

Hovering (mouse only) or selecting a node promotes its incident edges to `2.0–2.4px` at `0.92–0.95` opacity while dimming unrelated edges to `0.10`.

---

## 5. Workspace Shell & View Modes (`IKR-96`)

1. **Left rail (`232px`, collapses at `≤ 1170px`, `z-index: 50`):** `resume.ai` mark, `Resumes`, `Knowledge base` (active, live total fact count), `Templates`, `Agent access`, and live Review Queue shortcuts (**`Needs review (N)`** + dynamic **`Stale links`** jumping to the first currently stale bullet). Marked `inert` and `visibility: hidden` when collapsed below `1170px`; closing returns focus to the menu button.
2. **Top bar:** Mobile rail menu trigger (`≤ 1170px`), breadcrumb (`Knowledge / Personal graph`), `Needs review` pill, **`Extract resume`** (preview dialog for Tier 1 deterministic decomposition), **`+ New fact`** (primary tactile CTA opening modal creator with `maxlength="120"` title, resetting on `close`), and **Light / Dark Destiny Paper** toggle.
3. **Sub-topbar:**
   - **4-way view switcher (`role="tablist"`):** `Graph` | `List` | `Categories` | `Editor grounding` with `2px` `--accent` bottom active indicator (`aria-selected` / `aria-pressed`) and `ArrowLeft`/`ArrowRight`/`Home`/`End` navigation.
   - **Command-palette trigger (`⌘K` / `Ctrl+K`):** Opens `<dialog closedby="any">` with accessible combobox semantics (`role="combobox"`, `aria-controls="cmd-results"`, `aria-activedescendant`), filtering facts, categories, tags, entities, and resumes; closes any other open modal first and defers node focus via `requestAnimationFrame` after dismissal.
   - **Graph-mode controls:** Five layer toggle chips (`Clusters`, `Links`, `Similarity`, `Tags & Skills`, `Resumes`), **`Needs review only`** `--signal` filter chip (mirrored with a clearable banner in `List` and `Categories` views), and **`Fit`**. Collapses behind **`Layers`** at `≤ 760px`.
4. **Right-hand Inspector Drawer (`320px` desktop, bottom slide-over sheet `≤ 760px` at `z-index: 35` with scrim):**
   - Header: cluster dot, category label, close button.
   - Status badges (`Verified` / `Needs review`, `rev N`, `Locked`), title.
   - Source (`Manual`, `Extracted from resume`, `Auto-recreated`, `MCP inferred`) & Updated timestamp.
   - Confidence progress bar (clamped `0–100%`, colored `--ok` ≥ 80%, `--signal` 60–79%, `--danger` < 60%).
   - Fact detail text, **Lock fact** toggle (restores focus after re-render), Tags & Entities chips.
   - **Derived Resumes & Bullets** backlinks with `strong` / `loose` badge and **`Stale rev`** pill showing actual `linkedRevision → currentRevision`.
   - **Verification flywheel actions (`Search → Link → Auto-Recreate`):**
     - *Unverified nodes:* **Confirm fact** (flips to `verified`, removes dashed ring, updates badge count), **Merge into…** (disabled if locked or zero verified targets; preserves each bullet's pinned `linkedRevision` so real drift stays visible), **Reject & unlink** (disabled if locked; removes node & links while preserving resume text and offering a high-contrast **`Undo`** toast).
     - *Verified nodes:* **Derive into resume**, **Merge into…** (disabled when locked).
   - Persistent privacy notice: *"Public snapshots, PDF, Word, and LaTeX strip all graph metadata, grounding, facts, and edges."*
5. **List View:** Dense sortable `<table>` (`Fact`, `Category`, `Status`, `Confidence`, `Used in`, `Updated`) using semantic `<th scope="col">` buttons with `aria-sort="none|ascending|descending"`, `Intl.Collator`, numeric `data-value` comparison, keyboard-activatable Fact title `<button>` cells, live-region sort announcements, and a visible `Needs review only · Clear` banner when filtered.
6. **Categories View:** Responsive multi-column grid (`repeat(auto-fill, minmax(min(280px, 100%), 1fr))`) of cluster cards showing fact counts, review badges, mini inspect rows, `Filter in graph`, and the shared `Needs review only · Clear` banner.
7. **Toasts (`aria-atomic="false"`):** Inverted surface (`--ink` bg / `--bg` ink) with high-contrast underlined action button (`color: var(--bg)`) that pauses auto-dismiss on hover/focus when interactive (`Undo`, `Open Editor`).

---

## 6. Editor Grounding UX (`IKR-97`)

Split workspace pairing the structured editable outline (`--bg`) with the always-white A4 paper preview (`--stage`):

- **Synchronized keyboard-accessible selection:** Native `<button>` controls for both outline bullets and A4 preview hits highlight identically across both panes.
- **Quiet inline link chips on every bullet:**
  - `2 facts · Strong` (`--ok` tint)
  - `Needs review · Auto-recreated` or `Needs review · MCP inferred` (`--signal` dashed border)
  - `Stale rev · Update available` (`--accent` tint)
  - **`Stale rev + Needs review`** combined signal chip (never masks unverified state when drift is also present)
  - `Unlinked · Promote to Graph` (neutral hairline)
- **1-click anchored popover:** Moves focus inside on open, returns focus to its trigger chip on close, closes on editor scroll, and provides **Confirm**, **Promote to Graph** (links the newly created fact straight back to that bullet), **Link existing** (in-view scoped `<dialog>` picker), **Merge** (disabled when locked), and **Inspect**.
- **Per-bullet stale-fact drift diff banner:** Displays the link's actual pinned `linkedRevision → currentRevision`, showing local bullet text (`--danger-bg`, strikethrough) against updated fact text (`--ok-bg`), with **Accept update** and **Keep local** (dismisses drift per `(bulletId, factId, factRevision)` occurrence rather than blanket-muting the whole bullet).

---

## 7. Responsive Breakpoints, Keyboard Map & Reduced Motion

| Breakpoint | Behavior |
| --- | --- |
| **`≥ 1171px` (Desktop / `1440px`)** | Persistent `232px` left rail + full graph/list/editor stage + inline `320px` right Inspector drawer |
| **`≤ 1170px` (Tablet / Compact)** | Left rail collapses off-canvas (`inert` + `visibility: hidden`, `z-index: 50`) behind menu button with scrim and focus return |
| **`≤ 760px` (Mobile / `360px`)** | Inspector becomes a bottom slide-over sheet (`z-index: 35`, `max-height: 82dvh`, dismissible scrim), controls enforce **`44×44px` minimum touch targets**, graph layers & legend collapse behind **`Layers`** / **`Legend`** toggles, Editor grounding switches between **`Edit`** and **`A4 Preview`** panes with active indicator, zero horizontal overflow; form 2-column rows stack at `≤ 480px` |

### Keyboard Map
- `Cmd/Ctrl + K`: Open command-palette search (closes any other open `<dialog>` first)
- `ArrowLeft` / `ArrowRight` / `Home` / `End` (inside view tablist): Switch views
- `ArrowUp` / `ArrowDown` / `Enter` (inside command palette): Navigate combobox options and jump to node
- `Arrow` keys (when graph canvas wrapper has focus): Pan canvas
- `+` / `−` / `F` (in Graph view, unmodified keys outside inputs/dialogs): Zoom in, zoom out, fit canvas
- `Escape` (ignored when a native modal `<dialog>` is open): Dismiss active popover → mobile rail → selected node / Inspector → cluster filter
- `Tab` / `Enter` / `Space`: Focus and activate any node, row, bullet, A4 hit, chip, tab, or button with visible `2px solid var(--accent)` outline

### Motion & Accessibility
- All transitions respect `@media (prefers-reduced-motion: reduce)` by clamping durations to `0.01ms`, disabling smooth scrolling, and suppressing `:active` button `translate()` movement.
- Status, counts, and stale states pair text labels and shape changes (dashed rings, solid vs. dashed vs. dotted lines) so meaning is never communicated by color alone (WCAG 1.4.1).

---

## 8. Privacy Boundary

- Graph metadata (`status`, `sourceKind`, `confidence`, `tags`, `entities`, `grounding[]`, `factId`, `edges`, and unused facts) exists strictly in the private workspace.
- Public snapshots, PDFs, Word, and LaTeX exports strip all graph metadata, grounding, facts, and edges via `projectVisibleNode()` / `projectVisibleNodes()`.
