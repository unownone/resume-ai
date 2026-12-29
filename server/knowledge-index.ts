import { canonicalEdgeId, normalizeNodeGrounding } from "../packages/knowledge/index.ts";
import type { FactStatus } from "../packages/knowledge/types.ts";
import type { KnowledgeEdge, KnowledgeFact, ResumeDraft, ResumeNode } from "../packages/domain/types.ts";
import type { ResumeDatabase, ResumeStatement } from "./contracts.ts";

export interface IndexedKnowledgeNode {
  id: string;
  category: string;
  text: string;
  status: FactStatus;
  sourceKind: string;
  confidence: number | null;
  tags: string[];
  entities: string[];
  locked: boolean;
  revision: number;
  updatedAt: number;
  score?: number;
}

interface SearchOptions {
  category?: string;
  status?: FactStatus;
  limit?: number;
}

type IndexSource = {
  facts: readonly KnowledgeFact[];
  edges?: readonly KnowledgeEdge[];
  drafts: readonly ResumeDraft[];
};

const FIELD_WEIGHTS = {
  category: 2.5,
  entities: 2.2,
  tags: 2.0,
  text: 1.0,
} as const;

const MAX_TOKENS_PER_FIELD = 128;
const MAX_QUERY_TOKENS = 16;

function isMissingSchemaError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /no such table:\s*(?:knowledge_nodes|knowledge_edges|knowledge_groundings|knowledge_tokens)/i.test(message);
}

/** Extract deduplicated lowercase alphanumeric/unicode tokens from text. */
export function tokenizeKnowledgeQuery(raw: string): string[] {
  const matches = raw.match(/[\p{L}\p{N}]+/gu);
  if (!matches?.length) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const token of matches) {
    const lower = token.toLowerCase();
    if (!seen.has(lower)) {
      seen.add(lower);
      out.push(lower);
      if (out.length >= MAX_QUERY_TOKENS) break;
    }
  }
  return out;
}

function tokenizeField(raw: string): string[] {
  const matches = raw.match(/[\p{L}\p{N}]+/gu);
  if (!matches?.length) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const token of matches) {
    const lower = token.toLowerCase();
    if (!seen.has(lower)) {
      seen.add(lower);
      out.push(lower);
      if (out.length >= MAX_TOKENS_PER_FIELD) break;
    }
  }
  return out;
}

function escapeLikePattern(value: string): string {
  return value.replaceAll("\\", "\\\\").replaceAll("%", "\\%").replaceAll("_", "\\_");
}

function collectGroundings(
  draft: ResumeDraft,
  nodes: readonly ResumeNode[],
  out: { draftId: string; nodeId: string; factId: string; factRevision: number | null; strength: "strong" | "loose"; confidence: number | null; origin: string | null }[],
): void {
  for (const node of nodes) {
    for (const link of normalizeNodeGrounding(node)) {
      out.push({
        draftId: draft.id,
        nodeId: node.id,
        factId: link.factId,
        factRevision: link.factRevision ?? null,
        strength: link.strength,
        confidence: link.confidence ?? null,
        origin: link.origin ?? null,
      });
    }
    if (node.children?.length) collectGroundings(draft, node.children, out);
  }
}

function parseStringArray(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

async function runBatch(db: ResumeDatabase, statements: ResumeStatement[]): Promise<void> {
  if ("batch" in db && typeof (db as { batch?: unknown }).batch === "function") {
    await (db as { batch(s: ResumeStatement[]): Promise<unknown> }).batch(statements);
  } else {
    for (const stmt of statements) await stmt.run();
  }
}

export async function deleteKnowledgeIndexForUid(
  db: ResumeDatabase,
  uid: string,
): Promise<{ deleted: boolean }> {
  const statements: ResumeStatement[] = [
    db.prepare("DELETE FROM knowledge_tokens WHERE uid=?").bind(uid),
    db.prepare("DELETE FROM knowledge_groundings WHERE uid=?").bind(uid),
    db.prepare("DELETE FROM knowledge_edges WHERE uid=?").bind(uid),
    db.prepare("DELETE FROM knowledge_nodes WHERE uid=?").bind(uid),
  ];
  try {
    await runBatch(db, statements);
    return { deleted: true };
  } catch (error) {
    if (isMissingSchemaError(error)) return { deleted: false };
    throw error;
  }
}

export async function syncKnowledgeIndex(
  db: ResumeDatabase,
  uid: string,
  workspace: IndexSource,
): Promise<{ synced: boolean }> {
  const now = Date.now();
  const statements: ResumeStatement[] = [
    db.prepare("DELETE FROM knowledge_tokens WHERE uid=?").bind(uid),
    db.prepare("DELETE FROM knowledge_groundings WHERE uid=?").bind(uid),
    db.prepare("DELETE FROM knowledge_edges WHERE uid=?").bind(uid),
    db.prepare("DELETE FROM knowledge_nodes WHERE uid=?").bind(uid),
  ];

  for (const fact of workspace.facts) {
    const tags = fact.tags ?? [];
    const entities = fact.entities ?? [];
    statements.push(
      db.prepare(
        `INSERT INTO knowledge_nodes
          (uid, id, category, text, status, source_kind, confidence, tags_json, entities_json, locked, revision, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        uid,
        fact.id,
        fact.category,
        fact.text,
        fact.status ?? "verified",
        fact.sourceKind ?? "manual",
        fact.confidence ?? null,
        JSON.stringify(tags),
        JSON.stringify(entities),
        fact.locked ? 1 : 0,
        fact.revision,
        fact.updatedAt ?? now,
      ),
    );

    const fieldInputs: readonly [keyof typeof FIELD_WEIGHTS, string][] = [
      ["category", fact.category],
      ["entities", entities.join(" ")],
      ["tags", tags.join(" ")],
      ["text", fact.text],
    ];
    for (const [field, value] of fieldInputs) {
      const weight = FIELD_WEIGHTS[field];
      for (const token of tokenizeField(value)) {
        statements.push(
          db.prepare(
            "INSERT OR IGNORE INTO knowledge_tokens (uid, fact_id, token, field, weight) VALUES (?, ?, ?, ?, ?)",
          ).bind(uid, fact.id, token, field, weight),
        );
      }
    }
  }

  for (const edge of workspace.edges ?? []) {
    statements.push(
      db.prepare(
        `INSERT OR IGNORE INTO knowledge_edges
          (uid, id, from_id, to_id, type, weight, auto, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        uid,
        canonicalEdgeId(edge),
        edge.from,
        edge.to,
        edge.type,
        edge.weight ?? null,
        edge.auto ? 1 : 0,
        now,
      ),
    );
  }

  const groundings: Parameters<typeof collectGroundings>[2] = [];
  for (const draft of workspace.drafts) {
    collectGroundings(draft, draft.children, groundings);
  }
  const seenGrounding = new Set<string>();
  for (const g of groundings) {
    const key = `${g.draftId}::${g.nodeId}::${g.factId}`;
    if (seenGrounding.has(key)) continue;
    seenGrounding.add(key);
    statements.push(
      db.prepare(
        `INSERT INTO knowledge_groundings
          (uid, draft_id, node_id, fact_id, fact_revision, strength, confidence, origin)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(uid, g.draftId, g.nodeId, g.factId, g.factRevision, g.strength, g.confidence, g.origin),
    );
  }

  try {
    await runBatch(db, statements);
    return { synced: true };
  } catch (error) {
    if (isMissingSchemaError(error)) return { synced: false };
    throw error;
  }
}

interface RawNodeRow {
  id: string;
  category: string;
  text: string;
  status: FactStatus;
  source_kind: string;
  confidence: number | null;
  tags_json: string;
  entities_json: string;
  locked: number;
  revision: number;
  updated_at: number;
}

interface RawTokenMatchRow extends RawNodeRow {
  token: string;
  field: string;
  weight: number;
}

function mapNodeRow(row: RawNodeRow, score?: number): IndexedKnowledgeNode {
  return {
    id: row.id,
    category: row.category,
    text: row.text,
    status: row.status,
    sourceKind: row.source_kind,
    confidence: row.confidence,
    tags: parseStringArray(row.tags_json),
    entities: parseStringArray(row.entities_json),
    locked: row.locked === 1,
    revision: row.revision,
    updatedAt: row.updated_at,
    ...(score !== undefined ? { score } : {}),
  };
}

function fallbackSearch(
  facts: readonly KnowledgeFact[],
  query: string,
  opts: SearchOptions,
): IndexedKnowledgeNode[] {
  const tokens = tokenizeKnowledgeQuery(query);
  const limit = Math.max(1, Math.min(opts.limit ?? 50, 200));
  return facts
    .filter((fact) => {
      if (opts.category && fact.category.toLowerCase() !== opts.category.toLowerCase()) return false;
      if (opts.status && (fact.status ?? "verified") !== opts.status) return false;
      if (!tokens.length) return true;
      const hay = [fact.category, fact.text, ...(fact.tags ?? []), ...(fact.entities ?? [])]
        .join(" ")
        .toLowerCase();
      return tokens.every((tok) => hay.includes(tok));
    })
    .slice(0, limit)
    .map((fact) => ({
      id: fact.id,
      category: fact.category,
      text: fact.text,
      status: fact.status ?? "verified",
      sourceKind: fact.sourceKind ?? "manual",
      confidence: fact.confidence ?? null,
      tags: fact.tags ?? [],
      entities: fact.entities ?? [],
      locked: fact.locked === true,
      revision: fact.revision,
      updatedAt: fact.updatedAt ?? 0,
    }));
}

export async function searchKnowledgeIndex(
  db: ResumeDatabase,
  uid: string,
  query: string,
  opts: SearchOptions = {},
  fallbackFacts: readonly KnowledgeFact[] = [],
): Promise<IndexedKnowledgeNode[]> {
  const limit = Math.max(1, Math.min(opts.limit ?? 50, 200));
  const queryTokens = tokenizeKnowledgeQuery(query);
  const filters: string[] = ["n.uid = ?"];
  const params: (string | number | null)[] = [uid];

  if (opts.category) {
    filters.push("lower(n.category) = lower(?)");
    params.push(opts.category);
  }
  if (opts.status) {
    filters.push("n.status = ?");
    params.push(opts.status);
  }

  try {
    if (queryTokens.length) {
      const likeClauses = queryTokens.map(() => "t.token LIKE ? ESCAPE '\\'").join(" OR ");
      const likeParams = queryTokens.map((tok) => `${escapeLikePattern(tok)}%`);
      const sql = `
        SELECT n.id, n.category, n.text, n.status, n.source_kind, n.confidence,
               n.tags_json, n.entities_json, n.locked, n.revision, n.updated_at,
               t.token, t.field, t.weight
        FROM knowledge_tokens t
        JOIN knowledge_nodes n ON n.uid = t.uid AND n.id = t.fact_id
        WHERE t.uid = ? AND (${likeClauses}) AND ${filters.join(" AND ")}
      `;
      const result = await db
        .prepare(sql)
        .bind(uid, ...likeParams, ...params)
        .all<RawTokenMatchRow>();

      const grouped = new Map<string, { row: RawNodeRow; matched: Set<string>; score: number }>();
      for (const row of result.results) {
        let entry = grouped.get(row.id);
        if (!entry) {
          entry = { row, matched: new Set<string>(), score: 0 };
          grouped.set(row.id, entry);
        }
        entry.score += row.weight;
        for (const qt of queryTokens) {
          if (row.token.startsWith(qt)) {
            entry.matched.add(qt);
            if (row.token === qt) entry.score += 1.5;
          }
        }
      }

      return Array.from(grouped.values())
        .filter((entry) => entry.matched.size === queryTokens.length)
        .sort((a, b) => {
          if (b.score !== a.score) return b.score - a.score;
          if (b.row.updated_at !== a.row.updated_at) return b.row.updated_at - a.row.updated_at;
          return a.row.id.localeCompare(b.row.id);
        })
        .slice(0, limit)
        .map((entry) => mapNodeRow(entry.row, Number(entry.score.toFixed(3))));
    }

    const sql = `
      SELECT n.id, n.category, n.text, n.status, n.source_kind, n.confidence,
             n.tags_json, n.entities_json, n.locked, n.revision, n.updated_at
      FROM knowledge_nodes n
      WHERE ${filters.join(" AND ")}
      ORDER BY n.updated_at DESC, n.id ASC
      LIMIT ?
    `;
    const result = await db.prepare(sql).bind(...params, limit).all<RawNodeRow>();
    return result.results.map((row) => mapNodeRow(row));
  } catch (error) {
    if (isMissingSchemaError(error)) return fallbackSearch(fallbackFacts, query, opts);
    throw error;
  }
}
