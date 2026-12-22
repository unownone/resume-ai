/** A bounded editable evidence document, not a PDF item count or a page cap. */
export const IMPORT_LIMITS = Object.freeze({
  rows: 180,
  runsPerRow: 40,
  rowText: 10_000,
  totalText: 100_000,
});

/**
 * Wider trees allow one source row per editable node without inventing groups.
 * Legacy-shaped drafts retain their previous compatibility and workspace cap.
 * Only trees that exceed the original sibling widths must meet these
 * aggregate bounds, so widening does not create an unbounded branching path.
 */
export const EXPANDED_TREE_LIMITS = Object.freeze({
  root: IMPORT_LIMITS.rows,
  siblings: IMPORT_LIMITS.rows,
  legacyRoot: 60,
  legacySiblings: 100,
  nodes: 600,
  richRuns: 12_000,
  textChars: 850_000,
});
