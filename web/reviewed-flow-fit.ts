/** A reviewed page is used only if all its original editable rows fit in
 * natural unscaled layout. Never squeeze, crop, or roll a column independently. */
export function fitsReviewedFlow(used: number, available: number): boolean {
  return Number.isFinite(used) && Number.isFinite(available) &&
    used >= 0 && available > 0 && used <= available;
}
