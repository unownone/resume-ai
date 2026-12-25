import { useMemo, useState } from "react";
import {
  Badge,
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  FontInventoryRow,
  ResponsiveActionDialog,
} from "@unownone/destiny";
import { ChevronDown, ChevronRight } from "lucide-react";
import { documentFonts } from "./document-fonts.ts";
import type { ResumeDraft } from "../packages/domain/types.ts";
import { resumeCssFont } from "./remote-resume-fonts.ts";
import GoogleFontPicker from "./GoogleFontPicker.tsx";
import "./document-fonts.css";

export default function DocumentFonts({
  draft,
  onChange,
}: {
  draft: ResumeDraft;
  onChange: (family: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const families = useMemo(
    () =>
      documentFonts(draft.design.font, draft.children, draft.design.typography),
    [draft.design.font, draft.children, draft.design.typography],
  );
  const current = families[0];
  const specimen = (family: string) => (
    <span style={{ fontFamily: resumeCssFont(family) }}>Aa</span>
  );
  return (
    <div className="document-font-summary">
      <FontInventoryRow
        family={current.family}
        specimen={specimen(current.family)}
        detail={
          "Default · " +
          families.length +
          (families.length === 1 ? " family" : " families") +
          " in use"
        }
        action={
          <ResponsiveActionDialog
            title="Manage fonts"
            open={open}
            onOpenChange={setOpen}
            trigger={
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="manage-fonts-button"
              >
                Manage fonts <ChevronRight size={14} aria-hidden />
              </Button>
            }
            footer={
              <Button type="button" size="sm" onClick={() => setOpen(false)}>
                Done
              </Button>
            }
          >
            <div className="document-fonts stack">
              <FontInventoryRow
                family={current.family}
                detail="Document default"
                specimen={specimen(current.family)}
                action={<Badge variant="secondary">In use</Badge>}
              />
              <GoogleFontPicker
                value={current.family}
                label="Google font"
                onChange={onChange}
              />
              <Collapsible className="document-font-assignments">
                <CollapsibleTrigger asChild>
                  <Button
                    variant="ghost"
                    type="button"
                    className="design-inner-trigger"
                  >
                    <span>Font assignments & licenses</span>
                    <ChevronDown size={16} aria-hidden />
                  </Button>
                </CollapsibleTrigger>
                <CollapsibleContent
                  animated
                  className="stack document-font-list"
                >
                  {families.map(({ family, source, documentDefault, uses }) => (
                    <div className="document-font-entry" key={family}>
                      <FontInventoryRow
                        family={family}
                        specimen={specimen(family)}
                        detail={
                          source +
                          (documentDefault ? " · Document default" : "")
                        }
                        action={<Badge variant="secondary">In use</Badge>}
                      />
                      {uses.length > 0 && (
                        <Collapsible>
                          <CollapsibleTrigger asChild>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="design-inner-trigger"
                            >
                              {uses.length}{" "}
                              {uses.every((u) => u.location.startsWith("Block"))
                                ? "block "
                                : ""}
                              {uses.length === 1 ? "assignment" : "assignments"}{" "}
                              <ChevronDown size={14} aria-hidden />
                            </Button>
                          </CollapsibleTrigger>
                          <CollapsibleContent animated>
                            <ul>
                              {uses.map(({ id, location, label, hidden }) => (
                                <li key={id + ":" + location}>
                                  <span>{label}</span>{" "}
                                  <small className="muted">
                                    · {location}
                                    {hidden ? " · Not rendered" : ""}
                                  </small>
                                </li>
                              ))}
                            </ul>
                          </CollapsibleContent>
                        </Collapsible>
                      )}
                    </div>
                  ))}
                </CollapsibleContent>
              </Collapsible>
            </div>
          </ResponsiveActionDialog>
        }
      />
    </div>
  );
}
