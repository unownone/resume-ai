import { useEffect, useMemo, useState } from "react";
import {
  Alert,
  AlertDescription,
  Badge,
  Button,
  Checkbox,
  Field,
  FieldLabel,
  Input,
  Popover,
  PopoverContent,
  PopoverTrigger,
  ResponsiveActionDialog,
  Separator,
} from "@unownone/destiny";
import {
  AlertTriangle,
  CheckCircle2,
  GitBranch,
  Link2,
  Network,
  Plus,
  Search,
  ShieldAlert,
  Sparkles,
  Unlink,
} from "lucide-react";
import {
  matchClaimToFacts,
  normalizeNodeGrounding,
  type FactLink,
  type KnowledgeFact,
  type ResumeNode,
} from "../packages/knowledge/index.ts";
import "./editor-grounding.css";

function shortText(text: string, max = 72): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  return clean.slice(0, max - 1).trimEnd() + "…";
}

export interface EditorNodeGroundingProps {
  node: ResumeNode;
  sectionTitle?: string;
  facts: readonly KnowledgeFact[];
  busy?: boolean;
  onUpdateNode: (mutate: (target: ResumeNode) => void) => void;
  onVerifyFact?: (factId: string) => Promise<void> | void;
  onPromoteFact?: (node: ResumeNode, sectionTitle?: string) => Promise<KnowledgeFact | undefined>;
  onInspectFact?: (factId: string) => void;
}

export function EditorNodeGrounding({
  node,
  sectionTitle,
  facts,
  busy = false,
  onUpdateNode,
  onVerifyFact,
  onPromoteFact,
  onInspectFact,
}: EditorNodeGroundingProps) {
  const [open, setOpen] = useState(false);
  const [linkQuery, setLinkQuery] = useState("");
  const [showPicker, setShowPicker] = useState(false);
  const [dismissedDrift, setDismissedDrift] = useState<ReadonlySet<string>>(() => new Set());
  const [localBusy, setLocalBusy] = useState(false);

  const links = useMemo(() => normalizeNodeGrounding(node), [node]);
  const factById = useMemo(() => new Map(facts.map((f) => [f.id, f])), [facts]);

  const resolvedLinks = useMemo(
    () =>
      links
        .map((link) => ({ link, fact: factById.get(link.factId) }))
        .filter((item): item is { link: FactLink; fact: KnowledgeFact } => Boolean(item.fact)),
    [links, factById],
  );

  const hasUnverified = resolvedLinks.some((item) => item.fact.status === "unverified");
  const staleItems = resolvedLinks.filter(
    (item) =>
      item.link.factRevision !== undefined && item.link.factRevision < item.fact.revision,
  );
  const activeDrift = staleItems.filter(
    (item) => !dismissedDrift.has(`${node.id}:${item.fact.id}:${item.fact.revision}`),
  );
  const hasStale = staleItems.length > 0;
  const hasStrong = resolvedLinks.some((item) => item.link.strength === "strong");

  const pickerCandidates = useMemo(() => {
    if (!showPicker) return [];
    const linkedIds = new Set(links.map((l) => l.factId));
    const q = linkQuery.trim().toLowerCase();
    if (!q && node.text.trim()) {
      return matchClaimToFacts(node.text, facts, {
        sectionTitle,
        nodeType: node.type,
        limit: 8,
      })
        .filter((m) => !linkedIds.has(m.factId))
        .map((m) => ({ fact: factById.get(m.factId), score: m.confidence }))
        .filter((x): x is { fact: KnowledgeFact; score: number } => Boolean(x.fact));
    }
    return facts
      .filter((f) => !linkedIds.has(f.id))
      .filter((f) => {
        if (!q) return true;
        return [f.category, f.text, ...(f.tags ?? []), ...(f.entities ?? [])]
          .join(" ")
          .toLowerCase()
          .includes(q);
      })
      .slice(0, 8)
      .map((fact) => ({ fact, score: undefined }));
  }, [showPicker, linkQuery, node.text, node.type, sectionTitle, facts, factById, links]);

  if (!node.text.trim() && !resolvedLinks.length) return null;

  let chipLabel = "Unlinked · Promote";
  let chipClass = "eg-chip-btn";
  let ChipIcon = Plus;

  if (resolvedLinks.length > 0) {
    if (hasStale && hasUnverified) {
      chipLabel = "Stale rev + Needs review";
      chipClass = "eg-chip-btn eg-chip-btn--combined";
      ChipIcon = AlertTriangle;
    } else if (hasUnverified) {
      chipLabel =
        resolvedLinks.length === 1
          ? "Needs review"
          : `${resolvedLinks.length} facts · Needs review`;
      chipClass = "eg-chip-btn eg-chip-btn--review";
      ChipIcon = ShieldAlert;
    } else if (hasStale) {
      chipLabel = "Stale rev · Update available";
      chipClass = "eg-chip-btn eg-chip-btn--stale";
      ChipIcon = AlertTriangle;
    } else {
      chipLabel = `${resolvedLinks.length} ${resolvedLinks.length === 1 ? "fact" : "facts"} · ${hasStrong ? "Strong" : "Loose"}`;
      chipClass = "eg-chip-btn eg-chip-btn--verified";
      ChipIcon = CheckCircle2;
    }
  }

  const attachFact = (fact: KnowledgeFact, strength: "strong" | "loose" = "strong") => {
    onUpdateNode((target) => {
      const current = normalizeNodeGrounding(target);
      if (current.some((l) => l.factId === fact.id)) return;
      const next: FactLink[] = [
        ...current,
        {
          factId: fact.id,
          factRevision: fact.revision,
          strength,
          confidence: fact.confidence ?? 100,
          origin: "manual",
        },
      ];
      target.grounding = next;
      target.factId = next[0].factId;
    });
  };

  const toggleStrength = (factId: string) => {
    onUpdateNode((target) => {
      const next = normalizeNodeGrounding(target).map((l) =>
        l.factId === factId
          ? { ...l, strength: (l.strength === "strong" ? "loose" : "strong") as "strong" | "loose" }
          : l,
      );
      target.grounding = next;
      target.factId = next[0]?.factId;
    });
  };

  const unlinkFact = (factId: string) => {
    onUpdateNode((target) => {
      const next = normalizeNodeGrounding(target).filter((l) => l.factId !== factId);
      if (next.length) {
        target.grounding = next;
        target.factId = next[0].factId;
      } else {
        delete target.grounding;
        delete target.factId;
      }
    });
  };

  const acceptDrift = (fact: KnowledgeFact) => {
    onUpdateNode((target) => {
      target.text = fact.text;
      delete target.richText;
      const next = normalizeNodeGrounding(target).map((l) =>
        l.factId === fact.id ? { ...l, factRevision: fact.revision } : l,
      );
      target.grounding = next;
      target.factId = next[0]?.factId;
    });
  };

  const keepLocalDrift = (fact: KnowledgeFact) => {
    const key = `${node.id}:${fact.id}:${fact.revision}`;
    setDismissedDrift((prev) => new Set(prev).add(key));
  };

  const handlePromote = async () => {
    if (!onPromoteFact || localBusy || busy) return;
    setLocalBusy(true);
    try {
      const created = await onPromoteFact(node, sectionTitle);
      if (created) attachFact(created, "strong");
    } finally {
      setLocalBusy(false);
    }
  };

  const disabled = busy || localBusy;

  return (
    <div className="eg-chip-bar" data-grounding-node={node.id}>
      <div className="eg-chip-row">
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className={chipClass}
              aria-label={`Grounding status for ${node.type}: ${chipLabel}`}
            >
              <ChipIcon size={12} aria-hidden="true" />
              <span>{chipLabel}</span>
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" sideOffset={6} className="eg-popover">
            <div className="eg-popover-head">
              <span>Knowledge grounding</span>
              <Badge variant="secondary">{resolvedLinks.length}</Badge>
            </div>

            {resolvedLinks.length === 0 ? (
              <p className="eg-link-card-text" style={{ color: "var(--muted-foreground)" }}>
                This claim is not linked to a Knowledge Graph fact yet. Promote it or link an existing primitive.
              </p>
            ) : (
              resolvedLinks.map(({ link, fact }) => {
                const isStale =
                  link.factRevision !== undefined && link.factRevision < fact.revision;
                return (
                  <div key={fact.id} className="eg-link-card">
                    <div className="eg-link-card-top">
                      <Badge variant="outline">{fact.category}</Badge>
                      <div className="eg-chip-row">
                        <Badge variant="outline">
                          {fact.status === "unverified" ? "Needs review" : "Verified"}
                        </Badge>
                        {isStale && (
                          <Badge variant="secondary">
                            rev {link.factRevision}→{fact.revision}
                          </Badge>
                        )}
                      </div>
                    </div>
                    <p className="eg-link-card-text">{shortText(fact.text, 120)}</p>
                    <div className="eg-link-card-actions">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={disabled}
                        onClick={() => toggleStrength(fact.id)}
                      >
                        {link.strength === "strong" ? "Strong" : "Loose"}
                      </Button>
                      {fact.status === "unverified" && onVerifyFact && (
                        <Button
                          type="button"
                          variant="default"
                          size="sm"
                          disabled={disabled}
                          onClick={() => void onVerifyFact(fact.id)}
                        >
                          <CheckCircle2 size={12} aria-hidden="true" /> Confirm
                        </Button>
                      )}
                      {onInspectFact && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setOpen(false);
                            onInspectFact(fact.id);
                          }}
                        >
                          <Network size={12} aria-hidden="true" /> Inspect
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={disabled}
                        onClick={() => unlinkFact(fact.id)}
                      >
                        <Unlink size={12} aria-hidden="true" /> Unlink
                      </Button>
                    </div>
                  </div>
                );
              })
            )}

            <Separator />

            <div className="eg-chip-row">
              {onPromoteFact && node.text.trim().length > 0 && (
                <Button
                  type="button"
                  variant="default"
                  size="sm"
                  disabled={disabled}
                  onClick={() => void handlePromote()}
                >
                  <Sparkles size={12} aria-hidden="true" /> Promote to Graph
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setShowPicker((v) => !v)}
              >
                <Link2 size={12} aria-hidden="true" /> {showPicker ? "Hide picker" : "Link existing"}
              </Button>
            </div>

            {showPicker && (
              <>
                <Input
                  type="search"
                  aria-label="Search existing facts to link"
                  placeholder="Search facts to link…"
                  value={linkQuery}
                  onChange={(e) => setLinkQuery(e.target.value)}
                />
                <div className="eg-match-list">
                  {pickerCandidates.length === 0 ? (
                    <span className="eg-link-card-text" style={{ color: "var(--muted-foreground)" }}>
                      No matching facts found.
                    </span>
                  ) : (
                    pickerCandidates.map(({ fact, score }) => (
                      <Button
                        key={fact.id}
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="eg-match-item"
                        onClick={() => {
                          attachFact(fact, "strong");
                          setShowPicker(false);
                          setLinkQuery("");
                        }}
                      >
                        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          [{fact.category}] {shortText(fact.text, 44)}
                        </span>
                        {score !== undefined && <Badge variant="secondary">{score}%</Badge>}
                      </Button>
                    ))
                  )}
                </div>
              </>
            )}
          </PopoverContent>
        </Popover>
      </div>

      {activeDrift.map(({ link, fact }) => (
        <Alert key={`${node.id}:${fact.id}:${fact.revision}`} className="eg-drift" data-drift-fact={fact.id}>
          <div className="eg-drift-head">
            <span>
              Stale rev {link.factRevision} → {fact.revision} · {fact.category}
            </span>
          </div>
          <AlertDescription className="eg-drift-lines">
            <del className="eg-drift-del">{node.text}</del>
            <ins className="eg-drift-ins">{fact.text}</ins>
          </AlertDescription>
          <div className="eg-drift-actions">
            <Button
              type="button"
              variant="default"
              size="sm"
              className="eg-accept-btn"
              disabled={disabled}
              onClick={() => acceptDrift(fact)}
            >
              Accept update
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="eg-keep-btn"
              onClick={() => keepLocalDrift(fact)}
            >
              Keep local
            </Button>
          </div>
        </Alert>
      ))}
    </div>
  );
}

export interface DeriveFromGraphDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  facts: readonly KnowledgeFact[];
  folderId: string;
  baseDraftId?: string;
  busy?: boolean;
  onDerive: (input: { name: string; folderId: string; factIds: string[]; baseDraftId?: string }) => Promise<void>;
}

export function DeriveFromGraphDialog({
  open,
  onOpenChange,
  facts,
  folderId,
  baseDraftId,
  busy = false,
  onDerive,
}: DeriveFromGraphDialogProps) {
  const [name, setName] = useState("Tailored resume");
  const [query, setQuery] = useState("");
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(
    () => new Set(facts.filter((f) => f.status !== "unverified").map((f) => f.id)),
  );
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open || !facts.length) return;
    setSelectedIds((prev) => {
      const stillValid = Array.from(prev).filter((id) => facts.some((f) => f.id === id));
      if (stillValid.length) return prev;
      const verified = facts.filter((f) => f.status !== "unverified").map((f) => f.id);
      return new Set(verified.length ? verified : facts.map((f) => f.id));
    });
  }, [open, facts]);

  const visibleFacts = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return facts;
    return facts.filter((f) =>
      [f.category, f.text, ...(f.tags ?? []), ...(f.entities ?? [])].join(" ").toLowerCase().includes(q),
    );
  }, [facts, query]);

  const toggle = (id: string, checked: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const submit = async () => {
    const cleanName = name.trim();
    if (!cleanName) {
      setError("Enter a name for the new resume draft.");
      return;
    }
    const ids = Array.from(selectedIds).filter((id) => facts.some((f) => f.id === id));
    if (!ids.length) {
      setError("Select at least one fact to derive from.");
      return;
    }
    setError("");
    setSubmitting(true);
    try {
      await onDerive({ name: cleanName, folderId, factIds: ids, baseDraftId });
      onOpenChange(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not derive resume.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ResponsiveActionDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Derive resume from Knowledge Graph"
      description="Create a new private draft whose sections and bullets link straight back to your selected facts."
      footer={
        <div className="eg-chip-row" style={{ justifyContent: "flex-end" }}>
          <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="default"
            size="sm"
            disabled={busy || submitting || !facts.length}
            onClick={() => void submit()}
          >
            <GitBranch size={14} aria-hidden="true" /> Create grounded draft
          </Button>
        </div>
      }
    >
      <div className="eg-derive-dialog">
        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <Field>
          <FieldLabel htmlFor="eg-derive-name">Resume name</FieldLabel>
          <Input
            id="eg-derive-name"
            value={name}
            maxLength={150}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="eg-derive-filter">Filter facts</FieldLabel>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <Search size={14} aria-hidden="true" />
            <Input
              id="eg-derive-filter"
              type="search"
              placeholder="Filter by category, text, or tag…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
        </Field>
        <div className="eg-chip-row">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setSelectedIds(new Set(facts.map((f) => f.id)))}
          >
            Select all
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() =>
              setSelectedIds(new Set(facts.filter((f) => f.status !== "unverified").map((f) => f.id)))
            }
          >
            Verified only
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => setSelectedIds(new Set())}>
            Clear
          </Button>
          <Badge variant="secondary">{selectedIds.size} selected</Badge>
        </div>
        <div className="eg-derive-list">
          {visibleFacts.map((fact) => {
            const checked = selectedIds.has(fact.id);
            const checkboxId = `eg-derive-fact-${fact.id}`;
            return (
              <div key={fact.id} className="eg-derive-row" onClick={() => toggle(fact.id, !checked)}>
                <Checkbox
                  id={checkboxId}
                  checked={checked}
                  onClick={(e) => e.stopPropagation()}
                  onCheckedChange={(v) => toggle(fact.id, v === true)}
                />
                <div className="eg-derive-row-body">
                  <div className="eg-chip-row">
                    <Badge variant="outline">{fact.category}</Badge>
                    <Badge variant="outline">
                      {fact.status === "unverified" ? "Needs review" : "Verified"}
                    </Badge>
                  </div>
                  <span>{shortText(fact.text, 96)}</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </ResponsiveActionDialog>
  );
}
