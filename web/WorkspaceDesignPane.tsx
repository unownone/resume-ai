import type { ResumeDesign, ResumeDraft, ResumeNode } from "../packages/domain/types.ts";
import { errorText } from "./api-contract.ts";
import { nodePath } from "./editor-tree.ts";
import Portrait from "./Portrait.tsx";
import { Design, TemplateBrowser } from "./WorkspaceDesign.tsx";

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
        <h3>Template</h3>
        <TemplateBrowser
          library={library}
          value={draft.design}
          change={(v) =>
            edit((d) => {
              d.design = { ...v };
            })
          }
        />
        <Portrait
          draft={draft}
          change={(photo) =>
            edit((d) => {
              d.photo = photo;
            })
          }
        />
        <Design
          value={draft.design}
          change={(patch) =>
            edit((d) => Object.assign(d.design, patch), "design")
          }
        />
        <button
          className="line"
          onClick={saveTemplate}
        >
          Save as new template
        </button>
        <button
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
        </button>
        <label>
          Import design from a Resume AI .tex file
          <input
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
        </label>
        {node && (
          <div className="snippet stack">
            <h3 className="truncate">Override · {node.text || node.type}</h3>
            <label>
              Type size
              <input
                type="range"
                min="8"
                max="20"
                value={
                  node.style?.size ?? section?.style?.size ?? draft.design.size
                }
                onChange={(e) => {
                  const size = Number(e.currentTarget.value);
                  edit((d) => {
                    const x = nodePath(d.children, node.id).at(-1);
                    if (!x) return;
                    x.style = { ...x.style, size };
                  }, "size");
                }}
              />
              {node.style?.size ?? section?.style?.size ?? draft.design.size} pt
            </label>
            <button
              className="line"
              onClick={() => edit((d) => {
                const selected = nodePath(d.children, node.id).at(-1);
                if (selected) delete selected.style;
              })}
            >
              Reset override
            </button>
          </div>
        )}
      </>
    );
  }
