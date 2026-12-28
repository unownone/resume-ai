import type { ImportEvidence } from "../server/import-evidence.ts";
import type { PdfEvidence } from "./pdf-import-evidence.ts";
import { proposePdfRegionGroups, applyPdfRegionGroup } from "./pdf-region-review.ts";
import { proposePdfGroups, applyPdfGroup } from "./pdf-group-review.ts";
import { proposePdfRoleDates, attachPdfRoleDate, type DatePair } from "./pdf-role-date-review.ts";
import { proposePdfTrailingDetails, attachPdfTrailingDetail, type TrailingDetailPair } from "./pdf-trailing-detail-review.ts";
import { proposePdfContinuations, attachPdfContinuation, type ContinuationPair } from "./pdf-continuation-review.ts";

const MAX_BATCH_STEPS = 200;

export type PdfStructureBatchState = {
  review: ImportEvidence;
  datePairs: DatePair[];
  detailPairs: TrailingDetailPair[];
  continuations: ContinuationPair[];
};

export type PdfStructureBatchCounts = {
  regionGroups: number;
  groups: number;
  dates: number;
  details: number;
  continuations: number;
  total: number;
};

export function applyAllPdfRegionGroups(
  source: PdfEvidence,
  review: ImportEvidence,
): { review: ImportEvidence; applied: number } {
  let next = review;
  let applied = 0;
  for (let i = 0; i < MAX_BATCH_STEPS; i++) {
    const proposal = proposePdfRegionGroups(source, next)[0];
    if (!proposal) break;
    try {
      const updated = applyPdfRegionGroup(source, next, proposal);
      next = updated;
      applied++;
    } catch {
      break;
    }
  }
  return { review: next, applied };
}

export function applyAllPdfGroups(
  source: PdfEvidence,
  review: ImportEvidence,
): { review: ImportEvidence; applied: number } {
  let next = review;
  let applied = 0;
  for (let i = 0; i < MAX_BATCH_STEPS; i++) {
    const proposals = proposePdfGroups(source, next);
    if (!proposals.length) break;
    let progressed = false;
    for (const proposal of proposals) {
      try {
        next = applyPdfGroup(source, next, proposal);
        applied++;
        progressed = true;
        break;
      } catch {
        // Proposal became stale or invalid; try the next one.
      }
    }
    if (!progressed) break;
  }
  return { review: next, applied };
}

export function applyAllPdfRoleDates(
  source: PdfEvidence,
  review: ImportEvidence,
  existingPairs: readonly DatePair[],
): { review: ImportEvidence; datePairs: DatePair[]; applied: number } {
  let next = review;
  const datePairs = [...existingPairs];
  let applied = 0;
  for (let i = 0; i < MAX_BATCH_STEPS; i++) {
    const proposals = proposePdfRoleDates(source, next);
    if (!proposals.length) break;
    let progressed = false;
    for (const pair of proposals) {
      try {
        next = attachPdfRoleDate(source, next, pair);
        datePairs.push(pair);
        applied++;
        progressed = true;
        break;
      } catch {
        // Skip invalid proposal and try remaining pairs.
      }
    }
    if (!progressed) break;
  }
  return { review: next, datePairs, applied };
}

export function applyAllPdfTrailingDetails(
  source: PdfEvidence,
  review: ImportEvidence,
  existingPairs: readonly TrailingDetailPair[],
): { review: ImportEvidence; detailPairs: TrailingDetailPair[]; applied: number } {
  let next = review;
  const detailPairs = [...existingPairs];
  let applied = 0;
  for (let i = 0; i < MAX_BATCH_STEPS; i++) {
    const proposals = proposePdfTrailingDetails(source, next);
    if (!proposals.length) break;
    let progressed = false;
    for (const pair of proposals) {
      try {
        next = attachPdfTrailingDetail(source, next, pair);
        detailPairs.push(pair);
        applied++;
        progressed = true;
        break;
      } catch {
        // Skip invalid proposal and try remaining pairs.
      }
    }
    if (!progressed) break;
  }
  return { review: next, detailPairs, applied };
}

export function applyAllPdfContinuations(
  source: PdfEvidence,
  review: ImportEvidence,
  existingPairs: readonly ContinuationPair[],
): { review: ImportEvidence; continuations: ContinuationPair[]; applied: number } {
  let next = review;
  const continuations = [...existingPairs];
  let applied = 0;
  for (let i = 0; i < MAX_BATCH_STEPS; i++) {
    const proposals = proposePdfContinuations(source, next);
    if (!proposals.length) break;
    let progressed = false;
    for (const pair of proposals) {
      try {
        next = attachPdfContinuation(source, next, pair);
        continuations.push(pair);
        applied++;
        progressed = true;
        break;
      } catch {
        // Skip invalid proposal and try remaining pairs.
      }
    }
    if (!progressed) break;
  }
  return { review: next, continuations, applied };
}

export function applyAllPdfStructureProposals(
  source: PdfEvidence,
  review: ImportEvidence,
  existing: Pick<PdfStructureBatchState, "datePairs" | "detailPairs" | "continuations">,
): PdfStructureBatchState & { counts: PdfStructureBatchCounts } {
  const region = applyAllPdfRegionGroups(source, review);
  const groups = applyAllPdfGroups(source, region.review);
  const dates = applyAllPdfRoleDates(source, groups.review, existing.datePairs);
  const details = applyAllPdfTrailingDetails(source, dates.review, existing.detailPairs);
  const joins = applyAllPdfContinuations(source, details.review, existing.continuations);
  const counts: PdfStructureBatchCounts = {
    regionGroups: region.applied,
    groups: groups.applied,
    dates: dates.applied,
    details: details.applied,
    continuations: joins.applied,
    total: region.applied + groups.applied + dates.applied + details.applied + joins.applied,
  };
  return {
    review: joins.review,
    datePairs: dates.datePairs,
    detailPairs: details.detailPairs,
    continuations: joins.continuations,
    counts,
  };
}
