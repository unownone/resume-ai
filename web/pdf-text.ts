/** Some PDFs store a precomposed ligature instead of its letters. Preserve the
 * word in selectable PDF text even when the embedded Latin slice omits that
 * compatibility glyph. Do not normalize unrelated characters or the draft. */
export const pdfTextValue = (text: string) =>
  text.replace(/[\uFB00-\uFB06]/gu, (ligature) => ligature.normalize("NFKC")).replace(/\u00AD/gu, "");
