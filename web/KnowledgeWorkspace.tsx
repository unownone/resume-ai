import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  AlertDescription,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  Field,
  FieldDescription,
  FieldLabel,
  Input,
  Kbd,
  KeyValueList,
  NativeSelect,
  NativeSelectOption,
  Progress,
  ResponsiveActionDialog,
  ResponsiveInspector,
  Separator,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  Toggle,
} from "@unownone/destiny";
import {
  ArrowUpDown,
  CheckCircle2,
  ExternalLink,
  FileUp,
  GitBranch,
  GitMerge,
  Layers,
  Link2,
  Lock,
  Maximize2,
  Pencil,
  Plus,
  Search,
  ShieldAlert,
  Trash2,
  X,
} from "lucide-react";
import {
  factBacklinks,
  type FactBacklink,
  type KnowledgeEdge,
  type KnowledgeFact,
  type ResumeDraft,
} from "../packages/knowledge/index.ts";
import { errorText } from "./api-contract.ts";
import type {
  KnowledgeSearchHit,
  WorkspaceCall,
} from "./workspace-actions.ts";
import {
  KnowledgeGraphCanvas,
  clusterMeta,
  type GraphLayers,
  type SelectedGraphItem,
} from "./KnowledgeGraphCanvas.tsx";
import { DeriveFromGraphDialog } from "./EditorGrounding.tsx";
import "./knowledge-workspace.css";

const DEFAULT_CATEGORIES = [
  "Roles",
  "Projects",
  "Metrics",
  "Skills",
  "Education",
  "Stories",
  "Identity",
  "Unsorted",
];

const EDGE_TYPES = [
  { value: "supports", label: "Supports" },
  { value: "part_of", label: "Part of" },
  { value: "uses", label: "Uses" },
  { value: "derived_from", label: "Derived from" },
  { value: "related", label: "Related" },
];

const SOURCE_LABELS: Record<string, string> = {
  manual: "Manual",
  import: "Imported",
  resume_extract: "Extracted from resume",
  auto_recreated: "Auto-recreated",
  mcp: "MCP inferred",
};

type SortKey = "fact" | "category" | "status" | "confidence" | "used" | "updated";
type SortDir = "asc" | "desc";

function formatShortDate(ts?: number): string {
  if (!ts || !Number.isFinite(ts)) return "—";
  try {
    return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(new Date(ts));
  } catch {
    return "—";
  }
}

function parseCsvList(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(",")
        .map((s) => s.trim())
        .filter((s) => s.length > 0)
        .slice(0, 32),
    ),
  );
}

function snippet(text: string, max = 72): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  return clean.slice(0, max - 1).trimEnd() + "…";
}

function localSearchHits(
  facts: KnowledgeFact[],
  backlinksByFact: Record<string, FactBacklink[]>,
  query: string,
  category?: string,
  reviewOnly?: boolean,
): KnowledgeSearchHit[] {
  const tokens = query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  return facts
    .filter((f) => {
      if (reviewOnly && f.status !== "unverified") return false;
      if (category && category !== "all" && f.category.toLowerCase() !== category.toLowerCase()) return false;
      if (!tokens.length) return true;
      const hay = [f.category, f.text, ...(f.tags ?? []), ...(f.entities ?? [])].join(" ").toLowerCase();
      return tokens.every((tok) => hay.includes(tok));
    })
    .map((f) => {
      const bl = backlinksByFact[f.id] ?? [];
      return {
        id: f.id,
        category: f.category,
        text: f.text,
        status: f.status ?? "verified",
        sourceKind: f.sourceKind ?? "manual",
        confidence: f.confidence ?? null,
        tags: f.tags ?? [],
        entities: f.entities ?? [],
        locked: Boolean(f.locked),
        revision: f.revision,
        updatedAt: f.updatedAt ?? 0,
        backlinkCount: bl.length,
        staleCount: bl.filter((b) => b.stale).length,
      };
    });
}

export interface KnowledgeWorkspaceProps {
  facts: KnowledgeFact[];
  edges: KnowledgeEdge[];
  drafts: ResumeDraft[];
  folderId?: string;
  initialSelectedFactId?: string | null;
  call: WorkspaceCall;
  busy: boolean;
  onToast: (message: string) => void;
  onOpenDraft: (draft: ResumeDraft) => void;
}

export function KnowledgeWorkspace({
  facts,
  edges,
  drafts,
  folderId,
  initialSelectedFactId,
  call,
  busy,
  onToast,
  onOpenDraft,
}: KnowledgeWorkspaceProps) {
  const [viewTab, setViewTab] = useState<"graph" | "list" | "categories">("graph");
  const [reviewOnly, setReviewOnly] = useState(false);
  const [focusCategory, setFocusCategory] = useState<string | null>(null);
  const [listCategory, setListCategory] = useState("all");
  const [listQuery, setListQuery] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("updated");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [layers, setLayers] = useState<GraphLayers>({
    clusters: true,
    links: true,
    similarity: true,
    tags: true,
    resumes: true,
  });
  const [mobileLayersOpen, setMobileLayersOpen] = useState(false);
  const [fitSignal, setFitSignal] = useState(0);
  const [selected, setSelected] = useState<SelectedGraphItem>(() =>
    initialSelectedFactId ? { kind: "fact", id: initialSelectedFactId } : null,
  );
  const [working, setWorking] = useState(false);
  const [deriveOpen, setDeriveOpen] = useState(false);

  useEffect(() => {
    if (initialSelectedFactId && facts.some((f) => f.id === initialSelectedFactId)) {
      setSelected({ kind: "fact", id: initialSelectedFactId });
    }
  }, [initialSelectedFactId, facts]);

  // Command palette state
  const [cmdOpen, setCmdOpen] = useState(false);
  const [cmdQuery, setCmdQuery] = useState("");
  const [cmdHits, setCmdHits] = useState<KnowledgeSearchHit[]>([]);
  const [listHits, setListHits] = useState<KnowledgeSearchHit[] | null>(null);

  // Dialog states
  const [factDialogOpen, setFactDialogOpen] = useState(false);
  const [editingFact, setEditingFact] = useState<KnowledgeFact | null>(null);
  const [factCategory, setFactCategory] = useState("Roles");
  const [factCustomCategory, setFactCustomCategory] = useState("");
  const [factText, setFactText] = useState("");
  const [factTags, setFactTags] = useState("");
  const [factEntities, setFactEntities] = useState("");
  const [factStatus, setFactStatus] = useState<"verified" | "unverified">("unverified");
  const [factError, setFactError] = useState("");

  const [extractOpen, setExtractOpen] = useState(false);
  const [extractDraftId, setExtractDraftId] = useState(() => drafts[0]?.id ?? "");
  const [extractMarkUnverified, setExtractMarkUnverified] = useState(true);
  const [extractError, setExtractError] = useState("");

  const [mergeOpen, setMergeOpen] = useState(false);
  const [mergeTargetId, setMergeTargetId] = useState("");
  const [mergeError, setMergeError] = useState("");

  const [newEdgeTarget, setNewEdgeTarget] = useState("");
  const [newEdgeType, setNewEdgeType] = useState("supports");

  const searchTriggerRef = useRef<HTMLButtonElement | null>(null);

  const backlinksByFact = useMemo(() => {
    const map: Record<string, FactBacklink[]> = {};
    for (const fact of facts) {
      map[fact.id] = factBacklinks(drafts, fact.id, fact.revision);
    }
    return map;
  }, [facts, drafts]);

  const unverifiedCount = useMemo(
    () => facts.filter((f) => f.status === "unverified").length,
    [facts],
  );

  const categoryNames = useMemo(() => {
    const set = new Set<string>(DEFAULT_CATEGORIES);
    for (const f of facts) {
      if (f.category?.trim()) set.add(f.category.trim());
    }
    return Array.from(set);
  }, [facts]);

  const graphFacts = useMemo(
    () => (reviewOnly ? facts.filter((f) => f.status === "unverified") : facts),
    [facts, reviewOnly],
  );

  // Sync extract draft default when drafts list updates
  useEffect(() => {
    if (!drafts.length) {
      setExtractDraftId("");
    } else if (!drafts.some((d) => d.id === extractDraftId)) {
      setExtractDraftId(drafts[0].id);
    }
  }, [drafts, extractDraftId]);

  // Keep selection valid after deletes/merges
  useEffect(() => {
    if (!selected) return;
    if (selected.kind === "fact" && !facts.some((f) => f.id === selected.id)) {
      setSelected(null);
    } else if (selected.kind === "resume" && !drafts.some((d) => d.id === selected.id)) {
      setSelected(null);
    }
  }, [facts, drafts, selected]);

  // Cmd/Ctrl+K global shortcut
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setFactDialogOpen(false);
        setExtractOpen(false);
        setMergeOpen(false);
        setCmdOpen((open) => !open);
      } else if (e.key === "Escape" && !cmdOpen && !factDialogOpen && !extractOpen && !mergeOpen) {
        if (selected) setSelected(null);
        else if (focusCategory) setFocusCategory(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [cmdOpen, factDialogOpen, extractOpen, mergeOpen, selected, focusCategory]);

  // Live knowledge_search for Command Palette
  useEffect(() => {
    if (!cmdOpen) return;
    const q = cmdQuery.trim();
    const fallback = localSearchHits(facts, backlinksByFact, q);
    setCmdHits(fallback.slice(0, 20));
    let cancelled = false;
    const timer = window.setTimeout(() => {
      call("knowledge_search", { query: q || undefined, limit: 25 })
        .then((res) => {
          if (!cancelled) setCmdHits(res.results);
        })
        .catch(() => {
          if (!cancelled) setCmdHits(fallback.slice(0, 20));
        });
    }, 120);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [cmdOpen, cmdQuery, facts, backlinksByFact, call]);

  // Live knowledge_search for List view
  useEffect(() => {
    if (viewTab !== "list") return;
    const q = listQuery.trim();
    if (!q && listCategory === "all" && !reviewOnly) {
      setListHits(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      call("knowledge_search", {
        query: q || undefined,
        category: listCategory !== "all" ? listCategory : undefined,
        status: reviewOnly ? "unverified" : undefined,
        limit: 100,
      })
        .then((res) => {
          if (!cancelled) setListHits(res.results);
        })
        .catch(() => {
          if (!cancelled) {
            setListHits(localSearchHits(facts, backlinksByFact, q, listCategory, reviewOnly));
          }
        });
    }, 150);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [viewTab, listQuery, listCategory, reviewOnly, facts, backlinksByFact, call]);

  const listRows = useMemo(() => {
    const base =
      listHits ??
      localSearchHits(facts, backlinksByFact, listQuery, listCategory, reviewOnly);
    const collator = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });
    const dir = sortDir === "asc" ? 1 : -1;
    return [...base].sort((a, b) => {
      switch (sortKey) {
        case "fact":
          return collator.compare(a.text, b.text) * dir;
        case "category":
          return collator.compare(a.category, b.category) * dir;
        case "status":
          return collator.compare(a.status, b.status) * dir;
        case "confidence":
          return ((a.confidence ?? -1) - (b.confidence ?? -1)) * dir;
        case "used":
          return (a.backlinkCount - b.backlinkCount) * dir;
        case "updated":
        default:
          return (a.updatedAt - b.updatedAt) * dir;
      }
    });
  }, [listHits, facts, backlinksByFact, listQuery, listCategory, reviewOnly, sortKey, sortDir]);

  const categoryCards = useMemo(() => {
    const filtered = reviewOnly ? facts.filter((f) => f.status === "unverified") : facts;
    const map = new Map<string, { meta: ReturnType<typeof clusterMeta>; items: KnowledgeFact[] }>();
    for (const f of filtered) {
      const meta = clusterMeta(f.category);
      const entry = map.get(meta.key);
      if (entry) entry.items.push(f);
      else map.set(meta.key, { meta, items: [f] });
    }
    return Array.from(map.values()).sort(
      (a, b) => a.meta.order - b.meta.order || a.meta.label.localeCompare(b.meta.label),
    );
  }, [facts, reviewOnly]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortKey(key);
      setSortDir(key === "updated" || key === "confidence" || key === "used" ? "desc" : "asc");
    }
  };

  const openNewFact = useCallback(() => {
    setEditingFact(null);
    setFactCategory("Roles");
    setFactCustomCategory("");
    setFactText("");
    setFactTags("");
    setFactEntities("");
    setFactStatus("unverified");
    setFactError("");
    setFactDialogOpen(true);
  }, []);

  const openEditFact = useCallback((fact: KnowledgeFact) => {
    setEditingFact(fact);
    if (DEFAULT_CATEGORIES.includes(fact.category)) {
      setFactCategory(fact.category);
      setFactCustomCategory("");
    } else {
      setFactCategory("__custom__");
      setFactCustomCategory(fact.category);
    }
    setFactText(fact.text);
    setFactTags((fact.tags ?? []).join(", "));
    setFactEntities((fact.entities ?? []).join(", "));
    setFactStatus(fact.status ?? "verified");
    setFactError("");
    setFactDialogOpen(true);
  }, []);

  const runAction = async (fn: () => Promise<void>) => {
    if (working || busy) return;
    setWorking(true);
    try {
      await fn();
    } catch (e) {
      onToast(errorText(e));
    } finally {
      setWorking(false);
    }
  };

  const submitFact = async () => {
    const category =
      factCategory === "__custom__" ? factCustomCategory.trim() : factCategory.trim();
    const text = factText.trim();
    if (!category) {
      setFactError("Choose or enter a category.");
      return;
    }
    if (!text) {
      setFactError("Enter the fact statement.");
      return;
    }
    setFactError("");
    setWorking(true);
    try {
      const result = await call("fact_save", {
        ...(editingFact ? { id: editingFact.id } : {}),
        category,
        text,
        status: factStatus,
        sourceKind: editingFact?.sourceKind ?? "manual",
        tags: parseCsvList(factTags),
        entities: parseCsvList(factEntities),
        locked: editingFact?.locked,
      });
      setFactDialogOpen(false);
      const saved =
        editingFact ??
        result.facts.find((f) => f.text === text && f.category === category) ??
        result.facts.at(-1);
      if (saved) setSelected({ kind: "fact", id: saved.id });
      onToast(editingFact ? "Fact updated." : "Fact added to knowledge graph.");
    } catch (e) {
      setFactError(errorText(e));
    } finally {
      setWorking(false);
    }
  };

  const submitExtract = async () => {
    if (!extractDraftId) {
      setExtractError("Choose a resume to extract facts from.");
      return;
    }
    setExtractError("");
    setWorking(true);
    try {
      const res = await call("resume_extract_facts", {
        id: extractDraftId,
        markUnverified: extractMarkUnverified,
      });
      setExtractOpen(false);
      setFitSignal((n) => n + 1);
      onToast(
        `Extracted ${res.createdCount} new ${res.createdCount === 1 ? "fact" : "facts"}, linked ${res.linkedCount} claims, added ${res.edgeCount} ${res.edgeCount === 1 ? "edge" : "edges"}.`,
      );
    } catch (e) {
      setExtractError(errorText(e));
    } finally {
      setWorking(false);
    }
  };

  const selectedFact =
    selected?.kind === "fact" ? facts.find((f) => f.id === selected.id) ?? null : null;
  const selectedResume =
    selected?.kind === "resume" ? drafts.find((d) => d.id === selected.id) ?? null : null;

  const selectedFactEdges = useMemo(() => {
    if (!selectedFact) return [];
    return edges.filter((e) => e.from === selectedFact.id || e.to === selectedFact.id);
  }, [edges, selectedFact]);

  const mergeTargets = useMemo(() => {
    if (!selectedFact) return [];
    return facts.filter((f) => f.id !== selectedFact.id);
  }, [facts, selectedFact]);

  const edgeTargets = useMemo(() => {
    if (!selectedFact) return [];
    return facts.filter((f) => f.id !== selectedFact.id);
  }, [facts, selectedFact]);

  const openMergeDialog = () => {
    if (!selectedFact || selectedFact.locked) return;
    const verifiedFirst =
      mergeTargets.find((f) => f.status !== "unverified") ?? mergeTargets[0];
    setMergeTargetId(verifiedFirst?.id ?? "");
    setMergeError("");
    setMergeOpen(true);
  };

  const submitMerge = async () => {
    if (!selectedFact || !mergeTargetId) {
      setMergeError("Select a target fact to merge into.");
      return;
    }
    setMergeError("");
    setWorking(true);
    try {
      await call("fact_merge", { sourceId: selectedFact.id, targetId: mergeTargetId });
      setMergeOpen(false);
      setSelected({ kind: "fact", id: mergeTargetId });
      onToast("Facts merged. Resume links remapped.");
    } catch (e) {
      setMergeError(errorText(e));
    } finally {
      setWorking(false);
    }
  };

  const selectedResumeFacts = useMemo(() => {
    if (!selectedResume) return [];
    const list: Array<{ fact: KnowledgeFact; link: FactBacklink }> = [];
    for (const fact of facts) {
      const hit = (backlinksByFact[fact.id] ?? []).find((b) => b.draftId === selectedResume.id);
      if (hit) list.push({ fact, link: hit });
    }
    return list;
  }, [selectedResume, facts, backlinksByFact]);

  const isDisabled = busy || working;

  const confirmFact = (fact: KnowledgeFact) =>
    runAction(async () => {
      await call("fact_verify", {
        id: fact.id,
        status: "verified",
        confidence: Math.max(fact.confidence ?? 0, 100),
      });
      onToast("Fact confirmed.");
    });

  const toggleLockFact = (fact: KnowledgeFact, locked: boolean) =>
    runAction(async () => {
      await call("fact_verify", {
        id: fact.id,
        status: fact.status ?? "verified",
        locked,
      });
      onToast(locked ? "Fact locked." : "Fact unlocked.");
    });

  const deleteFact = (fact: KnowledgeFact) =>
    runAction(async () => {
      await call("remove", { collection: "facts", id: fact.id });
      setSelected(null);
      onToast("Fact removed. Resume text was preserved.");
    });

  const addEdge = (fromId: string) =>
    runAction(async () => {
      if (!newEdgeTarget || newEdgeTarget === fromId) return;
      await call("edge_save", {
        from: fromId,
        to: newEdgeTarget,
        type: newEdgeType,
        auto: false,
      });
      setNewEdgeTarget("");
      onToast("Link added.");
    });

  const removeEdge = (edge: KnowledgeEdge) =>
    runAction(async () => {
      if (!edge.id) return;
      await call("edge_delete", { id: edge.id });
      onToast("Link removed.");
    });

  const confidenceValue = Math.max(
    0,
    Math.min(100, Math.round(selectedFact?.confidence ?? (selectedFact?.status === "unverified" ? 70 : 100))),
  );
  const confidenceClass =
    confidenceValue >= 80
      ? "kg-confidence-ok"
      : confidenceValue >= 50
        ? "kg-confidence-signal"
        : "kg-confidence-low";

  return (
    <div className="kg-workspace">
      {/* Top Bar */}
      <header className="kg-topbar">
        <div className="kg-topbar-lead">
          <h1 className="kg-title">Knowledge base</h1>
          <span className="kg-count">
            {facts.length} {facts.length === 1 ? "fact" : "facts"} · {edges.length}{" "}
            {edges.length === 1 ? "link" : "links"}
          </span>
          {unverifiedCount > 0 && (
            <Button
              variant="outline"
              size="sm"
              className="kg-review-pill"
              aria-pressed={reviewOnly}
              onClick={() => setReviewOnly((v) => !v)}
            >
              <ShieldAlert size={13} aria-hidden="true" />
              Needs review ({unverifiedCount})
            </Button>
          )}
        </div>
        <div className="kg-topbar-actions">
          {folderId && (
            <Button
              variant="outline"
              size="sm"
              className="line"
              disabled={!facts.length || isDisabled}
              onClick={() => setDeriveOpen(true)}
            >
              <GitBranch size={14} aria-hidden="true" />
              Derive resume
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            className="line"
            disabled={!drafts.length || isDisabled}
            onClick={() => {
              setExtractError("");
              setExtractOpen(true);
            }}
          >
            <FileUp size={14} aria-hidden="true" />
            Extract resume
          </Button>
          <Button
            variant="default"
            size="sm"
            className="primary"
            disabled={isDisabled}
            onClick={openNewFact}
          >
            <Plus size={14} aria-hidden="true" />
            New fact
          </Button>
        </div>
      </header>

      <Tabs
        value={viewTab}
        onValueChange={(v) => setViewTab(v as "graph" | "list" | "categories")}
        className="kg-tabs-root"
      >
        {/* Sub-topbar */}
        <div className="kg-subbar">
          <div className="kg-subbar-left">
            <TabsList className="kg-tabs-list" aria-label="Knowledge views">
              <TabsTrigger value="graph">Graph</TabsTrigger>
              <TabsTrigger value="list">List</TabsTrigger>
              <TabsTrigger value="categories">Categories</TabsTrigger>
            </TabsList>

            <Button
              ref={searchTriggerRef}
              variant="outline"
              size="sm"
              className="kg-search-trigger"
              onClick={() => setCmdOpen(true)}
            >
              <Search size={13} aria-hidden="true" />
              <span>Search knowledge…</span>
              <Kbd>⌘K</Kbd>
            </Button>
          </div>

          <div className="kg-subbar-right">
            {viewTab === "graph" && (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  className="kg-layers-mobile-btn line"
                  aria-expanded={mobileLayersOpen}
                  onClick={() => setMobileLayersOpen((o) => !o)}
                >
                  <Layers size={14} aria-hidden="true" /> Layers
                </Button>
                <div className={`kg-layer-group${mobileLayersOpen ? " is-open" : ""}`} style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                  <Toggle
                    size="sm"
                    className="kg-layer-chip"
                    pressed={layers.clusters}
                    onPressedChange={(v) => setLayers((l) => ({ ...l, clusters: v }))}
                  >
                    Clusters
                  </Toggle>
                  <Toggle
                    size="sm"
                    className="kg-layer-chip"
                    pressed={layers.links}
                    onPressedChange={(v) => setLayers((l) => ({ ...l, links: v }))}
                  >
                    Links
                  </Toggle>
                  <Toggle
                    size="sm"
                    className="kg-layer-chip"
                    pressed={layers.similarity}
                    onPressedChange={(v) => setLayers((l) => ({ ...l, similarity: v }))}
                  >
                    Similarity
                  </Toggle>
                  <Toggle
                    size="sm"
                    className="kg-layer-chip"
                    pressed={layers.tags}
                    onPressedChange={(v) => setLayers((l) => ({ ...l, tags: v }))}
                  >
                    Tags &amp; Skills
                  </Toggle>
                  <Toggle
                    size="sm"
                    className="kg-layer-chip"
                    pressed={layers.resumes}
                    onPressedChange={(v) => setLayers((l) => ({ ...l, resumes: v }))}
                  >
                    Resumes
                  </Toggle>
                  <Toggle
                    size="sm"
                    className="kg-layer-chip kg-layer-chip--signal"
                    pressed={reviewOnly}
                    onPressedChange={setReviewOnly}
                  >
                    Needs review only
                  </Toggle>
                  <Button
                    variant="outline"
                    size="sm"
                    className="kg-layer-chip"
                    onClick={() => setFitSignal((n) => n + 1)}
                  >
                    <Maximize2 size={12} aria-hidden="true" /> Fit
                  </Button>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Main Stage + Inspector */}
        <div className="kg-body">
          <div className="kg-stage-column">
            <TabsContent value="graph" className="kg-tab-panel">
              {focusCategory && (
                <div className="kg-filter-banner" style={{ margin: "10px 14px 0" }}>
                  <span>Focused cluster: {focusCategory}</span>
                  <Button variant="ghost" size="sm" onClick={() => setFocusCategory(null)}>
                    Clear focus
                  </Button>
                </div>
              )}
              <KnowledgeGraphCanvas
                facts={graphFacts}
                allFactCount={facts.length}
                edges={edges}
                drafts={drafts}
                backlinksByFact={backlinksByFact}
                layers={layers}
                selected={selected}
                onSelect={setSelected}
                focusCategory={focusCategory}
                fitSignal={fitSignal}
                onNewFact={openNewFact}
                onExtractResume={() => {
                  setExtractError("");
                  setExtractOpen(true);
                }}
              />
            </TabsContent>

            <TabsContent value="list" className="kg-tab-panel kg-tab-panel--scroll">
              {reviewOnly && (
                <div className="kg-filter-banner">
                  <span>Showing Needs review only ({listRows.length})</span>
                  <Button variant="ghost" size="sm" onClick={() => setReviewOnly(false)}>
                    Clear filter
                  </Button>
                </div>
              )}
              <div className="kg-list-toolbar">
                <div className="kg-list-search">
                  <Input
                    type="search"
                    aria-label="Search facts"
                    placeholder="Search facts, tags, or entities…"
                    value={listQuery}
                    onChange={(e) => setListQuery(e.target.value)}
                  />
                </div>
                <NativeSelect
                  aria-label="Filter by category"
                  value={listCategory}
                  onChange={(e) => setListCategory(e.target.value)}
                >
                  <NativeSelectOption value="all">All categories</NativeSelectOption>
                  {categoryNames.map((cat) => (
                    <NativeSelectOption key={cat} value={cat}>
                      {cat}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </div>

              {listRows.length === 0 ? (
                <Empty>
                  <EmptyHeader>
                    <EmptyTitle>No matching facts</EmptyTitle>
                    <EmptyDescription>
                      Try clearing your search or category filter, or add a new fact.
                    </EmptyDescription>
                  </EmptyHeader>
                  <EmptyContent>
                    <Button variant="outline" size="sm" onClick={openNewFact}>
                      <Plus size={14} aria-hidden="true" /> New fact
                    </Button>
                  </EmptyContent>
                </Empty>
              ) : (
                <div className="kg-table-wrap">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        {(
                          [
                            ["fact", "Fact"],
                            ["category", "Category"],
                            ["status", "Status"],
                            ["confidence", "Confidence"],
                            ["used", "Used in"],
                            ["updated", "Updated"],
                          ] as [SortKey, string][]
                        ).map(([key, label]) => (
                          <TableHead
                            key={key}
                            scope="col"
                            aria-sort={
                              sortKey === key
                                ? sortDir === "asc"
                                  ? "ascending"
                                  : "descending"
                                : "none"
                            }
                          >
                            <Button
                              variant="ghost"
                              size="sm"
                              className="kg-sort-btn"
                              onClick={() => toggleSort(key)}
                            >
                              {label}
                              <ArrowUpDown size={12} aria-hidden="true" />
                            </Button>
                          </TableHead>
                        ))}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {listRows.map((row) => {
                        const meta = clusterMeta(row.category);
                        const isSel = selected?.kind === "fact" && selected.id === row.id;
                        return (
                          <TableRow
                            key={row.id}
                            className="kg-table-row"
                            data-selected={isSel ? "true" : "false"}
                          >
                            <TableCell>
                              <Button
                                variant="ghost"
                                size="sm"
                                className="kg-fact-cell-btn"
                                onClick={() => setSelected({ kind: "fact", id: row.id })}
                              >
                                {row.locked && <Lock size={12} aria-hidden="true" />}
                                <span>{snippet(row.text, 84)}</span>
                              </Button>
                            </TableCell>
                            <TableCell>
                              <Badge variant="outline">
                                <span
                                  className="kg-cat-dot"
                                  style={{ background: meta.stroke }}
                                  aria-hidden="true"
                                />
                                {row.category}
                              </Badge>
                            </TableCell>
                            <TableCell>
                              <Badge
                                variant="outline"
                                className={
                                  row.status === "unverified"
                                    ? "kg-status-unverified"
                                    : "kg-status-verified"
                                }
                              >
                                {row.status === "unverified" ? "Needs review" : "Verified"}
                              </Badge>
                            </TableCell>
                            <TableCell style={{ fontVariantNumeric: "tabular-nums" }}>
                              {row.confidence != null ? `${Math.round(row.confidence)}%` : "—"}
                            </TableCell>
                            <TableCell style={{ fontVariantNumeric: "tabular-nums" }}>
                              {row.backlinkCount}
                              {row.staleCount > 0 && (
                                <Badge variant="outline" style={{ marginLeft: 6 }}>
                                  {row.staleCount} stale
                                </Badge>
                              )}
                            </TableCell>
                            <TableCell style={{ fontVariantNumeric: "tabular-nums" }}>
                              {formatShortDate(row.updatedAt)}
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              )}
            </TabsContent>

            <TabsContent value="categories" className="kg-tab-panel kg-tab-panel--scroll">
              {reviewOnly && (
                <div className="kg-filter-banner">
                  <span>Showing Needs review only</span>
                  <Button variant="ghost" size="sm" onClick={() => setReviewOnly(false)}>
                    Clear filter
                  </Button>
                </div>
              )}
              {categoryCards.length === 0 ? (
                <Empty>
                  <EmptyHeader>
                    <EmptyTitle>No categories yet</EmptyTitle>
                    <EmptyDescription>
                      Extract a resume or add facts to group them into career clusters.
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              ) : (
                <div className="kg-cat-grid">
                  {categoryCards.map((group) => {
                    const reviewCount = group.items.filter((i) => i.status === "unverified").length;
                    return (
                      <Card key={group.meta.key} className="kg-cat-card">
                        <CardHeader>
                          <div className="kg-link-item-row">
                            <CardTitle style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 15 }}>
                              <span
                                className="kg-cat-dot"
                                style={{ background: group.meta.stroke }}
                                aria-hidden="true"
                              />
                              {group.meta.label}
                            </CardTitle>
                            <div className="kg-badge-row">
                              <Badge variant="secondary">{group.items.length}</Badge>
                              {reviewCount > 0 && (
                                <Badge variant="outline" className="kg-status-unverified">
                                  {reviewCount} review
                                </Badge>
                              )}
                            </div>
                          </div>
                          <CardDescription>
                            Atomic facts grouped under {group.meta.label}.
                          </CardDescription>
                        </CardHeader>
                        <CardContent>
                          <div className="kg-cat-items">
                            {group.items.slice(0, 5).map((item) => (
                              <Button
                                key={item.id}
                                variant="ghost"
                                size="sm"
                                className="kg-cat-item-btn"
                                onClick={() => setSelected({ kind: "fact", id: item.id })}
                              >
                                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                  {snippet(item.text, 44)}
                                </span>
                                {item.status === "unverified" && (
                                  <ShieldAlert size={12} style={{ color: "var(--signal)", flex: "none" }} aria-hidden="true" />
                                )}
                              </Button>
                            ))}
                            {group.items.length > 5 && (
                              <span className="kg-count" style={{ paddingLeft: 8 }}>
                                +{group.items.length - 5} more
                              </span>
                            )}
                          </div>
                        </CardContent>
                        <CardFooter>
                          <Button
                            variant="outline"
                            size="sm"
                            className="line"
                            onClick={() => {
                              setFocusCategory(group.meta.key);
                              setViewTab("graph");
                            }}
                          >
                            Filter in graph
                          </Button>
                        </CardFooter>
                      </Card>
                    );
                  })}
                </div>
              )}
            </TabsContent>
          </div>

          {/* Right-hand Desktop Inspector / Mobile Bottom Sheet */}
          <ResponsiveInspector
            open={Boolean(selectedFact || selectedResume)}
            onOpenChange={(open) => {
              if (!open) setSelected(null);
            }}
            className="kg-inspector-slot"
            description={selectedFact ? selectedFact.category : "Derived resume view"}
            title={
              selectedFact
                ? snippet(selectedFact.text, 48)
                : selectedResume?.name ?? "Inspector"
            }
          >
            {selectedFact && (
              <div className="kg-inspector-body">
                <div className="kg-badge-row">
                  <Badge
                    variant="outline"
                    className={
                      selectedFact.status === "unverified"
                        ? "kg-status-unverified"
                        : "kg-status-verified"
                    }
                  >
                    {selectedFact.status === "unverified" ? "Needs review" : "Verified"}
                  </Badge>
                  <Badge variant="secondary">rev {selectedFact.revision}</Badge>
                  {selectedFact.locked && (
                    <Badge variant="outline">
                      <Lock size={11} aria-hidden="true" /> Locked
                    </Badge>
                  )}
                </div>

                <p className="kg-fact-text-box">{selectedFact.text}</p>

                <KeyValueList
                  columns="single"
                  items={[
                    { label: "Source", value: SOURCE_LABELS[selectedFact.sourceKind ?? "manual"] ?? selectedFact.sourceKind ?? "Manual" },
                    { label: "Updated", value: formatShortDate(selectedFact.updatedAt) },
                  ]}
                />

                <div className="kg-section">
                  <div className="kg-section-head">
                    <span>Confidence</span>
                    <span>{confidenceValue}%</span>
                  </div>
                  <Progress value={confidenceValue} className={confidenceClass} aria-label={`Confidence ${confidenceValue}%`} />
                </div>

                <div className="kg-link-item-row" style={{ padding: "4px 0" }}>
                  <span style={{ fontSize: 13, fontWeight: 600 }}>Lock fact</span>
                  <Switch
                    checked={Boolean(selectedFact.locked)}
                    disabled={isDisabled}
                    aria-label="Lock fact against destructive merge or delete"
                    onCheckedChange={(checked) => toggleLockFact(selectedFact, checked)}
                  />
                </div>

                {((selectedFact.tags?.length ?? 0) > 0 || (selectedFact.entities?.length ?? 0) > 0) && (
                  <div className="kg-section">
                    <div className="kg-section-head">
                      <span>Tags &amp; entities</span>
                    </div>
                    <div className="kg-badge-row">
                      {(selectedFact.tags ?? []).map((t) => (
                        <Badge key={`tag:${t}`} variant="secondary">#{t}</Badge>
                      ))}
                      {(selectedFact.entities ?? []).map((ent) => (
                        <Badge key={`ent:${ent}`} variant="outline">{ent}</Badge>
                      ))}
                    </div>
                  </div>
                )}

                <Separator />

                {/* Verification / Mutation Flywheel */}
                <div className="kg-section">
                  <div className="kg-section-head">
                    <span>Actions</span>
                  </div>
                  <div className="kg-action-row">
                    {selectedFact.status === "unverified" && (
                      <Button
                        variant="default"
                        size="sm"
                        className="primary"
                        disabled={isDisabled}
                        onClick={() => confirmFact(selectedFact)}
                      >
                        <CheckCircle2 size={14} aria-hidden="true" />
                        Confirm fact
                      </Button>
                    )}
                    <Button
                      variant="outline"
                      size="sm"
                      className="line"
                      disabled={isDisabled}
                      onClick={() => openEditFact(selectedFact)}
                    >
                      <Pencil size={13} aria-hidden="true" />
                      Edit
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      className="line"
                      disabled={isDisabled || Boolean(selectedFact.locked) || mergeTargets.length === 0}
                      onClick={openMergeDialog}
                    >
                      <GitMerge size={13} aria-hidden="true" />
                      Merge into…
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={isDisabled || Boolean(selectedFact.locked)}
                      onClick={() => deleteFact(selectedFact)}
                    >
                      <Trash2 size={13} aria-hidden="true" />
                      {selectedFact.status === "unverified" ? "Reject & unlink" : "Delete"}
                    </Button>
                  </div>
                </div>

                <Separator />

                {/* Connections / Edges */}
                <div className="kg-section">
                  <div className="kg-section-head">
                    <span>Connections ({selectedFactEdges.length})</span>
                  </div>
                  {selectedFactEdges.length === 0 ? (
                    <span className="kg-count">No linked facts yet.</span>
                  ) : (
                    selectedFactEdges.map((edge) => {
                      const otherId = edge.from === selectedFact.id ? edge.to : edge.from;
                      const other = facts.find((f) => f.id === otherId);
                      return (
                        <div key={edge.id ?? `${edge.from}:${edge.type}:${edge.to}`} className="kg-link-item">
                          <div className="kg-link-item-row">
                            <Badge variant="outline">{edge.type}</Badge>
                            {edge.id && (
                              <Button
                                variant="ghost"
                                size="sm"
                                aria-label="Remove link"
                                disabled={isDisabled}
                                onClick={() => removeEdge(edge)}
                              >
                                <X size={13} aria-hidden="true" />
                              </Button>
                            )}
                          </div>
                          {other && (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="kg-fact-cell-btn"
                              onClick={() => setSelected({ kind: "fact", id: other.id })}
                            >
                              <Link2 size={12} aria-hidden="true" />
                              <span>{snippet(other.text, 44)}</span>
                            </Button>
                          )}
                        </div>
                      );
                    })
                  )}
                  {edgeTargets.length > 0 && (
                    <div className="kg-add-link-form">
                      <NativeSelect
                        aria-label="Target fact to link"
                        value={newEdgeTarget}
                        onChange={(e) => setNewEdgeTarget(e.target.value)}
                      >
                        <NativeSelectOption value="">Link to another fact…</NativeSelectOption>
                        {edgeTargets.map((t) => (
                          <NativeSelectOption key={t.id} value={t.id}>
                            [{t.category}] {snippet(t.text, 44)}
                          </NativeSelectOption>
                        ))}
                      </NativeSelect>
                      <div className="kg-link-item-row">
                        <NativeSelect
                          aria-label="Link type"
                          value={newEdgeType}
                          onChange={(e) => setNewEdgeType(e.target.value)}
                        >
                          {EDGE_TYPES.map((et) => (
                            <NativeSelectOption key={et.value} value={et.value}>
                              {et.label}
                            </NativeSelectOption>
                          ))}
                        </NativeSelect>
                        <Button
                          variant="outline"
                          size="sm"
                          className="line"
                          disabled={isDisabled || !newEdgeTarget}
                          onClick={() => addEdge(selectedFact.id)}
                        >
                          Add link
                        </Button>
                      </div>
                    </div>
                  )}
                </div>

                <Separator />

                {/* Derived Resume Backlinks */}
                <div className="kg-section">
                  <div className="kg-section-head">
                    <span>Derived resumes ({(backlinksByFact[selectedFact.id] ?? []).length})</span>
                  </div>
                  {(backlinksByFact[selectedFact.id] ?? []).length === 0 ? (
                    <span className="kg-count">Not referenced by any resume yet.</span>
                  ) : (
                    (backlinksByFact[selectedFact.id] ?? []).map((bl) => {
                      const targetDraft = drafts.find((d) => d.id === bl.draftId);
                      return (
                        <div key={`${bl.draftId}:${bl.nodeId}`} className="kg-link-item">
                          <div className="kg-link-item-row">
                            <strong style={{ fontSize: 12 }}>{bl.draftName}</strong>
                            <div className="kg-badge-row">
                              <Badge variant={bl.strength === "strong" ? "secondary" : "outline"}>
                                {bl.strength}
                              </Badge>
                              {bl.stale && (
                                <Badge variant="outline" className="kg-status-unverified">
                                  Stale rev {bl.linkedRevision}→{selectedFact.revision}
                                </Badge>
                              )}
                            </div>
                          </div>
                          <span style={{ color: "var(--muted-foreground)" }}>
                            {snippet(bl.text, 64)}
                          </span>
                          {targetDraft && (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="kg-fact-cell-btn"
                              onClick={() => onOpenDraft(targetDraft)}
                            >
                              <ExternalLink size={12} aria-hidden="true" /> Open in editor
                            </Button>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>

                <Alert>
                  <AlertDescription style={{ fontSize: 12 }}>
                    Public snapshots, PDF, Word, and LaTeX strip all graph metadata, grounding, facts, and edges.
                  </AlertDescription>
                </Alert>
              </div>
            )}

            {selectedResume && (
              <div className="kg-inspector-body">
                <div className="kg-badge-row">
                  <Badge variant="secondary">Rev {selectedResume.revision}</Badge>
                  <Badge variant="outline">
                    {selectedResumeFacts.length} linked {selectedResumeFacts.length === 1 ? "fact" : "facts"}
                  </Badge>
                </div>
                <Button
                  variant="default"
                  size="sm"
                  className="primary"
                  onClick={() => onOpenDraft(selectedResume)}
                >
                  <ExternalLink size={14} aria-hidden="true" /> Open in editor
                </Button>
                <Separator />
                <div className="kg-section">
                  <div className="kg-section-head">
                    <span>Grounded facts</span>
                  </div>
                  {selectedResumeFacts.length === 0 ? (
                    <div className="kg-section">
                      <span className="kg-count">No facts linked to this resume yet.</span>
                      <Button
                        variant="outline"
                        size="sm"
                        className="line"
                        onClick={() => {
                          setExtractDraftId(selectedResume.id);
                          setExtractError("");
                          setExtractOpen(true);
                        }}
                      >
                        <FileUp size={14} aria-hidden="true" /> Extract facts from this resume
                      </Button>
                    </div>
                  ) : (
                    selectedResumeFacts.map(({ fact, link }) => (
                      <div key={fact.id} className="kg-link-item">
                        <div className="kg-link-item-row">
                          <Badge variant="outline">{fact.category}</Badge>
                          <div className="kg-badge-row">
                            <Badge variant={link.strength === "strong" ? "secondary" : "outline"}>
                              {link.strength}
                            </Badge>
                            {link.stale && (
                              <Badge variant="outline" className="kg-status-unverified">
                                Stale
                              </Badge>
                            )}
                          </div>
                        </div>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="kg-fact-cell-btn"
                          onClick={() => setSelected({ kind: "fact", id: fact.id })}
                        >
                          <span>{snippet(fact.text, 64)}</span>
                        </Button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </ResponsiveInspector>
        </div>
      </Tabs>

      {/* Command Palette Search (Cmd/Ctrl+K) */}
      <CommandDialog
        open={cmdOpen}
        onOpenChange={setCmdOpen}
        title="Search knowledge graph"
        description="Search facts, categories, tags, entities, and derived resumes."
      >
        <CommandInput
          placeholder="Type to search facts, tags, or resumes…"
          value={cmdQuery}
          onValueChange={setCmdQuery}
        />
        <CommandList>
          <CommandEmpty>No matching facts or resumes.</CommandEmpty>
          <CommandGroup heading="Facts">
            {cmdHits.map((hit) => (
              <CommandItem
                key={hit.id}
                value={`${hit.category} ${hit.text} ${hit.tags.join(" ")} ${hit.entities.join(" ")}`}
                onSelect={() => {
                  setCmdOpen(false);
                  setSelected({ kind: "fact", id: hit.id });
                  window.requestAnimationFrame(() => {
                    const node = document.querySelector<HTMLElement>(
                      `[data-node-id="${CSS.escape(hit.id)}"]`,
                    );
                    node?.focus({ preventScroll: true });
                  });
                }}
              >
                <span
                  className="kg-cat-dot"
                  style={{ background: clusterMeta(hit.category).stroke }}
                  aria-hidden="true"
                />
                <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {snippet(hit.text, 56)}
                </span>
                <Badge variant="outline" className={hit.status === "unverified" ? "kg-status-unverified" : ""}>
                  {hit.category}
                </Badge>
              </CommandItem>
            ))}
          </CommandGroup>
          {drafts.length > 0 && (
            <CommandGroup heading="Resumes">
              {drafts.map((d) => (
                <CommandItem
                  key={d.id}
                  value={`resume ${d.name}`}
                  onSelect={() => {
                    setCmdOpen(false);
                    setSelected({ kind: "resume", id: d.id });
                  }}
                >
                  <span>{d.name}</span>
                  <Badge variant="secondary">Rev {d.revision}</Badge>
                </CommandItem>
              ))}
            </CommandGroup>
          )}
        </CommandList>
      </CommandDialog>

      {/* New / Edit Fact Dialog */}
      <ResponsiveActionDialog
        open={factDialogOpen}
        onOpenChange={setFactDialogOpen}
        title={editingFact ? "Edit fact" : "New fact"}
        description="Atomic career facts stay private and power every derived resume."
        footer={
          <div className="kg-action-row" style={{ justifyContent: "flex-end" }}>
            <Button variant="outline" size="sm" onClick={() => setFactDialogOpen(false)}>
              Cancel
            </Button>
            <Button variant="default" size="sm" className="primary" disabled={isDisabled} onClick={submitFact}>
              {editingFact ? "Save changes" : "Add fact"}
            </Button>
          </div>
        }
      >
        <div className="kg-dialog-form">
          {factError && (
            <Alert variant="destructive">
              <AlertDescription>{factError}</AlertDescription>
            </Alert>
          )}
          <div className="kg-form-row">
            <Field>
              <FieldLabel htmlFor="kg-fact-category">Category</FieldLabel>
              <NativeSelect
                id="kg-fact-category"
                value={factCategory}
                onChange={(e) => setFactCategory(e.target.value)}
              >
                {DEFAULT_CATEGORIES.map((c) => (
                  <NativeSelectOption key={c} value={c}>
                    {c}
                  </NativeSelectOption>
                ))}
                <NativeSelectOption value="__custom__">Custom…</NativeSelectOption>
              </NativeSelect>
            </Field>
            <Field>
              <FieldLabel htmlFor="kg-fact-status">Verification status</FieldLabel>
              <NativeSelect
                id="kg-fact-status"
                value={factStatus}
                onChange={(e) => setFactStatus(e.target.value as "verified" | "unverified")}
              >
                <NativeSelectOption value="unverified">Needs review</NativeSelectOption>
                <NativeSelectOption value="verified">Verified</NativeSelectOption>
              </NativeSelect>
            </Field>
          </div>
          {factCategory === "__custom__" && (
            <Field>
              <FieldLabel htmlFor="kg-fact-custom-cat">Custom category</FieldLabel>
              <Input
                id="kg-fact-custom-cat"
                value={factCustomCategory}
                maxLength={60}
                placeholder="e.g. Publications"
                onChange={(e) => setFactCustomCategory(e.target.value)}
              />
            </Field>
          )}
          <Field>
            <FieldLabel htmlFor="kg-fact-text">Fact statement</FieldLabel>
            <Textarea
              id="kg-fact-text"
              rows={4}
              value={factText}
              placeholder="e.g. Reduced onboarding intake drop-off by 28% after redesigning the 4-step workflow."
              onChange={(e) => setFactText(e.target.value)}
            />
          </Field>
          <div className="kg-form-row">
            <Field>
              <FieldLabel htmlFor="kg-fact-tags">Tags</FieldLabel>
              <Input
                id="kg-fact-tags"
                value={factTags}
                placeholder="design-systems, onboarding"
                onChange={(e) => setFactTags(e.target.value)}
              />
              <FieldDescription>Comma-separated</FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor="kg-fact-entities">Entities</FieldLabel>
              <Input
                id="kg-fact-entities"
                value={factEntities}
                placeholder="Figma, React, Alder"
                onChange={(e) => setFactEntities(e.target.value)}
              />
              <FieldDescription>Companies, tools, products</FieldDescription>
            </Field>
          </div>
        </div>
      </ResponsiveActionDialog>

      {/* Extract Resume Dialog */}
      <ResponsiveActionDialog
        open={extractOpen}
        onOpenChange={setExtractOpen}
        title="Extract facts from resume"
        description="Run the deterministic Tier 1 decomposer to turn visible claims into linked knowledge nodes and heuristic edges."
        footer={
          <div className="kg-action-row" style={{ justifyContent: "flex-end" }}>
            <Button variant="outline" size="sm" onClick={() => setExtractOpen(false)}>
              Cancel
            </Button>
            <Button variant="default" size="sm" className="primary" disabled={isDisabled || !extractDraftId} onClick={submitExtract}>
              <FileUp size={14} aria-hidden="true" /> Extract facts
            </Button>
          </div>
        }
      >
        <div className="kg-dialog-form">
          {extractError && (
            <Alert variant="destructive">
              <AlertDescription>{extractError}</AlertDescription>
            </Alert>
          )}
          <Field>
            <FieldLabel htmlFor="kg-extract-draft">Resume draft</FieldLabel>
            <NativeSelect
              id="kg-extract-draft"
              value={extractDraftId}
              onChange={(e) => setExtractDraftId(e.target.value)}
            >
              {drafts.map((d) => (
                <NativeSelectOption key={d.id} value={d.id}>
                  {d.name} (Rev {d.revision})
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
          <div className="kg-link-item-row">
            <span style={{ fontSize: 13 }}>Mark newly extracted facts as Needs review</span>
            <Switch
              checked={extractMarkUnverified}
              aria-label="Mark newly extracted facts as Needs review"
              onCheckedChange={setExtractMarkUnverified}
            />
          </div>
          <Alert>
            <AlertDescription style={{ fontSize: 12 }}>
              Free, local, and idempotent: hidden blocks are skipped and re-running updates links without duplicating facts.
            </AlertDescription>
          </Alert>
        </div>
      </ResponsiveActionDialog>

      {/* Merge Fact Dialog */}
      <ResponsiveActionDialog
        open={mergeOpen}
        onOpenChange={setMergeOpen}
        title="Merge fact into another"
        description="Combines tags, entities, and edges into the target fact and remaps all resume links."
        footer={
          <div className="kg-action-row" style={{ justifyContent: "flex-end" }}>
            <Button variant="outline" size="sm" onClick={() => setMergeOpen(false)}>
              Cancel
            </Button>
            <Button variant="default" size="sm" className="primary" disabled={isDisabled || !mergeTargetId} onClick={submitMerge}>
              <GitMerge size={14} aria-hidden="true" /> Merge facts
            </Button>
          </div>
        }
      >
        <div className="kg-dialog-form">
          {mergeError && (
            <Alert variant="destructive">
              <AlertDescription>{mergeError}</AlertDescription>
            </Alert>
          )}
          {selectedFact && (
            <p className="kg-fact-text-box" style={{ fontSize: 12 }}>
              <strong>Source:</strong> {selectedFact.text}
            </p>
          )}
          <Field>
            <FieldLabel htmlFor="kg-merge-target">Keep target fact</FieldLabel>
            <NativeSelect
              id="kg-merge-target"
              value={mergeTargetId}
              onChange={(e) => setMergeTargetId(e.target.value)}
            >
              {mergeTargets.map((t) => (
                <NativeSelectOption key={t.id} value={t.id}>
                  [{t.category}] {snippet(t.text, 56)}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
        </div>
      </ResponsiveActionDialog>

      {folderId && (
        <DeriveFromGraphDialog
          open={deriveOpen}
          onOpenChange={setDeriveOpen}
          facts={facts}
          folderId={folderId}
          busy={isDisabled}
          onDerive={async (input) => {
            const res = await call("resume_derive", input);
            const created = res.drafts.find((d) => d.name === input.name) ?? res.drafts.at(-1);
            onToast("Derived grounded resume draft.");
            if (created) onOpenDraft(created);
          }}
        />
      )}
    </div>
  );
}
