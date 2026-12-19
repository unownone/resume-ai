export const design = { paper: "A4", font: "Inter", size: 10, gap: 7, margin: 6, align: "left", color: "#9c243a" };
export const nearBoundary = process.env.FIDELITY_BOUNDARY === "1";
export const count = Number(process.env.FIDELITY_ROWS || (nearBoundary ? 37 : 41));
export const fullText = "A long synthetic paragraph tests narrow wrapping without chopping words. It includes deliberately wide terms like internationalization and accessibility assurance so the preview and export cannot hide a bad line break. Every token belongs in the output, including the final phrase.";
export const notes = Array.from({ length: count }, (_, i) => "Project sample " + String(i + 1).padStart(2, "0") + " documented a repeatable billing workflow.");
export const children = [
  { id: "fidelity-name", type: "header", text: "Alex Fidelity" },
  { id: "fidelity-contact", type: "contact", text: "[Portfolio](https://example.com/portfolio)" },
  { id: "fidelity-experience", type: "section", text: "Experience", typography: { color: "#000000" }, children: [
    { id: "fidelity-employer", type: "experience", text: "Bramble Systems", children: [
      { id: "fidelity-role", type: "role", text: "Platform Engineer", dates: "2021–2024", children: [
        { id: "fidelity-bullets", type: "list", text: "", children: [
          { id: "fidelity-bullet", type: "bullet", text: "Built reliable reporting tools." },
        ] },
      ] },
      { id: "fidelity-legacy", type: "role", text: "Backend Engineer | 2018–2021" },
    ] },
  ] },
  ...notes.map((text, i) => ({ id: "fidelity-note-" + i, type: "paragraph", text })),
  { id: "fidelity-education", type: "section", text: "Education", ...(nearBoundary && { style: { gap: 5 } }), typography: { color: "#000000" }, children: [
    { id: "fidelity-degree", type: "paragraph", text: "B.Tech Computer Science, Example College" },
    { id: "fidelity-wrap", type: "paragraph", text: fullText },
  ] },
];
