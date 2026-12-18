import { gallery } from "./gallery.mjs";
const right = { side: "right" },
  left = { side: "left" };
const ivy = { serif: true, center: true, heading: "classic" };
const elegant = { ...right, panel: true, heading: "line" };
const crest = { serif: true, center: true, heading: "line", motif: "paper" };
const families = {
  double: { ...right, heading: "rule" },
  ivy,
  elegant,
  crest,
  single: { heading: "rule" },
  polished: { ...left, panel: true, heading: "line" },
  imprint: { serif: true, heading: "dot" },
  timeline: { heading: "rail" },
  creative: { ...right, banner: true, heading: "bar", photo: true },
  stylish: { ...left, heading: "plain" },
  modern: { ...right, heading: "dot", photo: true, motif: "edge" },
  contemporary: { ...left, heading: "band", photo: true },
  ivyPhoto: { ...ivy, photo: true },
  ivyLogos: { ...ivy, logos: true },
  singlePhoto: { heading: "rule", photo: true },
  elegantLogos: { ...elegant, logos: true },
  doubleLogos: { ...right, heading: "rail", logos: true },
  compact: { ...right, heading: "line", dense: true, photo: true },
  timelineLogos: { heading: "rail", logos: true, photo: true },
  classic: { heading: "classic", dense: true },
  highPerformer: { ...right, heading: "dot", ratio: 0.38 },
  minimal: { ...right, heading: "plain", ratio: 0.4 },
  crestProjects: { ...crest, heading: "classic" },
  bannerLeft: { ...left, banner: true, heading: "classic", center: true },
  leftPhoto: { ...left, photo: true, heading: "bar" },
};
export const layouts = Object.fromEntries(
  gallery.map(([id, name, family, color]) => [
    id,
    { name, family, color, ...families[family] },
  ]),
);
export const layoutIds = Object.keys(layouts);
export const layoutPresets = layoutIds.map((layout) => {
  const { name, color, serif, center, dense, side } = layouts[layout];
  return {
    id: "preset-" + layout,
    name,
    design: {
      layout,
      color,
      font: serif ? "Source Serif 4" : side ? "Instrument Sans" : "Inter",
      align: center ? "center" : "left",
      size: dense ? 10 : 11,
      gap: dense ? 9 : 14,
      margin: dense ? 12 : 15,
      paper: "A4",
    },
  };
});

// Preserve nested trees and sibling order within each flow. Only leading
// identity blocks span columns. Unknown sections remain in the main flow.
export function flows(nodes, layout) {
  const visible = nodes.filter((n) => !n.hidden);
  const head = [],
    main = [],
    aside = [];
  for (const node of visible) {
    if (
      !main.length &&
      !aside.length &&
      ["header", "subtitle", "contact"].includes(node.type)
    )
      head.push(node);
    else if (
      layout?.side &&
      node.type === "section" &&
      /^(education|skills|technical skills|languages|certifications?|awards?|interests|strengths|tools|training|achievements|references|hobbies)\b/i.test(
        node.text.trim(),
      )
    )
      aside.push(node);
    else main.push(node);
  }
  if (!main.length || !aside.length) return [head, [...main, ...aside], []];
  return [head, main, aside];
}
