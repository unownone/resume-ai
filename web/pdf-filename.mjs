export function resumePdfFilename(name) {
  const stem = String(name ?? "")
    .replace(/\.pdf$/iu, "")
    .replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/gu, "-")
    .replace(/^[\s.]+|[\s.]+$/gu, "")
    .slice(0, 100)
    .trim();
  return (stem || "resume") + ".pdf";
}
