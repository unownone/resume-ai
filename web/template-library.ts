import { presets } from "../server/seed.ts";
import type { ResumeDesign } from "../packages/domain/types.ts";

export type AccountTemplate = { id: string; name: string; design: ResumeDesign };

/** Resolve only the immutable, publicly defined layout IDs, not a private
 * template ID or a user-modified copy with the same identifier. */
export function builtinPreset(id: unknown) {
  return typeof id === "string" ? presets.find(preset => preset.id === id) : undefined;
}

// Object key ordering is not meaningful in serialized workspace designs.
function canonical(value: unknown): unknown {
  return Array.isArray(value) ? value.map(canonical) : value !== null && typeof value === "object"
    ? Object.fromEntries(Object.entries(value).sort(([a],[b]) => a.localeCompare(b)).map(([key,item]) => [key,canonical(item)]))
    : value;
}
function sameDesign(a: ResumeDesign, b: ResumeDesign) {
  return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
}

/** Only unchanged built-in/legacy seeds are omitted from the private shelf.
 * Older account data may have edited a preset through MCP; never hide/delete
 * that private modification merely because its ID begins with preset. */
export function privateTemplates<T extends AccountTemplate>(templates: readonly T[]): T[] {
  return templates.filter(template => {
    const original = presets.find(preset => preset.id === template.id);
    return !original || original.name !== template.name || !sameDesign(original.design, template.design);
  });
}
