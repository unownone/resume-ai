import {
  classifyClaimCategory,
  extractClaimMetadata,
  matchClaimToFacts,
  type FactMatchCandidate,
  type KnowledgeFact,
  type ResumeNode,
} from "../packages/knowledge/index.ts";
import type { ResumeDatabase, WorkerEnvironment } from "./contracts.ts";

export const GLOBAL_DAILY_NEURON_CAP = 6000;
export const USER_DAILY_CALL_CAP = 25;
export const ESTIMATED_NEURONS_PER_CALL = 120;
export const KNOWLEDGE_AI_MODEL = "@cf/meta/llama-3.1-8b-instruct-fast";

const CANONICAL_CATEGORIES = new Set([
  "Roles",
  "Projects",
  "Metrics",
  "Skills",
  "Education",
  "Stories",
  "Identity",
  "Unsorted",
]);

export type KnowledgeAiEnv = Pick<WorkerEnvironment, "AI" | "KNOWLEDGE_AI_ENABLED">;

export type KnowledgeAiReservation =
  | { allowed: true; bucketDay: string; neurons: number }
  | { allowed: false; reason: "not_configured" | "global_daily_cap" | "user_daily_cap" | "quota_unavailable" };

export interface KnowledgeAiQuotaStatus {
  configured: boolean;
  globalDailyCap: number;
  userDailyCap: number;
  estimatedNeuronsPerCall: number;
  remainingGlobalNeurons: number;
  remainingUserCalls: number;
}

export function utcBucketDay(nowMs = Date.now()): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

export function isKnowledgeAiConfigured(env?: KnowledgeAiEnv): boolean {
  return Boolean(
    env &&
      env.KNOWLEDGE_AI_ENABLED === "true" &&
      typeof env.AI?.run === "function",
  );
}

function changedRows(meta: { changes: number | bigint }): number {
  return Number(meta.changes);
}

/**
 * Atomic conditional pre-reservation against `knowledge_ai_usage`.
 * Strictly caps global daily usage below Cloudflare Workers AI's 10,000 free
 * neuron/day tier and fails closed if the quota table is missing or errors.
 */
export async function reserveKnowledgeAiBudget(
  db: ResumeDatabase,
  uid: string,
  nowMs = Date.now(),
): Promise<KnowledgeAiReservation> {
  const bucketDay = utcBucketDay(nowMs);
  const userScope = `user:${uid}`;
  try {
    await db
      .prepare(
        "INSERT INTO knowledge_ai_usage (bucket_day, scope, calls, neurons, updated_at) VALUES (?, 'global', 0, 0, ?) ON CONFLICT(bucket_day, scope) DO NOTHING",
      )
      .bind(bucketDay, nowMs)
      .run();

    const globalRes = await db
      .prepare(
        "UPDATE knowledge_ai_usage SET calls = calls + 1, neurons = neurons + ?, updated_at = ? WHERE bucket_day = ? AND scope = 'global' AND neurons + ? <= ?",
      )
      .bind(
        ESTIMATED_NEURONS_PER_CALL,
        nowMs,
        bucketDay,
        ESTIMATED_NEURONS_PER_CALL,
        GLOBAL_DAILY_NEURON_CAP,
      )
      .run();

    if (!globalRes.success || changedRows(globalRes.meta) !== 1) {
      return { allowed: false, reason: "global_daily_cap" };
    }

    await db
      .prepare(
        "INSERT INTO knowledge_ai_usage (bucket_day, scope, calls, neurons, updated_at) VALUES (?, ?, 0, 0, ?) ON CONFLICT(bucket_day, scope) DO NOTHING",
      )
      .bind(bucketDay, userScope, nowMs)
      .run();

    const userRes = await db
      .prepare(
        "UPDATE knowledge_ai_usage SET calls = calls + 1, neurons = neurons + ?, updated_at = ? WHERE bucket_day = ? AND scope = ? AND calls + 1 <= ?",
      )
      .bind(ESTIMATED_NEURONS_PER_CALL, nowMs, bucketDay, userScope, USER_DAILY_CALL_CAP)
      .run();

    if (!userRes.success || changedRows(userRes.meta) !== 1) {
      // Refund the global slot so a user hitting their cap never burns shared quota.
      await db
        .prepare(
          "UPDATE knowledge_ai_usage SET calls = MAX(0, calls - 1), neurons = MAX(0, neurons - ?), updated_at = ? WHERE bucket_day = ? AND scope = 'global'",
        )
        .bind(ESTIMATED_NEURONS_PER_CALL, nowMs, bucketDay)
        .run()
        .catch(() => {});
      return { allowed: false, reason: "user_daily_cap" };
    }

    return { allowed: true, bucketDay, neurons: ESTIMATED_NEURONS_PER_CALL };
  } catch {
    return { allowed: false, reason: "quota_unavailable" };
  }
}

export async function knowledgeAiQuotaStatus(
  env: KnowledgeAiEnv | undefined,
  db: ResumeDatabase,
  uid: string,
  nowMs = Date.now(),
): Promise<KnowledgeAiQuotaStatus> {
  const configured = isKnowledgeAiConfigured(env);
  const bucketDay = utcBucketDay(nowMs);
  try {
    const globalRow = await db
      .prepare("SELECT neurons FROM knowledge_ai_usage WHERE bucket_day = ? AND scope = 'global'")
      .bind(bucketDay)
      .first<{ neurons: number | bigint }>();
    const userRow = await db
      .prepare("SELECT calls FROM knowledge_ai_usage WHERE bucket_day = ? AND scope = ?")
      .bind(bucketDay, `user:${uid}`)
      .first<{ calls: number | bigint }>();
    const usedNeurons = globalRow ? Number(globalRow.neurons) : 0;
    const usedCalls = userRow ? Number(userRow.calls) : 0;
    return {
      configured,
      globalDailyCap: GLOBAL_DAILY_NEURON_CAP,
      userDailyCap: USER_DAILY_CALL_CAP,
      estimatedNeuronsPerCall: ESTIMATED_NEURONS_PER_CALL,
      remainingGlobalNeurons: Math.max(0, GLOBAL_DAILY_NEURON_CAP - usedNeurons),
      remainingUserCalls: Math.max(0, USER_DAILY_CALL_CAP - usedCalls),
    };
  } catch {
    return {
      configured: false,
      globalDailyCap: GLOBAL_DAILY_NEURON_CAP,
      userDailyCap: USER_DAILY_CALL_CAP,
      estimatedNeuronsPerCall: ESTIMATED_NEURONS_PER_CALL,
      remainingGlobalNeurons: 0,
      remainingUserCalls: 0,
    };
  }
}

function parseAiJson(raw: unknown): { category?: string; tags?: string[]; entities?: string[] } | null {
  const text =
    typeof raw === "string"
      ? raw
      : raw && typeof raw === "object" && "response" in raw && typeof (raw as { response: unknown }).response === "string"
        ? (raw as { response: string }).response
        : null;
  if (!text) return null;
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) return null;
  try {
    const parsed: unknown = JSON.parse(match[0]);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const obj = parsed as Record<string, unknown>;
    const category =
      typeof obj.category === "string" && CANONICAL_CATEGORIES.has(obj.category.trim())
        ? obj.category.trim()
        : undefined;
    const cleanList = (v: unknown) =>
      Array.isArray(v)
        ? Array.from(
            new Set(
              v
                .filter((x): x is string => typeof x === "string")
                .map((s) => s.trim())
                .filter((s) => s.length > 0 && s.length <= 60),
            ),
          ).slice(0, 12)
        : undefined;
    const tags = cleanList(obj.tags);
    const entities = cleanList(obj.entities);
    if (!category && !tags?.length && !entities?.length) return null;
    return { category, tags, entities };
  } catch {
    return null;
  }
}

export async function classifyClaimWithOptionalAi(input: {
  env?: KnowledgeAiEnv;
  db: ResumeDatabase;
  uid: string;
  text: string;
  sectionTitle?: string;
  nodeType?: ResumeNode["type"];
  facts: readonly KnowledgeFact[];
  limit?: number;
  allowAi?: boolean;
}): Promise<{
  suggestedCategory: string;
  suggestedTags: string[];
  suggestedEntities: string[];
  matches: FactMatchCandidate[];
  tier: "deterministic" | "workers_ai";
  fallbackReason?: string;
}> {
  const suggestedCategory = classifyClaimCategory(input.text, {
    sectionTitle: input.sectionTitle,
    nodeType: input.nodeType,
  });
  const baseMeta = extractClaimMetadata(input.text, { sectionTitle: input.sectionTitle });
  const matches = matchClaimToFacts(input.text, input.facts, {
    sectionTitle: input.sectionTitle,
    nodeType: input.nodeType,
    limit: input.limit,
  });

  if (!input.allowAi) {
    return {
      suggestedCategory,
      suggestedTags: baseMeta.tags,
      suggestedEntities: baseMeta.entities,
      matches,
      tier: "deterministic",
    };
  }

  if (!isKnowledgeAiConfigured(input.env)) {
    return {
      suggestedCategory,
      suggestedTags: baseMeta.tags,
      suggestedEntities: baseMeta.entities,
      matches,
      tier: "deterministic",
      fallbackReason: "not_configured",
    };
  }

  const reservation = await reserveKnowledgeAiBudget(input.db, input.uid);
  if (!reservation.allowed) {
    return {
      suggestedCategory,
      suggestedTags: baseMeta.tags,
      suggestedEntities: baseMeta.entities,
      matches,
      tier: "deterministic",
      fallbackReason: reservation.reason,
    };
  }

  try {
    const response = await input.env!.AI!.run(KNOWLEDGE_AI_MODEL, {
      messages: [
        {
          role: "system",
          content:
            "Classify a single resume claim into JSON only: {\"category\": \"Roles|Projects|Metrics|Skills|Education|Stories|Identity|Unsorted\", \"tags\": string[], \"entities\": string[]}.",
        },
        {
          role: "user",
          content: JSON.stringify({
            section: input.sectionTitle ?? "",
            type: input.nodeType ?? "",
            text: input.text.slice(0, 1200),
          }),
        },
      ],
      max_tokens: 160,
    });
    const refined = parseAiJson(response);
    if (!refined) {
      return {
        suggestedCategory,
        suggestedTags: baseMeta.tags,
        suggestedEntities: baseMeta.entities,
        matches,
        tier: "deterministic",
        fallbackReason: "invalid_ai_output",
      };
    }
    const mergedTags = Array.from(new Set([...baseMeta.tags, ...(refined.tags ?? [])])).slice(0, 16);
    const mergedEntities = Array.from(
      new Set([...baseMeta.entities, ...(refined.entities ?? [])]),
    ).slice(0, 16);
    return {
      suggestedCategory: refined.category ?? suggestedCategory,
      suggestedTags: mergedTags,
      suggestedEntities: mergedEntities,
      matches,
      tier: "workers_ai",
    };
  } catch {
    return {
      suggestedCategory,
      suggestedTags: baseMeta.tags,
      suggestedEntities: baseMeta.entities,
      matches,
      tier: "deterministic",
      fallbackReason: "ai_error",
    };
  }
}
