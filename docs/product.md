# Product brief

A user has a general resume and wants a version aimed at a particular job. They can ask an agent to assemble a first draft from existing facts, move a section by hand, check page fit on their phone and share one version. No AI subscription is needed for the manual path.

## What is shared

| Object | Identity and behavior |
| --- | --- |
| Account | Firebase Google sign-in creates or resumes the same private workspace. Connected agents receive revocable access to it. |
| Folder | Named container for drafts. Create, rename, list and remove empty folders. Move drafts without changing their IDs. |
| Draft | One stable ID, one current revision, multiple clients. Autosave acknowledged changes. A second tab or agent observes the same revision. Never overwrite a pending edit silently. |
| Variation | A new named draft with its own ID and history. Record its source draft and revision. Start with the same content and design. Later edits stay independent unless the user chooses to copy them. |
| Fact | A private record for a role, story, skill, achievement, education, contact detail or longer writing sample. Keep sources, dates and tags. Offer to save selected draft text as a new fact or revise an existing one. |
| Publication | A named path to a frozen, sanitized revision. Show the exact public page before publishing. Replace, rename or revoke explicitly. Deleting a draft revokes its paths. |
| Artifact | A derived PDF, image or TeX export for one revision. Never load a PDF as the editable source. |

A fact inserted into two variants becomes editable text in each. Its private reference records which fact revision supplied it. If a fact changes, offer a diff per use. Deleting the fact removes the private reference and explains that previously copied text remains. Public output must omit references, unused facts, hidden sections, prompts and history.

## The document

Store separately versioned JSON for content and design. Give sections, entries and bullets stable IDs so a move preserves edits. Standard entries include employer, role, location, date range, links and bullet lists. Allow custom sections and typed fields with a fallback text rendering. Keep ordering explicit. Preserve content when changing templates, and flag unmapped fields before export.

Start with three curated template directions for review — a compact single column, an editorial serif, and a two-column layout with a defined reading order. Users can duplicate a template, author one from primitives, copy blocks between templates and save a private preset. Resolve page size, margins, columns, Google font faces, line height, spacing and alignment from template defaults through section and element overrides. A template revision stays pinned until upgraded. Support resetting an override without deleting content.

LaTeX import translates supported structures into these primitives. Report unsupported macros, dependencies and affected regions. Ask for mapping or preserve source separately. Never run arbitrary TeX. Export readable LaTeX with font and compiler requirements. PDF and preview share page geometry. Do not promise identical line breaks in third-party TeX engines.

## Review scenarios

1. Sign in, create a folder, select a template and add experience. Drag education above experience, undo, then repeat using the keyboard. Verify order and page count in the export.
2. Fork a variation via MCP. Pull only selected evidence from the knowledge base. Open that draft on mobile and correct a bullet. A stale agent write must return a conflict and preserve both edits for review.
3. Add a long story that crosses the page boundary. Show the affected block, the extra lines and choices to shorten, adjust spacing or accept another page. Never silently shrink text or remove evidence.
4. Publish the variation, edit the draft, and confirm the link still shows the approved version. Republish, then revoke. A signed-out visitor should no longer retrieve the snapshot.
5. Repeat creation, preview, editing, export and publishing without an agent. Repeat through MCP without the editor after account authorization.
