import type { ResumeNodeType } from "./types.ts";

// Font scale, inter-block spacing and weight are applied before measurement.
export const resumeRowMetrics: Partial<Record<ResumeNodeType, readonly [number, number, number]>> & { paragraph: readonly [number, number, number] } = {
  header: [2.45, 0, 720],
  subtitle: [1.22, 0.48, 640],
  experience: [1.22, 0.48, 640],
  contact: [0.95, 0.45, 450],
  section: [1.29, 1.45, 680],
  role: [1.08, 0.92, 660],
  paragraph: [1, 0.48, 440],
  bullet: [1, 0.5, 440],
};

/** Base single-column CSS line heights, also usable by native writers. */
export const resumeRowLeading = (type: ResumeNodeType) => type === "header" ? 1.12 : type === "section" ? 1.18 : 1.36;
