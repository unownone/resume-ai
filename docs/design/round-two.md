# Round two · reusable blocks and private previews

The user approved the first design. This follow-up explores dark mode, folders, Git-like forks and private preview links. These are static studies. The editor and MCP routes below describe the intended integration.

![Dark workspace and selected bullet](editor-dark.png)

Click a section heading, job, bullet or field in the editor or its corresponding page region. Show the same highlight on both surfaces. Capture a revision-specific hit map of page rectangles to node IDs. Translate pointer positions back into page coordinates and select the deepest match. Let the user step up to the parent. Discard outdated maps on reflow. Without a reliable map, keep selection in the accessible outline. Do not identify nodes by matching display text.

**Send to AI** opens a scope review with breadcrumb, selection, optional fact attachments and instruction. For example, select Experience → Alder → Registration and ask “Make this shorter, keep both numbers.” Send only the selected visible subtree and authorized fact projections. Bind the request to account, draft ID, revision, node ID and allowed operations. The server reconstructs the selection from trusted storage. A client-provided selection alone confers no permissions. Show a proposed diff with Apply, Reject and Fork with change. Check freshness at acceptance and use a conditional write. Saving a new fact is separate.

![Folder and variations](folders.png)

## Git-like history

A folder groups named branch heads. Use **Fork resume** to create an independent variation. A fork records its exact source revision, maintains matching block IDs and starts an independent history. Each save creates an immutable revision with parent references. A published path pins one revision. Restore writes a new revision, preserving history.

Suppose Alder forks from Base at revision 12. An agent improves one bullet in Alder while the user changes education in Base. Compare both heads to Base 12, select the bullet, then merge it into Base without replacing education. If both sides changed the same text, require a choice. A full merge records both parents. A cherry-pick keeps the target parent and records source provenance separately so skipped changes remain available. The current domain experiment supports text and sibling order. Insertions, deletions, reparenting and template conflicts need separate review. Persistence must verify ownership and the common ancestor.

The **tree** orders content for a single draft. The **graph** indexes reusable jobs, stories, achievements, skills and evidence with typed relationships. A draft occurrence has a stable node ID and can reference a specific fact revision. Different occurrences can express the same evidence differently. Category and tag filters let the user mix blocks into another draft. Suggestions to refresh a copied fact require explicit acceptance per occurrence.

![Private link and optional image in MCP](mcp-previews.png)

## One layout, multiple views

1. MCP requests a specific draft revision. Return its private, authenticated URL plus any verified diagnostics. If no matching render exists, say “Layout pending” and omit the page count. The link carries no bearer token.
2. The signed-in browser resolves the immutable JSON, pinned template and font files, renders locally and previews the exact PDF used for download. Show agent proposals as a switchable comparison. Keep the sheet white in dark mode.
3. For an inline image, rasterize page one of those PDF bytes on the device. With permission, send a short-lived private PNG to storage, keyed by owner, revision, design, fonts, engine and page. MCP verifies access again and returns an image content block with image/png and base64 data plus a text summary. The receiving chat may retain that image even if access is revoked.
4. If no device is online and no matching artifact exists, use the link. A future hosted renderer may produce the same artifact on demand. Embedded MCP Apps can also use a local renderer when the host supports it. A link alone cannot give a remote agent visual inspection or guarantee fit.
