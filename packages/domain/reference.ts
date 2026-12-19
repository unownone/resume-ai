import type { ResumeDraft } from "./types.ts";

export type ReferenceState = "draft" | "published";
export interface BlockReference {
  state: ReferenceState;
  id: string;
  revision: number;
  nodeId: string;
}
// References identify an immutable selection. Possession grants no access.
const format =
  /^resume-ai:v1:(draft|published):([\w-]{1,100}):([1-9]\d{0,15}):([\w-]{1,100})$/;
export function parseReference(value: unknown): BlockReference {
  const match = typeof value === "string" && format.exec(value);
  if (!match || !Number.isSafeInteger(+match[3]))
    throw Error("Invalid resume block ID");
  return {
    state: match[1] === "draft" ? "draft" : "published",
    id: match[2],
    revision: +match[3],
    nodeId: match[4],
  };
}
export function blockReference(draft: Pick<ResumeDraft, "id" | "revision">, nodeId: string, state: ReferenceState = "draft") {
  const ref = ["resume-ai", "v1", state, draft.id, draft.revision, nodeId].join(
    ":",
  );
  parseReference(ref);
  return ref;
}
