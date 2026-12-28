import type { ReviewInput, VisibleBlock } from "./review-engine.ts";
import { z } from "zod";
import type { ResumeDatabase } from "./contracts.ts";
import { id, projectVisibleNodes } from "./resume-contract.ts";
import { catalog, parseStoredDraft } from "./service.ts";

const source = z.strictObject({ id, revision: z.number().int().positive() });

// Internal only. The authenticated caller supplies uid separately from untrusted
// arguments. A historical revision is eligible even when the head is locked.
export async function readReviewRevision(db: ResumeDatabase, uid: string, input: unknown) {
  const ref = source.parse(input);
  if (!uid.trim()) throw Error("Revision unavailable");
  const row = await db.prepare(
    "SELECT data FROM revisions WHERE uid=? AND draft=? AND revision=?",
  ).bind(uid, ref.id, ref.revision).first<{ data: string }>();
  if (!row) throw Error("Revision unavailable");
  const draft = parseStoredDraft(row.data);
  if (draft.id !== ref.id || draft.revision !== ref.revision) throw Error("Revision unavailable");

  // Legacy history is permissive. Never submit a malformed tree to a judge
  // or forward validation errors containing private values.
  const tree = catalog.draft_save.inputSchema.shape.children.safeParse(draft.children);
  if (!tree.success) throw Error("Invalid review source");
  const children = projectVisibleNodes(tree.data);
  const seen = new Set<string>();
  function visit(nodes: typeof children) {
    for (const node of nodes) {
      if (seen.has(node.id)) throw Error("Ambiguous review source");
      seen.add(node.id);
      visit(node.children);
    }
  }
  visit(children);
  return { ...ref, children };
}


async function digest(value: unknown) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
}

// Preserve UTF-16 offsets. This is defense in depth for local evaluation,
// never authorization to send a document to a hosted provider.
function redact(text: string) {
  return text.replace(/(?<!\S)\S*@\S+|https?:\/\/\S+|\+?\d[\d .()-]{7,22}\d/giu,
    match => "█".repeat(match.length));
}

type VisibleTree = Awaited<ReturnType<typeof readReviewRevision>>["children"];
async function prepareVisibleRevision(ref: {id: string; revision: number; children: VisibleTree}, guest = false): Promise<ReviewInput["revision"]> {
  const blocks: VisibleBlock[] = [];
  function visit(nodes: typeof ref.children, parent: string) {
    for (const node of nodes) {
      const section = node.type === "section" ? node.id : parent;
      if (node.type !== "header" && node.type !== "contact") {
        const colors = [node.style?.color, node.typography?.color, node.trailingDetail?.typography?.color,
          ...(node.richText ?? []).map(run => run.color)];
        if (colors.some(color => color?.toLowerCase() === "#ffffff")) throw Error("Review visibility uncertain");
        // Colon cannot occur in a stored ID. Auxiliary fields have their own
        // offset space and cannot be quoted across a synthetic separator.
        for (const [suffix, value] of [["", node.text], [":dates", node.dates],
          [":detail", node.trailingDetail?.text]] as const) {
          if (value?.trim()) blocks.push({ id: node.id + suffix, section, text: redact(value), visible: true });
        }
      }
      visit(node.children, section);
    }
  }
  visit(ref.children, "");
  if (!blocks.length) throw Error("Empty review source");
  const hash = await digest(ref);
  return { id: guest ? "guest:" + hash : ref.id + ":" + ref.revision, hash, blocks };
}
export async function prepareReviewRevision(
  db: ResumeDatabase, uid: string, input: unknown,
): Promise<ReviewInput["revision"]> {
  return prepareVisibleRevision(await readReviewRevision(db, uid, input));
}
// Explicitly consented guest snapshot, never saved as a draft. Apply the exact
// same visible-tree validation and contact redaction as the account path.
export async function prepareGuestReviewSnapshot(input: unknown): Promise<ReviewInput["revision"]> {
  const shape = z.strictObject({ children: catalog.draft_save.inputSchema.shape.children }).safeParse(input);
  if (!shape.success) throw Error("Invalid review source");
  const children = projectVisibleNodes(shape.data.children);
  const seen = new Set<string>();
  function visit(nodes: typeof children) {
    for (const node of nodes) {
      if (seen.has(node.id)) throw Error("Ambiguous review source");
      seen.add(node.id);
      visit(node.children);
    }
  }
  visit(children);
  return prepareVisibleRevision({id:"guest",revision:1,children}, true);
}

export const reviewLensSchema = z.strictObject({
  confirmed: z.literal(true),
  text: z.string().min(1).max(50000),
  criteria: z.array(z.strictObject({
    id, start: z.number().int().nonnegative(), end: z.number().int().positive(),
    dimension: z.enum(["mandatory_requirements", "core_responsibilities",
      "level_and_scope_alignment", "preferred_differentiators"]),
    categoricalCredential: z.boolean().default(false),
  })).min(1).max(100),
});

// A selected span is the sole source of criterion text. No model-proposed
// weights, cutoffs, fabricated evidence or caller-provided digests.
export async function freezeReviewLens(input: unknown) {
  const parsed = reviewLensSchema.safeParse(input);
  if (!parsed.success) throw Error("Invalid job lens");
  const { text, criteria } = parsed.data;
  const ids = new Set<string>(), phrases = new Set<string>();
  let lastEnd = 0;
  const items = criteria.sort((a, b) => a.start - b.start).map(item => {
    const quote = text.slice(item.start, item.end);
    const normalized = quote.normalize("NFKC").toLowerCase().replace(/\s+/gu, " ").trim();
    if (item.start < lastEnd || item.end > text.length || !normalized || !quote.isWellFormed() ||
        ids.has(item.id) || phrases.has(normalized)) throw Error("Invalid job criterion");
    lastEnd = item.end;
    ids.add(item.id);
    phrases.add(normalized);
    return { ...item, text: redact(quote), mandatory: item.dimension === "mandatory_requirements" };
  });
  return { hash: await digest({ text, criteria }), criteria: items };
}
