export type EvidenceLocation = { blockId: string; start: number; end: number };
/** A block can support several distinct claims. Only identical UTF-16 ranges
 * are one item, even when the same evidence supports multiple dimensions. */
export const evidenceKey=(span:EvidenceLocation)=>JSON.stringify([span.blockId,span.start,span.end]);
