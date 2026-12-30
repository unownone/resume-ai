// Run before the browser request and again at the Worker boundary.
// Reject suspicious content instead of silently changing the author's meaning.
export const NOTE_LIMIT = 300;
export function cleanFeedbackNote(input: unknown): string | null {
  if (typeof input !== "string" || input.length > NOTE_LIMIT) return null;
  const text = input
    .normalize("NFKC")
    .replace(/[\p{Cf}\p{Cc}]/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
  if (!text || text.length > NOTE_LIMIT) return null;
  if (
    /[@<>\\]|:\/\/|\bwww\.|[\p{L}\d_-]+\.[\p{L}\d]{2,}\b|\d(?:[\s().+-]*\d){5}|\b[\w-]{24,}\b/iu.test(
      text,
    )
  )
    return null;
  if (
    /\b(?:bearer|password|secret|token|api[ _-]?key|authorization|my name is|work experience|employment history|professional summary|curriculum vitae)\b|(?:^|\s)[•▪]|\b(?:19|20)\d\d\s*[-–—]/iu.test(
      text,
    )
  )
    return null;
  return text;
}
