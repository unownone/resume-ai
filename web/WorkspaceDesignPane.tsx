import {
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  Input,
  Label,
  NumericStepper,
  PropertyRow,
} from "@unownone/destiny";
import { ChevronDown, LayoutTemplate, Upload } from "lucide-react";
import type {
  ResumeDesign,
  ResumeDraft,
  ResumeNode,
} from "../packages/domain/types.ts";
import { errorText } from "./api-contract.ts";
import DocumentFonts from "./DocumentFonts.tsx";
import { nodePath } from "./editor-tree.ts";
import {
  base,
  Design,
  matchesTemplate,
  TemplateBrowser,
} from "./WorkspaceDesign.tsx";

export default function WorkspaceDesignPane({
  draft,
  node,
  section,
  library,
  edit,
  saveTemplate,
  saveTemplateLabel = "Save as new template",
  toast,
}: {
  draft: ResumeDraft;
  node?: ResumeNode;
  section?: ResumeNode;
  library: { id?: string; name: string; design: ResumeDesign }[];
  edit: (update: (next: ResumeDraft) => void, key?: string) => void;
  saveTemplate: () => void;
  saveTemplateLabel?: string;
  toast: (text: string) => void;
}) {
  const templateName =
    library.find((t) => matchesTemplate(draft.design, t))?.name ??
    "Custom design";
  const fontSize =
    node?.style?.size ?? section?.style?.size ?? draft.design.size ?? base.size;
  return (
    <Design
      value={draft.design}
      change={(patch) => edit((d) => Object.assign(d.design, patch), "design")}
      fontControl={
        <DocumentFonts
          draft={draft}
          onChange={(font) =>
            edit((d) => {
              d.design.font = font;
            }, "design")
          }
        />
      }
      override={
        node && (
          <Collapsible className="design-inner-disclosure">
            <CollapsibleTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                className="design-inner-trigger"
                aria-label="Selected block override"
              >
                <span>Selected block override</span>
                <ChevronDown size={16} aria-hidden />
              </Button>
            </CollapsibleTrigger>
            <CollapsibleContent
              animated
              className="design-disclosure-panel stack"
            >
              <small className="muted truncate">{node.text || node.type}</small>
              <PropertyRow label="Type size">
                <NumericStepper
                  label="Block type size"
                  min={8}
                  max={20}
                  step={0.5}
                  value={fontSize}
                  unit="pt"
                  onChange={(size) =>
                    edit((d) => {
                      const selected = nodePath(d.children, node.id).at(-1);
                      if (selected)
                        selected.style = { ...selected.style, size };
                    }, "size")
                  }
                />
              </PropertyRow>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() =>
                  edit((d) => {
                    const selected = nodePath(d.children, node.id).at(-1);
                    if (selected) delete selected.style;
                  })
                }
              >
                Reset override
              </Button>
            </CollapsibleContent>
          </Collapsible>
        )
      }
      templateSummary={templateName}
      template={
        <>
          <div className="row design-selected-template">
            <LayoutTemplate size={22} aria-hidden />
            <div>
              <strong>{templateName}</strong>
              <small className="muted">Current template</small>
            </div>
          </div>
          <Collapsible className="design-inner-disclosure">
            <CollapsibleTrigger asChild>
              <Button
                type="button"
                variant="outline"
                className="design-inner-trigger"
                aria-label="Browse templates"
              >
                <span>Browse templates</span>
                <ChevronDown size={16} aria-hidden />
              </Button>
            </CollapsibleTrigger>
            <CollapsibleContent
              animated
              className="stack design-disclosure-panel"
            >
              <TemplateBrowser
                library={library}
                value={draft.design}
                change={(v) =>
                  edit((d) => {
                    d.design = { ...v };
                  })
                }
              />
            </CollapsibleContent>
          </Collapsible>
          <Collapsible className="design-inner-disclosure">
            <CollapsibleTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                className="design-inner-trigger"
              >
                <span className="row">
                  <Upload size={15} aria-hidden />
                  Import design
                </span>
                <ChevronDown size={16} aria-hidden />
              </Button>
            </CollapsibleTrigger>
            <CollapsibleContent animated className="design-disclosure-panel">
              <Label>
                Resume AI .tex file
                <Input
                  type="file"
                  aria-label="Import design from a Resume AI .tex file"
                  accept=".tex"
                  onChange={async (e) => {
                    const file = e.currentTarget.files?.[0];
                    e.currentTarget.value = "";
                    if (!file) return;
                    try {
                      const { importTemplate } =
                        await import("../packages/latex/index.ts");
                      const design = importTemplate(
                        await file.slice(0, 4096).text(),
                      );
                      edit((d) => {
                        d.design = design;
                      });
                    } catch (err) {
                      toast(errorText(err));
                    }
                  }}
                />
              </Label>
            </CollapsibleContent>
          </Collapsible>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={saveTemplate}
          >
            {saveTemplateLabel}
          </Button>
        </>
      }
    />
  );
}
