import { applyDraftBatch } from "../packages/workspace/draft-batch.ts";
import { factContent } from "./knowledge-content.ts";
import { verifyTree } from "../server/resume-contract.ts";
import { createDraft } from "../packages/domain/index.ts";
import {
  canonicalEdgeId,
  classifyClaimCategory,
  deriveDraftChildrenFromFacts,
  draftReferencesFact,
  extractClaimMetadata,
  extractFactsFromDraft,
  factBacklinks,
  graphSummary,
  groundDraftClaims,
  matchClaimToFacts,
  mergeFactsInWorkspace,
  removeFactReferences,
  validateKnowledgeEdge,
} from "../packages/knowledge/index.ts";
import { layoutPresets } from "../packages/templates/index.ts";
import { presets } from "../server/seed.ts";
import type { Workspace } from "./api-contract.ts";
import type { ResumeDraft } from "../packages/domain/types.ts";
import { workspaceResult } from "./workspace-actions.ts";
import type { WorkspaceAction, WorkspaceActionInput, WorkspaceCall } from "./workspace-actions.ts";

const folder = { id: "guest-drafts", name: "Resumes" };
function upsert<T extends { id: string }>(items: T[], entry: T) {
  const index = items.findIndex((item) => item.id === entry.id);
  if (index === -1) items.push(entry);
  else items[index] = entry;
}

export function guestWorkspace(initial?: ResumeDraft) {
  let value: Workspace = {
    version: 0, folders: [folder], drafts: initial ? [{ ...initial, folderId: folder.id }] : [],
    facts: [], edges: [], templates: structuredClone([...layoutPresets, ...presets.filter(preset => !preset.design.layout)]), requests: [],
  };
  const call: WorkspaceCall = async (key, ...[args]) => {
    const next = structuredClone(value);
    const input = <K extends WorkspaceAction>() => args as WorkspaceActionInput<K>;
    switch (key) {
      case "draft_batch": { next.drafts = applyDraftBatch(next.drafts,input<"draft_batch">(),next.folders); break; }
      case "draft_save": {
        const data = input<"draft_save">();
        const existing = data.id && next.drafts.find((d) => d.id === data.id);
        if(existing && existing.archivedAt!=null && data.folderId!==existing.folderId) throw Error("Restore the archived resume before moving it.");
        if (data.id && (!existing || existing.revision !== data.revision)) throw Error("This draft is no longer current.");
        let draft = createDraft({ ...data, id: data.id ?? crypto.randomUUID() });
        if (data.autoGround) {
          const grounded = groundDraftClaims(draft, next.facts, next.edges ?? [], { origin: "auto" });
          next.facts = grounded.facts;
          next.edges = grounded.edges;
          draft = grounded.draft;
        }
        upsert(next.drafts, { ...(existing ? {archivedAt:existing.archivedAt,archivedFrom:existing.archivedFrom,aiTagged:existing.aiTagged} : {}), ...draft, revision: existing ? existing.revision + 1 : 1 });
        break;
      }
      case "draft_fork": {
        const data = input<"draft_fork">();
        const source = next.drafts.find((d) => d.id === data.id);
        if (!source) throw Error("Draft unavailable.");
        next.drafts.push({ ...source, aiTagged:undefined, archivedAt:undefined, archivedFrom:undefined, id: crypto.randomUUID(), name: data.name, revision: 1 });
        break;
      }
      case "folder_save": {
        const { id, name } = input<"folder_save">();
        upsert(next.folders, { id: id ?? crypto.randomUUID(), name });
        break;
      }
      case "fact_save": {
        const { id, category, text, content, status, sourceKind, confidence, tags, entities, locked } = input<"fact_save">();
        const old = next.facts.find(f => f.id === id);
        upsert(next.facts, {
          ...old,
          id: id ?? crypto.randomUUID(),
          category,
          text,
          revision: (old?.revision ?? 0) + 1,
          ...(status !== undefined ? { status } : {}),
          ...(sourceKind !== undefined ? { sourceKind } : {}),
          ...(confidence !== undefined ? { confidence } : {}),
          ...(tags !== undefined ? { tags } : {}),
          ...(entities !== undefined ? { entities } : {}),
          ...(locked !== undefined ? { locked } : {}),
          updatedAt: Date.now(),
          ...(content?.[0] ? { content: factContent({ ...content[0], text }) } : old?.content ? { content: { ...old.content, text } } : {}),
        });
        break;
      }
      case "edge_save": {
        const data = input<"edge_save">();
        const edges = (next.edges ??= []);
        const factIds = new Set(next.facts.map((f) => f.id));
        validateKnowledgeEdge(data, factIds);
        const edgeId = canonicalEdgeId(data);
        const nextEdge = { ...data, id: edgeId };
        const byId = edges.findIndex((e) => canonicalEdgeId(e) === edgeId);
        const byTuple = edges.findIndex((e) => e.from === data.from && e.to === data.to && e.type === data.type);
        const idx = byId !== -1 ? byId : byTuple;
        if (idx === -1) edges.push(nextEdge);
        else edges[idx] = { ...edges[idx], ...nextEdge };
        break;
      }
      case "edge_delete": {
        const { id } = input<"edge_delete">();
        const edges = (next.edges ??= []);
        const idx = edges.findIndex((e) => canonicalEdgeId(e) === id);
        if (idx === -1) throw Error("Item unavailable");
        edges.splice(idx, 1);
        break;
      }
      case "fact_verify": {
        const { id, status, confidence, locked } = input<"fact_verify">();
        const fact = next.facts.find((f) => f.id === id);
        if (!fact) throw Error("Item unavailable");
        fact.status = status;
        if (confidence !== undefined) fact.confidence = confidence;
        if (locked !== undefined) fact.locked = locked;
        fact.updatedAt = Date.now();
        break;
      }
      case "fact_merge": {
        const { sourceId, targetId } = input<"fact_merge">();
        if (next.drafts.some((d) => d.lockMode === "resume" && draftReferencesFact(d, sourceId))) {
          throw Error("Cannot merge a fact referenced by a locked resume");
        }
        const merged = mergeFactsInWorkspace(next.facts, next.edges ?? [], next.drafts, sourceId, targetId);
        next.facts = merged.facts;
        next.edges = merged.edges;
        next.drafts = merged.drafts;
        break;
      }
      case "template_save": {
        throw Error("Sign in to save private templates.");
      }
      case "remove": {
        const { collection, id } = input<"remove">();
        if (collection === "drafts") next.drafts = next.drafts.filter((d) => d.id !== id);
        if (collection === "folders") {
          if (next.drafts.some((draft) => draft.folderId === id)) throw Error("Move the drafts, including archived resumes, before removing their folder.");
          next.folders = next.folders.filter((f) => f.id !== id);
          if (!next.folders.length) next.folders.push(folder);
        }
        if (collection === "facts") {
          next.facts = next.facts.filter((f) => f.id !== id);
          const edges = (next.edges ??= []);
          const unlocked = next.drafts.filter((d) => d.lockMode !== "resume");
          const cleaned = removeFactReferences(edges, unlocked, id);
          next.edges = cleaned.edges;
          const byId = new Map(cleaned.drafts.map((d) => [d.id, d]));
          next.drafts = next.drafts.map((d) => byId.get(d.id) ?? d);
        }
        if (collection === "templates") throw Error("Sign in to manage private templates.");
        break;
      }
      case "draft_verify": {
        const { id,revision,expected }=input<"draft_verify">();
        const draft=next.drafts.find(d=>d.id===id&&d.revision===revision);
        if(!draft)throw Error("This draft is no longer current.");
        return workspaceResult(key,{id,revision,...verifyTree(expected,draft.children)});
      }
      case "resume_preview": {
        const { id,revision }=input<"resume_preview">();
        const draft=next.drafts.find(d=>d.id===id&&d.revision===revision);
        if(!draft)throw Error("This draft is no longer current.");
        return workspaceResult(key,{draft});
      }
      case "knowledge_graph": {
        const { category, status } = input<"knowledge_graph">();
        const facts = next.facts.filter((f) => {
          if (category && f.category.toLowerCase() !== category.toLowerCase()) return false;
          if (status && (f.status ?? "verified") !== status) return false;
          return true;
        });
        const factIds = new Set(facts.map((f) => f.id));
        const edges = (next.edges ?? []).filter((e) => factIds.has(e.from) && factIds.has(e.to));
        const backlinksByFact = Object.fromEntries(
          facts.map((f) => [f.id, factBacklinks(next.drafts, f.id, f.revision)]),
        );
        return workspaceResult(key, {
          facts,
          edges,
          backlinksByFact,
          summary: graphSummary(next.facts, next.edges ?? [], next.drafts),
        });
      }
      case "knowledge_search": {
        const { query = "", category, status, tag, entity, limit = 50 } = input<"knowledge_search">();
        const tokens = (query.match(/[\p{L}\p{N}]+/gu) ?? []).map((t) => t.toLowerCase());
        const tagKey = tag?.trim().toLowerCase();
        const entityKey = entity?.trim().toLowerCase();
        const matched = next.facts.filter((f) => {
          if (category && f.category.toLowerCase() !== category.toLowerCase()) return false;
          if (status && (f.status ?? "verified") !== status) return false;
          if (tagKey && !(f.tags ?? []).some((t) => t.toLowerCase() === tagKey)) return false;
          if (entityKey && !(f.entities ?? []).some((e) => e.toLowerCase() === entityKey)) return false;
          if (!tokens.length) return true;
          const hay = [f.category, f.text, ...(f.tags ?? []), ...(f.entities ?? [])].join(" ").toLowerCase();
          return tokens.every((tok) => hay.includes(tok));
        });
        return workspaceResult(key, {
          total: matched.length,
          results: matched.slice(0, limit).map((f) => {
            const links = factBacklinks(next.drafts, f.id, f.revision);
            return {
              id: f.id,
              category: f.category,
              text: f.text,
              status: f.status ?? "verified",
              sourceKind: f.sourceKind ?? "manual",
              confidence: f.confidence ?? null,
              tags: f.tags ?? [],
              entities: f.entities ?? [],
              locked: f.locked === true,
              revision: f.revision,
              updatedAt: f.updatedAt ?? 0,
              backlinkCount: links.length,
              staleCount: links.filter((l) => l.stale).length,
            };
          }),
        });
      }
      case "knowledge_match": {
        const { text, sectionTitle, nodeType, limit } = input<"knowledge_match">();
        const suggestedCategory = classifyClaimCategory(text, { sectionTitle, nodeType });
        const { tags: suggestedTags, entities: suggestedEntities } = extractClaimMetadata(text, { sectionTitle });
        const matches = matchClaimToFacts(text, next.facts, { sectionTitle, nodeType, limit });
        return workspaceResult(key, { suggestedCategory, suggestedTags, suggestedEntities, matches });
      }
      case "resume_extract_facts": {
        const { id, revision, markUnverified } = input<"resume_extract_facts">();
        const target = next.drafts.find((d) => d.id === id);
        if (!target) throw Error("Draft unavailable.");
        if (revision !== undefined && target.revision !== revision) throw Error("This draft is no longer current.");
        if (target.lockMode === "resume") throw Error("Unlock this resume before extracting facts.");
        const extracted = extractFactsFromDraft(target, next.facts, next.edges ?? [], { markUnverified });
        next.facts = extracted.facts;
        next.edges = extracted.edges;
        if (extracted.draftChanged) {
          upsert(next.drafts, { ...extracted.draft, revision: target.revision + 1 });
        }
        next.version++;
        value = next;
        return workspaceResult(key, {
          workspace: next,
          createdCount: extracted.createdCount,
          linkedCount: extracted.linkedCount,
          edgeCount: extracted.edgeCount,
        });
      }
      case "resume_derive": {
        const a = input<"resume_derive">();
        if (!next.folders.some((f) => f.id === a.folderId)) throw Error("Folder unavailable.");
        const seen = new Set<string>();
        const selectedFacts = a.factIds.flatMap((factId) => {
          if (seen.has(factId)) return [];
          seen.add(factId);
          const found = next.facts.find((f) => f.id === factId);
          if (!found) throw Error("Item unavailable");
          return [found];
        });
        const baseDraft = a.baseDraftId ? next.drafts.find((d) => d.id === a.baseDraftId) : undefined;
        if (a.baseDraftId && !baseDraft) throw Error("Item unavailable");
        const children = deriveDraftChildrenFromFacts(selectedFacts, next.edges ?? [], {
          baseDraft,
          origin: "manual",
        });
        const design = a.design
          ? { ...(baseDraft?.design ?? layoutPresets[0].design), ...a.design }
          : structuredClone(baseDraft?.design ?? layoutPresets[0].design);
        next.drafts.push(createDraft({ id: crypto.randomUUID(), folderId: a.folderId, name: a.name, children, design }));
        break;
      }
      case "history":
      case "history_metadata":
      case "draft_compare":
        return workspaceResult(key, []);
      case "grants":
        return workspaceResult(key, { grants: [] });
      default:
        throw Error("Sign in to use this account feature.");
    }
    next.version++;
    const result = workspaceResult(key, next);
    value = next;
    return result;
  };
  return { read: () => value, call };
}

export function guestAccountPayload(draft: ResumeDraft, folderId: string): WorkspaceActionInput<"draft_save"> {
  return {
    name: draft.name, folderId, children: structuredClone(draft.children),
    design: structuredClone(draft.design), photo: draft.photo,
  };
}

const handoffKey = "resume-guest-account-handoff:v1";
const handoffLifetime = 15 * 60_000;

// Only bridge an explicit account-save request across an OAuth redirect.
// Ordinary guest editing does not write a draft to browser storage.
export function setGuestHandoff(draft: ResumeDraft | null): boolean {
  try {
    if (draft) sessionStorage.setItem(handoffKey, JSON.stringify({ at: Date.now(), draft }));
    else sessionStorage.removeItem(handoffKey);
    return true;
  } catch { return false; }
}

export function readGuestHandoff(): ResumeDraft | undefined {
  try {
    const raw = sessionStorage.getItem(handoffKey);
    if (!raw) return;
    const value = JSON.parse(raw) as { at?: number; draft?: ResumeDraft };
    if (typeof value.at === "number" && value.at <= Date.now() && Date.now() - value.at < handoffLifetime &&
      value.draft && typeof value.draft.id === "string" && typeof value.draft.name === "string" &&
      Array.isArray(value.draft.children)) return value.draft;
    setGuestHandoff(null);
  } catch { setGuestHandoff(null); }
}
