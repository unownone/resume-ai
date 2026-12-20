import { Input, Label, Textarea } from "@unownone/destiny";
import type { ResumeDraft, ResumeNode } from "../packages/domain/types.ts";
import { plainInlineText, richTextForNode } from "../packages/domain/rich-text.ts";
import { trailingDetailMax } from "../packages/domain/trailing-detail.ts";
import { supportsDateRow } from "../packages/domain/role-parts.ts";
import { itemLabel, nodePath } from "./editor-tree.ts";

export function LockedTextEditor({ draft, edit }: {
  draft: ResumeDraft;
  edit: (mutate: (draft: ResumeDraft) => void, key?: string) => void;
}) {
  const update = (id: string, action: (node: ResumeNode) => void, field: string) =>
    edit(d => { const node = nodePath(d.children, id).at(-1); if (node) action(node); }, id + field);
  function rows(nodes: ResumeNode[]) {
    return nodes.filter(n => !n.hidden).map(n => {
      const runs = richTextForNode(n);
      const label = itemLabel(n.type);
      return <div className="stack edit-field" key={n.id} id={"field-" + n.id}>
        {(n.type !== "list" || runs.length > 0) && (runs.length ? runs : [{ text: "" }]).map((run, index) =>
          <Label key={index}>{label}{runs.length > 1 ? " · text " + (index + 1) : ""}
            <Textarea rows={2} maxLength={10000} value={run.text} onChange={({ currentTarget }) => {
              const value = currentTarget.value;
              update(n.id, node => {
                const next = richTextForNode(node);
                next[index] = { ...next[index], text: value };
                node.text = plainInlineText(next);
                node.richText = next.filter(part => part.text);
              }, ":text:" + index);
            }} />
          </Label>
        )}
        {supportsDateRow(n.type) && <Label>Dates<Input maxLength={100} value={n.dates ?? ""}
          placeholder="Optional dates"
          onChange={({ currentTarget }) => {
            const value = currentTarget.value;
            update(n.id, node => { node.dates = value || undefined; }, ":dates");
          }} /></Label>}
        {n.trailingDetail && <Label>Right-side label<Input maxLength={trailingDetailMax} value={n.trailingDetail.text}
          onChange={({ currentTarget }) => {
            const value = currentTarget.value;
            update(n.id, node => { if (node.trailingDetail) node.trailingDetail.text = value; }, ":detail");
          }} /></Label>}
        {n.children && rows(n.children)}
      </div>;
    });
  }
  return <div className="stack">
    <p>Template locked. Edit the words here; formatting and structure stay fixed.</p>
    {rows(draft.children)}
  </div>;
}
