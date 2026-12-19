// Small valid, deterministic PDF. Contents are fictional, never a real resume.
export function publicationPdf(label = "Fictional resume") {
  if (!/^[a-zA-Z0-9 ]+$/.test(label)) throw new Error("Unexpected fixture label");
  const stream = `BT /F1 11 Tf 30 100 Td (${label}) Tj ET\n`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Count 1 /Kids [3 0 R] >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}endstream`,
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = objects.map((object, i) => {
    const offset = pdf.length;
    pdf += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  return pdf + `xref\n0 6\n0000000000 65535 f \n${offsets.map(i =>
    String(i).padStart(10, "0") + " 00000 n \n"
  ).join("")}trailer\n<< /Root 1 0 R /Size 6 >>\nstartxref\n${pdf.length}\n%%EOF\n`;
}
