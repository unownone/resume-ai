import { useMemo } from "react";
import { documentFonts } from "./document-fonts.ts";
import type { ResumeDraft } from "../packages/domain/types.ts";
import "./document-fonts.css";

export default function DocumentFonts({ draft }: { draft: ResumeDraft }) {
  const families = useMemo(() => documentFonts(draft.design.font, draft.children), [draft.design.font, draft.children]);
  return <details className="snippet document-fonts">
    <summary>Fonts in this resume <span className="muted">· {families.length}</span></summary>
    <p className="muted">These font assignments are part of the draft. Use Save draft to keep changes in your account.</p>
    <ul>
      {families.map(({ family, source, documentDefault, uses }) => <li key={family}>
        <div className="row wrap">
          <strong>{family}</strong>
          <small className="muted">{source}{documentDefault ? " · Document default" : ""}</small>
        </div>
        {uses.length > 0 && <details>
          <summary>{uses.length} block {uses.length === 1 ? "assignment" : "assignments"}</summary>
          <ul>{uses.map(({ id, location, label, hidden }) => <li key={id + ":" + location}>
            <span>{label}</span> <small className="muted">· {location}{hidden ? " · Not rendered" : ""}</small>
          </li>)}</ul>
        </details>}
      </li>)}
    </ul>
  </details>;
}
