import { Button, Collapsible, CollapsibleContent, CollapsibleTrigger, Input, Label, Slider } from "@unownone/destiny";
import type { ResumeDesign, ResumeDraft, ResumeNode } from "../packages/domain/types.ts";
import { errorText } from "./api-contract.ts";
import DocumentFonts from "./DocumentFonts.tsx";
import { nodePath } from "./editor-tree.ts";
import { base, Design, TemplateBrowser } from "./WorkspaceDesign.tsx";

export default function WorkspaceDesignPane({ draft, node, section, library, edit, saveTemplate, toast }: {
  draft: ResumeDraft;
  node?: ResumeNode;
  section?: ResumeNode;
  library: { id?: string; name: string; design: ResumeDesign }[];
  edit: (update: (next: ResumeDraft) => void, key?: string) => void;
  saveTemplate: () => void;
  toast: (text: string) => void;
}) {
    return (
      <>
        <Collapsible className="snippet stack">
          <div className="row between">
            <h3>Template</h3>
            <CollapsibleTrigger asChild>
              <Button type="button" variant="outline" className="line">
                Browse templates
              </Button>
            </CollapsibleTrigger>
          </div>
          <CollapsibleContent className="stack">
            <p className="muted">Choose a layout, including layouts with a portrait.</p>
            <TemplateBrowser
              library={library}
              value={draft.design}
              change={(v) =>
                edit((d) => {
                  d.design = { ...v };
                })
              }
            />
            <Button type="button" variant="outline" className="line" onClick={saveTemplate}>
              Save as new template
            </Button>
          </CollapsibleContent>
        </Collapsible>
        <DocumentFonts draft={draft} />
        <Design
          value={draft.design}
          change={(patch) =>
            edit((d) => Object.assign(d.design, patch), "design")
          }
        />
        <Button
          variant="outline"
          className="line"
          onClick={async () => {
            const { latex } = await import("../packages/latex/index.ts");
            const link = document.createElement("a");
            link.href = URL.createObjectURL(
              new Blob([latex(draft)], { type: "application/x-tex" }),
            );
            link.download = draft.name + ".tex";
            link.click();
            setTimeout(() => URL.revokeObjectURL(link.href), 5000);
          }}
        >
          Export LaTeX
        </Button>
        <Label>
          Import design from a Resume AI .tex file
          <Input
            type="file"
            accept=".tex"
            onChange={async (e) => {
              const file = e.currentTarget.files?.[0];
              if (!file) return;
              try {
                const { importTemplate } =
                  await import("../packages/latex/index.ts");
                const design = importTemplate(await file.slice(0, 4096).text());
                edit((d) => {
                  d.design = design;
                });
              } catch (err) {
                toast(errorText(err));
              }
            }}
          />
        </Label>
        {node && (
          <div className="snippet stack">
            <h3 className="truncate">Override · {node.text || node.type}</h3>
            <Label>
              Type size
              <Slider
                aria-label="Type size"
                min={8}
                max={20}
                value={[node.style?.size ?? section?.style?.size ?? draft.design.size ?? base.size]}
                onValueChange={([size]) => {
                  edit((d) => {
                    const x = nodePath(d.children, node.id).at(-1);
                    if (!x) return;
                    x.style = { ...x.style, size };
                  }, "size");
                }}
              />
              {node.style?.size ?? section?.style?.size ?? draft.design.size ?? base.size} pt
            </Label>
            <Button
              variant="outline"
              className="line"
              onClick={() => edit((d) => {
                const selected = nodePath(d.children, node.id).at(-1);
                if (selected) delete selected.style;
              })}
            >
              Reset override
            </Button>
          </div>
        )}
      </>
    );
  }
