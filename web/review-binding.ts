import { useEffect, useMemo, useState } from "react";
import type { ResumeNode } from "../packages/domain/types.ts";
import {
  projectVisibleNodes,
  type VisibleResumeNode,
} from "../server/resume-contract.ts";

type ReviewNode = ResumeNode;
export type ReviewDraftSource = {
  id: string;
  revision: number;
  children: ResumeNode[];
};
export type ReviewEvidenceSpan = {
  blockId: string;
  start: number;
  end: number;
  quote: string;
};
export type ReviewBindingResult = {
  revisionId: string;
  resumeRevisionHash: string;
  quality: {
    dimensions: Array<{
      evidence: ReviewEvidenceSpan[];
      assessments?: Array<{ evidence: ReviewEvidenceSpan[] }>;
    }>;
  };
  match?: {
    dimensions: Array<{
      evidence: ReviewEvidenceSpan[];
      assessments?: Array<{ evidence: ReviewEvidenceSpan[] }>;
    }>;
  } | null;
};

async function sha256(value: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

/** Hash the exact visible saved revision using the server review-source contract. */
export function currentReviewRevisionHash(
  draft: ReviewDraftSource,
): Promise<string> {
  if (
    !draft ||
    typeof draft.id !== "string" ||
    !Number.isSafeInteger(draft.revision) ||
    draft.revision < 1 ||
    !Array.isArray(draft.children)
  ) {
    return Promise.reject(new Error("Invalid review revision"));
  }
  return sha256({
    id: draft.id,
    revision: draft.revision,
    children: projectVisibleNodes(draft.children),
  });
}

function redact(text: string): string {
  return text.replace(
    /(?<!\S)\S*@\S+|https?:\/\/\S+|\+?\d[\d .()-]{7,22}\d/giu,
    (match) => "█".repeat(match.length),
  );
}

/** Verify quotes against exact visible source offsets and compare the bound revision hash. */
export function verifyReviewBinding(input: {
  reviewedRevisionHash: string;
  currentRevisionHash: string;
  blocks: ReadonlyArray<{ id: string; text: string; visible: true }>;
  evidence: ReadonlyArray<ReviewEvidenceSpan>;
}): boolean {
  if (
    !input.reviewedRevisionHash ||
    input.reviewedRevisionHash !== input.currentRevisionHash ||
    !Array.isArray(input.evidence)
  )
    return false;
  const byId = new Map<string, string>();
  for (const block of input.blocks) {
    if (
      !block ||
      typeof block.id !== "string" ||
      typeof block.text !== "string" ||
      block.visible !== true ||
      byId.has(block.id)
    )
      return false;
    byId.set(block.id, block.text);
  }
  return input.evidence.every((span) => {
    if (
      !span ||
      typeof span.blockId !== "string" ||
      !Number.isSafeInteger(span.start) ||
      !Number.isSafeInteger(span.end) ||
      span.start < 0 ||
      span.end <= span.start ||
      typeof span.quote !== "string" ||
      !span.quote
    )
      return false;
    const text = byId.get(span.blockId);
    return (
      text !== undefined &&
      span.end <= text.length &&
      text.slice(span.start, span.end) === span.quote
    );
  });
}

export function sourceBlocks(children: ReviewNode[]) {
  const blocks: Array<{ id: string; text: string; visible: true }> = [];
  function visit(nodes: VisibleResumeNode[]) {
    for (const node of nodes) {
      if (node.type !== "header" && node.type !== "contact") {
        for (const [suffix, value] of [
          ["", node.text],
          [":dates", node.dates],
          [":detail", node.trailingDetail?.text],
        ] as const) {
          if (value?.trim())
            blocks.push({
              id: node.id + suffix,
              text: redact(value),
              visible: true,
            });
        }
      }
      visit(node.children);
    }
  }
  visit(projectVisibleNodes(children));
  return blocks;
}

/** React binding for the current saved editor revision; dirty/pending states fail closed. */
export function useReviewBinding(
  draft: ReviewDraftSource | null | undefined,
  dirty: boolean,
) {
  const [hashed, setHashed] = useState<{
    id: string;
    revision: number;
    children: ResumeNode[];
    hash: string;
  } | null>(null);
  const children = draft?.children ?? [];
  const currentHash =
    !dirty &&
    draft &&
    hashed?.id === draft.id &&
    hashed.revision === draft.revision &&
    hashed.children === children
      ? hashed.hash
      : "";
  const blocks = useMemo(
    () => (dirty ? [] : sourceBlocks(children)),
    [children, dirty],
  );
  useEffect(() => {
    let live = true;
    setHashed(null);
    if (!draft || dirty)
      return () => {
        live = false;
      };
    void currentReviewRevisionHash(draft)
      .then((hash) => {
        if (live)
          setHashed({
            id: draft.id,
            revision: draft.revision,
            children: draft.children,
            hash,
          });
      })
      .catch(() => {
        if (live) setHashed(null);
      });
    return () => {
      live = false;
    };
  }, [draft?.id, draft?.revision, children, dirty]);
  const isBound = (result: ReviewBindingResult): boolean => {
    if (
      dirty ||
      !draft ||
      !currentHash ||
      !result ||
      result.revisionId !== `${draft.id}:${draft.revision}` ||
      typeof result.resumeRevisionHash !== "string"
    )
      return false;
    const evidence = [
      ...result.quality.dimensions,
      ...(result.match?.dimensions ?? []),
    ].flatMap((dimension) => [
      ...dimension.evidence,
      ...(dimension.assessments ?? []).flatMap((a) => a.evidence),
    ]);
    return verifyReviewBinding({
      reviewedRevisionHash: result.resumeRevisionHash,
      currentRevisionHash: currentHash,
      blocks,
      evidence,
    });
  };
  return { currentHash, isBound };
}
