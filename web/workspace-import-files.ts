/** File extension and size hints for the workspace picker. The existing review
 * parser remains authoritative for content, types, bounds and ZIP safety. */
export const dashboardImportAccept = ".pdf,.tex,.zip,.json,application/json";
export function dashboardImportError(
  file?: Pick<File, "name" | "size">,
): string | undefined {
  if (!file) return "Choose one file to import.";
  const extension = file.name.match(/\.([^.]+)$/u)?.[1].toLowerCase();
  if (extension === "docx" || extension === "doc")
    return "Word documents require extracted evidence JSON for import. Choose that JSON file instead.";
  if (
    extension !== "pdf" &&
    extension !== "tex" &&
    extension !== "zip" &&
    extension !== "json"
  )
    return "Choose a PDF, TeX source, ZIP project or extracted evidence JSON.";
  if (file.size === 0) return "This file is empty.";
  if (extension === "pdf" && file.size > 12 * 1024 * 1024)
    return "PDF exceeds the 12 MiB local import limit.";
  if (
    (extension === "tex" || extension === "zip") &&
    file.size > 24 * 1024 * 1024
  )
    return "TeX project exceeds the 24 MiB local import limit.";
  if (extension === "json" && file.size > 500_000)
    return "Evidence file is too large.";
}
