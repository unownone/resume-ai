import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Button,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@unownone/destiny";
import { FileUp, Layers, Maximize2, Minus, Network, Plus } from "lucide-react";
import type { FactBacklink, KnowledgeEdge, KnowledgeFact, ResumeDraft } from "../packages/knowledge/index.ts";

export interface ClusterMeta {
  key: string;
  label: string;
  fill: string;
  stroke: string;
  ink: string;
  order: number;
}

const CLUSTER_PALETTE: Record<string, Omit<ClusterMeta, "key" | "label">> = {
  roles: { fill: "var(--kg-roles-fill)", stroke: "var(--kg-roles-stroke)", ink: "var(--kg-roles-ink)", order: 0 },
  experience: { fill: "var(--kg-roles-fill)", stroke: "var(--kg-roles-stroke)", ink: "var(--kg-roles-ink)", order: 0 },
  projects: { fill: "var(--kg-projects-fill)", stroke: "var(--kg-projects-stroke)", ink: "var(--kg-projects-ink)", order: 1 },
  metrics: { fill: "var(--kg-metrics-fill)", stroke: "var(--kg-metrics-stroke)", ink: "var(--kg-metrics-ink)", order: 2 },
  skills: { fill: "var(--kg-skills-fill)", stroke: "var(--kg-skills-stroke)", ink: "var(--kg-skills-ink)", order: 3 },
  education: { fill: "var(--kg-education-fill)", stroke: "var(--kg-education-stroke)", ink: "var(--kg-education-ink)", order: 4 },
  stories: { fill: "var(--kg-stories-fill)", stroke: "var(--kg-stories-stroke)", ink: "var(--kg-stories-ink)", order: 5 },
  identity: { fill: "var(--kg-identity-fill)", stroke: "var(--kg-identity-stroke)", ink: "var(--kg-identity-ink)", order: 6 },
  summary: { fill: "var(--kg-identity-fill)", stroke: "var(--kg-identity-stroke)", ink: "var(--kg-identity-ink)", order: 6 },
  unsorted: { fill: "var(--kg-unsorted-fill)", stroke: "var(--kg-unsorted-stroke)", ink: "var(--kg-unsorted-ink)", order: 7 },
};

export function clusterMeta(category: string): ClusterMeta {
  const clean = (category || "Unsorted").trim() || "Unsorted";
  const key = clean.toLowerCase();
  const hit =
    CLUSTER_PALETTE[key] ??
    (key.includes("role") || key.includes("job") || key.includes("career")
      ? CLUSTER_PALETTE.roles
      : key.includes("project")
        ? CLUSTER_PALETTE.projects
        : key.includes("metric") || key.includes("impact") || key.includes("achievement")
          ? CLUSTER_PALETTE.metrics
          : key.includes("skill") || key.includes("tech") || key.includes("tool")
            ? CLUSTER_PALETTE.skills
            : key.includes("edu") || key.includes("cert")
              ? CLUSTER_PALETTE.education
              : key.includes("stor") || key.includes("note") || key.includes("star")
                ? CLUSTER_PALETTE.stories
                : key.includes("ident") || key.includes("bio") || key.includes("profile")
                  ? CLUSTER_PALETTE.identity
                  : CLUSTER_PALETTE.unsorted);
  return {
    key,
    label: clean,
    ...hit,
  };
}

export interface GraphLayers {
  clusters: boolean;
  links: boolean;
  similarity: boolean;
  tags: boolean;
  resumes: boolean;
}

export type SelectedGraphItem =
  | { kind: "fact"; id: string }
  | { kind: "resume"; id: string }
  | null;

type Point = { x: number; y: number };

const SIMILARITY_TYPES = new Set(["similarity"]);
const TAG_TYPES = new Set(["tag_or_entity", "shared_tag", "same_employer", "shared_entity"]);

export function edgeVisualKind(type: string): "similarity" | "tag" | "link" {
  const t = type.toLowerCase();
  if (SIMILARITY_TYPES.has(t)) return "similarity";
  if (TAG_TYPES.has(t)) return "tag";
  return "link";
}

function shortLabel(text: string, max = 22): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  return clean.slice(0, max - 1).trimEnd() + "…";
}

function cross(o: Point, a: Point, b: Point): number {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

function convexHull(points: Point[]): Point[] {
  if (points.length <= 2) return points;
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const lower: Point[] = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: Point[] = [];
  for (let i = sorted.length - 1; i >= 0; i--) {
    const p = sorted[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  return lower.concat(upper);
}

function expandHull(points: Point[], pad: number): Point[] {
  if (points.length === 0) return [];
  const cx = points.reduce((s, p) => s + p.x, 0) / points.length;
  const cy = points.reduce((s, p) => s + p.y, 0) / points.length;
  if (points.length === 1) {
    const samples: Point[] = [];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      samples.push({ x: points[0].x + Math.cos(a) * (pad + 18), y: points[0].y + Math.sin(a) * (pad + 12) });
    }
    return samples;
  }
  const ring: Point[] = [];
  for (const p of points) {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      ring.push({ x: p.x + Math.cos(a) * pad, y: p.y + Math.sin(a) * pad });
    }
  }
  const hull = convexHull(ring);
  if (hull.length < 3) {
    return [{ x: cx - pad, y: cy - pad }, { x: cx + pad, y: cy - pad }, { x: cx + pad, y: cy + pad }, { x: cx - pad, y: cy + pad }];
  }
  return hull;
}

function smoothClosedPath(pts: Point[]): string {
  if (pts.length < 3) return "";
  const mids = pts.map((p, i) => {
    const next = pts[(i + 1) % pts.length];
    return { x: (p.x + next.x) / 2, y: (p.y + next.y) / 2 };
  });
  let d = `M ${mids[0].x.toFixed(1)} ${mids[0].y.toFixed(1)}`;
  for (let i = 0; i < pts.length; i++) {
    const ctrl = pts[(i + 1) % pts.length];
    const end = mids[(i + 1) % pts.length];
    d += ` Q ${ctrl.x.toFixed(1)} ${ctrl.y.toFixed(1)} ${end.x.toFixed(1)} ${end.y.toFixed(1)}`;
  }
  return d + " Z";
}

function curvedEdgePath(a: Point, b: Point, bend = 0.14): string {
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const offset = Math.min(48, len * bend);
  return `M ${a.x.toFixed(1)} ${a.y.toFixed(1)} Q ${(mx + nx * offset).toFixed(1)} ${(my + ny * offset).toFixed(1)} ${b.x.toFixed(1)} ${b.y.toFixed(1)}`;
}

const WORLD_W = 1280;
const WORLD_H = 820;
const RESUME_W = 224;
const RESUME_H = 44;

interface ViewState {
  x: number;
  y: number;
  k: number;
}

export interface KnowledgeGraphCanvasProps {
  facts: KnowledgeFact[];
  allFactCount: number;
  edges: KnowledgeEdge[];
  drafts: ResumeDraft[];
  backlinksByFact: Record<string, FactBacklink[]>;
  layers: GraphLayers;
  selected: SelectedGraphItem;
  onSelect: (item: SelectedGraphItem) => void;
  focusCategory: string | null;
  fitSignal: number;
  onNewFact: () => void;
  onExtractResume: () => void;
}

export function KnowledgeGraphCanvas({
  facts,
  allFactCount,
  edges,
  drafts,
  backlinksByFact,
  layers,
  selected,
  onSelect,
  focusCategory,
  fitSignal,
  onNewFact,
  onExtractResume,
}: KnowledgeGraphCanvasProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const [view, setView] = useState<ViewState>({ x: 0, y: 0, k: 1 });
  const [overrides, setOverrides] = useState<Record<string, Point>>({});
  const [hovered, setHovered] = useState<SelectedGraphItem>(null);
  const [legendOpen, setLegendOpen] = useState(false);
  const [isPanning, setIsPanning] = useState(false);
  const dragRef = useRef<{
    kind: "pan" | "node";
    id?: string;
    pointerId: number;
    startClient: Point;
    startWorld: Point;
    startOrigin: Point;
    moved: boolean;
  } | null>(null);
  const lastFocusedNodeRef = useRef<string | null>(null);

  const visibleFactIds = useMemo(() => new Set(facts.map((f) => f.id)), [facts]);

  const degreeByFact = useMemo(() => {
    const deg = new Map<string, number>();
    for (const f of facts) deg.set(f.id, 0);
    for (const e of edges) {
      if (visibleFactIds.has(e.from) && visibleFactIds.has(e.to)) {
        deg.set(e.from, (deg.get(e.from) ?? 0) + 1);
        deg.set(e.to, (deg.get(e.to) ?? 0) + 1);
      }
    }
    for (const f of facts) {
      const bl = backlinksByFact[f.id] ?? [];
      if (bl.length) deg.set(f.id, (deg.get(f.id) ?? 0) + bl.length);
    }
    return deg;
  }, [facts, edges, visibleFactIds, backlinksByFact]);

  const clusterGroups = useMemo(() => {
    const map = new Map<string, { meta: ClusterMeta; facts: KnowledgeFact[] }>();
    for (const fact of facts) {
      const meta = clusterMeta(fact.category);
      const entry = map.get(meta.key);
      if (entry) entry.facts.push(fact);
      else map.set(meta.key, { meta, facts: [fact] });
    }
    return Array.from(map.values()).sort((a, b) => a.meta.order - b.meta.order || a.meta.label.localeCompare(b.meta.label));
  }, [facts]);

  const basePositions = useMemo(() => {
    const pos: Record<string, Point> = {};
    const count = clusterGroups.length;
    if (!count) return pos;
    const cols = count === 1 ? 1 : count <= 4 ? 2 : 3;
    const rows = Math.ceil(count / cols);
    const cellW = (WORLD_W - 120) / cols;
    const cellH = (WORLD_H - 220) / rows;
    const startX = 60 + cellW / 2;
    const startY = 78 + cellH / 2;

    clusterGroups.forEach((group, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const cx = startX + col * cellW;
      const cy = startY + row * cellH;
      const n = group.facts.length;
      if (n === 1) {
        pos[group.facts[0].id] = { x: cx, y: cy };
        return;
      }
      const rx = Math.min(cellW * 0.36, Math.max(88, 56 + n * 14));
      const ry = Math.min(cellH * 0.32, Math.max(58, 36 + n * 9));
      group.facts.forEach((fact, fi) => {
        const ring = fi === 0 && n >= 5 ? 0 : 1;
        if (ring === 0) {
          pos[fact.id] = { x: cx, y: cy };
          return;
        }
        const totalOnRing = n >= 5 ? n - 1 : n;
        const ringIndex = n >= 5 ? fi - 1 : fi;
        const angle = (ringIndex / totalOnRing) * Math.PI * 2 - Math.PI / 2;
        pos[fact.id] = {
          x: cx + Math.cos(angle) * rx,
          y: cy + Math.sin(angle) * ry,
        };
      });
    });
    return pos;
  }, [clusterGroups]);

  const positions = useMemo(() => {
    const merged: Record<string, Point> = {};
    for (const f of facts) {
      merged[f.id] = overrides[f.id] ?? basePositions[f.id] ?? { x: WORLD_W / 2, y: WORLD_H / 2 };
    }
    return merged;
  }, [facts, overrides, basePositions]);

  const resumeCards = useMemo(() => {
    if (!layers.resumes) return [];
    const cards = drafts.map((draft, idx) => {
      const grounded = new Map<string, { strength: "strong" | "loose"; stale: boolean }>();
      for (const f of facts) {
        const hits = (backlinksByFact[f.id] ?? []).filter((b) => b.draftId === draft.id);
        if (!hits.length) continue;
        grounded.set(f.id, {
          strength: hits.some((h) => h.strength === "strong") ? "strong" : "loose",
          stale: hits.some((h) => h.stale),
        });
      }
      const x = Math.max(24, Math.min(WORLD_W - RESUME_W - 24, WORLD_W / 2 - ((drafts.length - 1) * (RESUME_W + 24)) / 2 - RESUME_W / 2 + idx * (RESUME_W + 24)));
      const y = WORLD_H - 64;
      return {
        draft,
        x,
        y,
        anchor: { x: x + RESUME_W / 2, y },
        grounded,
      };
    });
    return cards;
  }, [drafts, facts, backlinksByFact, layers.resumes]);

  const visibleEdges = useMemo(() => {
    return edges.filter((e) => {
      if (!visibleFactIds.has(e.from) || !visibleFactIds.has(e.to)) return false;
      const kind = edgeVisualKind(e.type);
      if (kind === "link" && !layers.links) return false;
      if (kind === "similarity" && !layers.similarity) return false;
      if (kind === "tag" && !layers.tags) return false;
      return true;
    });
  }, [edges, visibleFactIds, layers]);

  const activeItem = hovered ?? selected;

  const neighborSets = useMemo(() => {
    if (!activeItem) return null;
    const factIds = new Set<string>();
    const resumeIds = new Set<string>();
    const edgeIds = new Set<string>();
    if (activeItem.kind === "fact") {
      factIds.add(activeItem.id);
      for (const e of visibleEdges) {
        if (e.from === activeItem.id || e.to === activeItem.id) {
          factIds.add(e.from);
          factIds.add(e.to);
          edgeIds.add(e.id ?? `${e.from}:${e.type}:${e.to}`);
        }
      }
      for (const card of resumeCards) {
        if (card.grounded.has(activeItem.id)) resumeIds.add(card.draft.id);
      }
    } else {
      resumeIds.add(activeItem.id);
      const card = resumeCards.find((c) => c.draft.id === activeItem.id);
      if (card) {
        for (const fid of card.grounded.keys()) factIds.add(fid);
      }
    }
    return { factIds, resumeIds, edgeIds };
  }, [activeItem, visibleEdges, resumeCards]);

  const toWorldPoint = useCallback((clientX: number, clientY: number): Point => {
    const svg = svgRef.current;
    if (!svg || !svg.getScreenCTM) return { x: clientX, y: clientY };
    const ctm = svg.getScreenCTM();
    if (!ctm) return { x: clientX, y: clientY };
    const pt = new DOMPoint(clientX, clientY).matrixTransform(ctm.inverse());
    return { x: pt.x, y: pt.y };
  }, []);

  const fitView = useCallback(() => {
    if (!facts.length) {
      setView({ x: 0, y: 0, k: 1 });
      return;
    }
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const f of facts) {
      const p = positions[f.id];
      if (!p) continue;
      minX = Math.min(minX, p.x - 84);
      minY = Math.min(minY, p.y - 64);
      maxX = Math.max(maxX, p.x + 84);
      maxY = Math.max(maxY, p.y + 68);
    }
    for (const c of resumeCards) {
      minX = Math.min(minX, c.x - 16);
      minY = Math.min(minY, c.y - 16);
      maxX = Math.max(maxX, c.x + RESUME_W + 16);
      maxY = Math.max(maxY, c.y + RESUME_H + 16);
    }
    if (!Number.isFinite(minX)) {
      setView({ x: 0, y: 0, k: 1 });
      return;
    }
    const bw = Math.max(240, maxX - minX);
    const bh = Math.max(200, maxY - minY);
    const k = Math.max(0.45, Math.min(1.6, Math.min((WORLD_W - 60) / bw, (WORLD_H - 60) / bh)));
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    setView({
      k,
      x: WORLD_W / 2 - cx * k,
      y: WORLD_H / 2 - cy * k,
    });
  }, [facts, positions, resumeCards]);

  useEffect(() => {
    fitView();
    // Only re-fit when explicitly signalled or when category filter changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitSignal, focusCategory]);

  useEffect(() => {
    if (selected && selected.kind === "fact" && lastFocusedNodeRef.current === selected.id) {
      const target = svgRef.current?.querySelector<SVGGElement>(`[data-node-id="${CSS.escape(selected.id)}"]`);
      if (target && document.activeElement !== target) {
        target.focus({ preventScroll: true });
      }
    }
  }, [facts, selected]);

  const zoomBy = useCallback((factor: number, center?: Point) => {
    setView((prev) => {
      const nextK = Math.max(0.35, Math.min(2.6, prev.k * factor));
      const pivot = center ?? { x: WORLD_W / 2, y: WORLD_H / 2 };
      const worldX = (pivot.x - prev.x) / prev.k;
      const worldY = (pivot.y - prev.y) / prev.k;
      return {
        k: nextK,
        x: pivot.x - worldX * nextK,
        y: pivot.y - worldY * nextK,
      };
    });
  }, []);

  const handleWheel = useCallback(
    (e: React.WheelEvent<SVGSVGElement>) => {
      e.preventDefault();
      const pivot = toWorldPoint(e.clientX, e.clientY);
      const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
      zoomBy(factor, pivot);
    },
    [toWorldPoint, zoomBy],
  );

  const startPan = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    if ((e.target as Element)?.closest("[data-node-id], [data-resume-id]")) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const world = toWorldPoint(e.clientX, e.clientY);
    dragRef.current = {
      kind: "pan",
      pointerId: e.pointerId,
      startClient: { x: e.clientX, y: e.clientY },
      startWorld: world,
      startOrigin: { x: view.x, y: view.y },
      moved: false,
    };
    setIsPanning(true);
  };

  const startNodeDrag = (factId: string, e: React.PointerEvent<SVGGElement>) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    svgRef.current?.setPointerCapture(e.pointerId);
    const world = toWorldPoint(e.clientX, e.clientY);
    const origin = positions[factId] ?? { x: WORLD_W / 2, y: WORLD_H / 2 };
    dragRef.current = {
      kind: "node",
      id: factId,
      pointerId: e.pointerId,
      startClient: { x: e.clientX, y: e.clientY },
      startWorld: world,
      startOrigin: origin,
      moved: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const world = toWorldPoint(e.clientX, e.clientY);
    const dx = world.x - drag.startWorld.x;
    const dy = world.y - drag.startWorld.y;
    if (Math.hypot(e.clientX - drag.startClient.x, e.clientY - drag.startClient.y) > 4) {
      drag.moved = true;
    }
    if (drag.kind === "pan") {
      setView((prev) => ({
        ...prev,
        x: drag.startOrigin.x + dx,
        y: drag.startOrigin.y + dy,
      }));
    } else if (drag.kind === "node" && drag.id && drag.moved) {
      const nodeId = drag.id;
      setOverrides((prev) => ({
        ...prev,
        [nodeId]: {
          x: drag.startOrigin.x + dx / view.k,
          y: drag.startOrigin.y + dy / view.k,
        },
      }));
    }
  };

  const finishDrag = (e: React.PointerEvent<SVGSVGElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    dragRef.current = null;
    setIsPanning(false);
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore lost capture
    }
    if (drag.kind === "pan" && !drag.moved && e.type === "pointerup") {
      onSelect(null);
    } else if (drag.kind === "node" && drag.id && !drag.moved && e.type === "pointerup") {
      lastFocusedNodeRef.current = drag.id;
      onSelect({ kind: "fact", id: drag.id });
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const target = e.target as HTMLElement;
    if (target.closest("input, textarea, select, [role='dialog']")) return;
    if (e.key === "+" || e.key === "=") {
      e.preventDefault();
      zoomBy(1.18);
    } else if (e.key === "-" || e.key === "_") {
      e.preventDefault();
      zoomBy(1 / 1.18);
    } else if (e.key.toLowerCase() === "f") {
      e.preventDefault();
      fitView();
    } else if (target === wrapperRef.current) {
      const step = 40;
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        setView((v) => ({ ...v, x: v.x + step }));
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        setView((v) => ({ ...v, x: v.x - step }));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setView((v) => ({ ...v, y: v.y + step }));
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setView((v) => ({ ...v, y: v.y - step }));
      }
    }
  };

  if (facts.length === 0) {
    return (
      <div className="kg-canvas-shell" ref={wrapperRef}>
        <div className="kg-canvas-empty">
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Network size={20} aria-hidden="true" />
              </EmptyMedia>
              <EmptyTitle>
                {allFactCount === 0 ? "Build your personal knowledge graph" : "No facts match this filter"}
              </EmptyTitle>
              <EmptyDescription>
                {allFactCount === 0
                  ? "Extract atomic facts from an existing resume or add your first verified fact. Every resume stays linked back to its source primitives."
                  : "Clear the active search or review filter to see the rest of your graph."}
              </EmptyDescription>
            </EmptyHeader>
            {allFactCount === 0 && (
              <EmptyContent>
                <div className="kg-action-row">
                  <Button variant="outline" size="sm" onClick={onExtractResume} disabled={!drafts.length}>
                    <FileUp size={14} aria-hidden="true" /> Extract resume
                  </Button>
                  <Button variant="default" size="sm" onClick={onNewFact}>
                    <Plus size={14} aria-hidden="true" /> New fact
                  </Button>
                </div>
              </EmptyContent>
            )}
          </Empty>
        </div>
      </div>
    );
  }

  return (
    <div
      className="kg-canvas-shell"
      ref={wrapperRef}
      tabIndex={0}
      aria-label="Interactive knowledge graph canvas. Use arrow keys to pan, plus or minus to zoom, and F to fit."
      onKeyDown={handleKeyDown}
    >
      <svg
        ref={svgRef}
        className={`kg-canvas-svg${isPanning ? " is-panning" : ""}`}
        viewBox={`0 0 ${WORLD_W} ${WORLD_H}`}
        preserveAspectRatio="xMidYMid meet"
        role="group"
        aria-label={`Knowledge graph with ${facts.length} facts and ${visibleEdges.length} visible links`}
        onWheel={handleWheel}
        onPointerDown={startPan}
        onPointerMove={handlePointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
      >
        <g transform={`translate(${view.x.toFixed(1)} ${view.y.toFixed(1)}) scale(${view.k.toFixed(3)})`}>
          {/* Cluster Hulls */}
          {layers.clusters &&
            clusterGroups.map((group) => {
              const pts = group.facts.map((f) => positions[f.id]).filter(Boolean);
              const hull = expandHull(pts, 44);
              const path = smoothClosedPath(hull);
              const minY = Math.min(...hull.map((p) => p.y));
              const cx = hull.reduce((s, p) => s + p.x, 0) / hull.length;
              const labelY = Math.max(18, minY - 6);
              const unverifiedInGroup = group.facts.filter((f) => f.status === "unverified").length;
              const dimHull = focusCategory !== null && focusCategory !== group.meta.key;
              return (
                <g key={group.meta.key} opacity={dimHull ? 0.25 : 1}>
                  <path
                    d={path}
                    fill={group.meta.fill}
                    stroke={group.meta.stroke}
                    strokeWidth={1.1}
                    strokeOpacity={0.34}
                  />
                  <text
                    className="kg-hull-label"
                    x={cx}
                    y={labelY}
                    textAnchor="middle"
                    fill={group.meta.ink}
                  >
                    {group.meta.label} · {group.facts.length}
                    {unverifiedInGroup > 0 ? ` (${unverifiedInGroup} review)` : ""}
                  </text>
                </g>
              );
            })}

          {/* Fact-to-Fact Edges */}
          {visibleEdges.map((edge) => {
            const a = positions[edge.from];
            const b = positions[edge.to];
            if (!a || !b) return null;
            const kind = edgeVisualKind(edge.type);
            const key = edge.id ?? `${edge.from}:${edge.type}:${edge.to}`;
            const isHighlighted = Boolean(neighborSets && neighborSets.edgeIds.has(key));
            const isDimmed = Boolean(neighborSets && !isHighlighted);
            const stroke =
              kind === "similarity"
                ? "var(--muted-foreground)"
                : kind === "tag"
                  ? "var(--primary)"
                  : "var(--foreground)";
            const dash = kind === "similarity" ? "5 4" : kind === "tag" ? "2 4" : undefined;
            const width = isHighlighted ? 2.2 : kind === "link" ? 1.55 : kind === "tag" ? 1.5 : 1.35;
            return (
              <path
                key={key}
                className={`kg-edge-path${isDimmed ? " is-dimmed" : ""}${isHighlighted ? " is-highlighted" : ""}`}
                d={curvedEdgePath(a, b, kind === "similarity" ? 0.2 : 0.12)}
                fill="none"
                stroke={stroke}
                strokeWidth={width}
                strokeDasharray={dash}
                strokeOpacity={kind === "link" ? 0.52 : 0.48}
                strokeLinecap="round"
              />
            );
          })}

          {/* Resume Derivation Edges */}
          {layers.resumes &&
            resumeCards.map((card) =>
              Array.from(card.grounded.entries()).map(([factId, link]) => {
                const target = positions[factId];
                if (!target) return null;
                const isHighlighted = Boolean(
                  (activeItem?.kind === "resume" && activeItem.id === card.draft.id) ||
                    (activeItem?.kind === "fact" && activeItem.id === factId),
                );
                const isDimmed = Boolean(activeItem && !isHighlighted);
                return (
                  <path
                    key={`${card.draft.id}->${factId}`}
                    className={`kg-edge-path${isDimmed ? " is-dimmed" : ""}${isHighlighted ? " is-highlighted" : ""}`}
                    d={curvedEdgePath(card.anchor, target, -0.09)}
                    fill="none"
                    stroke="var(--primary)"
                    strokeWidth={isHighlighted ? 2.3 : 1.4}
                    strokeDasharray={link.strength === "loose" ? "5 4" : undefined}
                    strokeOpacity={isHighlighted ? 0.94 : 0.34}
                  />
                );
              }),
            )}

          {/* Fact Nodes */}
          {facts.map((fact) => {
            const p = positions[fact.id];
            if (!p) return null;
            const meta = clusterMeta(fact.category);
            const deg = degreeByFact.get(fact.id) ?? 0;
            const isHub = deg >= 4;
            const r = isHub ? 22 : Math.min(20, 14 + deg * 1.5);
            const unverified = fact.status === "unverified";
            const locked = Boolean(fact.locked);
            const isSelected = selected?.kind === "fact" && selected.id === fact.id;
            const isDimmed = Boolean(neighborSets && !neighborSets.factIds.has(fact.id));
            const label = shortLabel(fact.text, 18);
            const pillW = Math.min(144, Math.max(66, label.length * 6.7 + 14));
            const ringColor = unverified ? "var(--signal)" : meta.stroke;

            return (
              <g
                key={fact.id}
                data-node-id={fact.id}
                role="button"
                tabIndex={0}
                aria-label={`${fact.category} fact: ${shortLabel(fact.text, 64)}${unverified ? ", needs review" : ", verified"}${locked ? ", locked" : ""}`}
                aria-pressed={isSelected}
                transform={`translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})`}
                className={`kg-node-group${isDimmed ? " is-dimmed" : ""}`}
                onPointerDown={(e) => startNodeDrag(fact.id, e)}
                onPointerEnter={(e) => {
                  if (e.pointerType === "mouse") setHovered({ kind: "fact", id: fact.id });
                }}
                onPointerLeave={(e) => {
                  if (e.pointerType === "mouse") setHovered((h) => (h?.kind === "fact" && h.id === fact.id ? null : h));
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    lastFocusedNodeRef.current = fact.id;
                    onSelect({ kind: "fact", id: fact.id });
                  }
                }}
              >
                {/* Focus / Selection Ring */}
                <circle
                  className="kg-node-ring-focus"
                  r={r + 7}
                  fill="none"
                  stroke="var(--primary)"
                  strokeWidth={2.6}
                  opacity={isSelected ? 1 : 0}
                />
                {/* Unverified Dashed Ring */}
                {unverified && (
                  <circle
                    r={r + 4}
                    fill="none"
                    stroke="var(--signal)"
                    strokeWidth={1.6}
                    strokeDasharray="4 3"
                  />
                )}
                {/* Main Node Circle */}
                <circle
                  r={r}
                  fill="var(--background)"
                  stroke={ringColor}
                  strokeWidth={isHub ? 2.8 : 2}
                />
                <circle r={isHub ? 6.5 : 5} fill={ringColor} />
                {/* Padlock Badge */}
                {locked && (
                  <g transform={`translate(${(r * 0.68).toFixed(1)} ${(-r * 0.72).toFixed(1)})`} aria-hidden="true">
                    <circle r={7} fill="var(--background)" stroke="var(--foreground)" strokeWidth={1.2} />
                    <rect x={-3} y={-0.5} width={6} height={4.5} rx={1} fill="var(--foreground)" />
                    <path d="M -2 -0.5 V -2.2 A 2 2 0 0 1 2 -2.2 V -0.5" fill="none" stroke="var(--foreground)" strokeWidth={1.2} />
                  </g>
                )}
                {/* Label Pill */}
                <rect
                  x={-pillW / 2}
                  y={r + 6}
                  width={pillW}
                  height={19}
                  rx={2}
                  fill="var(--background)"
                  fillOpacity={0.94}
                  stroke={isSelected ? "var(--primary)" : "var(--border)"}
                  strokeWidth={1}
                />
                <text
                  className="kg-node-label"
                  y={r + 19}
                  textAnchor="middle"
                  fill={unverified ? "var(--signal)" : "var(--foreground)"}
                >
                  {label}
                </text>
              </g>
            );
          })}

          {/* Resume Derivation Cards */}
          {resumeCards.map((card) => {
            const isSelected = selected?.kind === "resume" && selected.id === card.draft.id;
            const isDimmed = Boolean(neighborSets && !neighborSets.resumeIds.has(card.draft.id));
            const title = shortLabel(card.draft.name, 22);
            const count = card.grounded.size;
            return (
              <g
                key={card.draft.id}
                data-resume-id={card.draft.id}
                role="button"
                tabIndex={0}
                aria-label={`Resume ${card.draft.name}, ${count} grounded facts`}
                aria-pressed={isSelected}
                transform={`translate(${card.x.toFixed(1)} ${card.y.toFixed(1)})`}
                className={`kg-resume-card${isDimmed ? " is-dimmed" : ""}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelect({ kind: "resume", id: card.draft.id });
                }}
                onPointerEnter={(e) => {
                  if (e.pointerType === "mouse") setHovered({ kind: "resume", id: card.draft.id });
                }}
                onPointerLeave={(e) => {
                  if (e.pointerType === "mouse") setHovered((h) => (h?.kind === "resume" && h.id === card.draft.id ? null : h));
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onSelect({ kind: "resume", id: card.draft.id });
                  }
                }}
              >
                <rect x={3} y={3} width={RESUME_W} height={RESUME_H} rx={2} fill="var(--foreground)" opacity={0.9} />
                <rect
                  width={RESUME_W}
                  height={RESUME_H}
                  rx={2}
                  fill="var(--background)"
                  stroke={isSelected ? "var(--primary)" : "var(--foreground)"}
                  strokeWidth={isSelected ? 2 : 1.4}
                />
                <rect x={10} y={10} width={18} height={24} rx={1.5} fill="#ffffff" stroke="var(--border)" strokeWidth={1} />
                <line x1={13} y1={16} x2={25} y2={16} stroke="var(--primary)" strokeWidth={1.6} />
                <line x1={13} y1={21} x2={23} y2={21} stroke="var(--muted-foreground)" strokeWidth={1.2} />
                <line x1={13} y1={25} x2={21} y2={25} stroke="var(--muted-foreground)" strokeWidth={1.2} />
                <text x={36} y={20} fontSize={12} fontWeight={700} fill="var(--foreground)">
                  {title}
                </text>
                <text x={36} y={34} fontSize={12} fontWeight={500} fill="var(--muted-foreground)">
                  {count} linked {count === 1 ? "fact" : "facts"}
                </text>
              </g>
            );
          })}
        </g>
      </svg>

      {/* Mobile Legend Toggle */}
      <Button
        variant="outline"
        size="sm"
        className="kg-legend-toggle-mobile line"
        aria-expanded={legendOpen}
        onClick={() => setLegendOpen((open) => !open)}
      >
        <Layers size={14} aria-hidden="true" /> Legend
      </Button>

      {/* Floating Edge Legend */}
      <div className={`kg-legend${legendOpen ? " is-open" : ""}`} aria-label="Graph edge legend">
        <div className="kg-legend-row">
          <svg width="26" height="8" aria-hidden="true">
            <line x1="0" y1="4" x2="26" y2="4" stroke="var(--foreground)" strokeWidth="1.7" />
          </svg>
          <span>Link / derivation</span>
        </div>
        <div className="kg-legend-row">
          <svg width="26" height="8" aria-hidden="true">
            <line x1="0" y1="4" x2="26" y2="4" stroke="var(--muted-foreground)" strokeWidth="1.5" strokeDasharray="5 4" />
          </svg>
          <span>Similarity</span>
        </div>
        <div className="kg-legend-row">
          <svg width="26" height="8" aria-hidden="true">
            <line x1="0" y1="4" x2="26" y2="4" stroke="var(--primary)" strokeWidth="1.7" strokeDasharray="2 4" />
          </svg>
          <span>Shared tag / entity</span>
        </div>
        <div className="kg-legend-row">
          <svg width="16" height="16" aria-hidden="true">
            <circle cx="8" cy="8" r="6" fill="var(--background)" stroke="var(--signal)" strokeWidth="1.5" strokeDasharray="3 2" />
            <circle cx="8" cy="8" r="2.2" fill="var(--signal)" />
          </svg>
          <span>Needs review</span>
        </div>
      </div>

      {/* Floating Zoom Controls */}
      <div className="kg-zoom-controls" role="group" aria-label="Canvas zoom controls">
        <Button variant="ghost" size="sm" aria-label="Zoom out" onClick={() => zoomBy(1 / 1.2)}>
          <Minus size={14} aria-hidden="true" />
        </Button>
        <Button variant="ghost" size="sm" aria-label="Fit graph to view" onClick={fitView}>
          <Maximize2 size={13} aria-hidden="true" />
          <span>{Math.round(view.k * 100)}%</span>
        </Button>
        <Button variant="ghost" size="sm" aria-label="Zoom in" onClick={() => zoomBy(1.2)}>
          <Plus size={14} aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}
