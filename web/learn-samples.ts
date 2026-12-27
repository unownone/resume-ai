import rawSamples from "../.generated/learn-samples.json";
import type { ResumeDesign, ResumeNode } from "../packages/domain/types.ts";

export interface LearnSample {
  slug: string;
  title: string;
  status: "published";
  roleLabel: string;
  careerStage: string;
  draftName: string;
  description: string;
  provenance: string;
  rights: string;
  design: ResumeDesign;
  children: ResumeNode[];
}

const samples = rawSamples as unknown as Record<string, LearnSample>;
const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;

export function getPublishedLearnSample(slug: string | undefined): LearnSample | undefined {
  if (!slug || !slugPattern.test(slug)) return undefined;
  return Object.prototype.hasOwnProperty.call(samples, slug) ? samples[slug] : undefined;
}
