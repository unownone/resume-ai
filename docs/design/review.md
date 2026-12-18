# First design review · awaiting feedback

These are static proposals with fictional data. The screens follow the same private variation through three surfaces. The page is a visual study. Its fit indicator illustrates the intended state, pending measurement by the engine.

## Desktop

![Folder index, editable experience block and A4 page side by side](editor.png)

The left column identifies the folder, selected variation and sharing state. The middle column keeps the current field next to the effect on the page. The paper owns the largest area. Collapse navigation before shrinking the page. On narrow screens, switch between content and preview while keeping the selection and scroll position.

- **Start** with a folder, choose a template using the same content in each thumbnail, then enter details or pick facts. New variation copies a named draft into an independent branch. Rename, compare, move and remove live in its menu.
- **Edit** by opening a section or selecting the corresponding text on the page. Drag the six-dot grip to an insertion line. Keep the page still until drop. Offer Move up and Move down in the same menu, keyboard pickup, arrows, Escape to cancel, return focus, announce the new position and allow undo.
- **Design** shows a template, page size, pinned Google Fonts, size and spacing controls. The selected block can inherit, override or reset individual values. Copy a section with its style, inspect unsupported LaTeX before import and save as a reusable template.
- **Check fit** by page and block. When a line spills, show where it moved and offer spacing changes with a before/after view. Never silently shrink typography or cut content. Zoom changes viewing scale only.
- **Save a fact** opens a private confirmation with selected text, source, tags and any existing match. Inserting a fact copies text with provenance. Correcting the source suggests updates without rewriting existing variations.
- **Publish** opens an audience review showing the exact revision, named path and visible fields. Confirm separately. Later edits remain private until republished. Show the current public revision, copy link, change path and unpublish together.

## Mobile and MCP

![Mobile folder list, mobile text edit with keyboard, interactive MCP draft preview](companion.png)

On a phone, use separate list, edit and preview screens. Preserve the folder filter and focus on return. Give quick edits explicit Save and Cancel above the keyboard. Support folders, variations, facts, links, exports and account controls. Keep complex template authoring on desktop. Provide 44 px touch targets, visible focus and a text reading view alongside scaled pages.

The MCP component shows revision, audience, paper size, page count and zoom. Open editor resolves the same draft after sign-in. Render a page image when the host cannot embed components. Text-only hosts get page counts, fit warnings and a private authenticated route. A preview never grants public access.

When an agent saves while someone is typing, keep local text and offer a comparison with the new revision. Show failed saves with Retry. An empty folder offers template selection. After deleting the last variation, return focus to New draft.

## Review decisions

1. Keep the three-column desktop layout or hide the folder list while editing?
2. Should mobile also support moving sections with buttons?
3. Should the embedded MCP preview include a change comparison alongside the page?

Wait for feedback before implementation. The next review should exercise dragging, keyboard return, simultaneous edits, overflow and sharing consent in a working prototype.

## Design basis

The [Taste Skill documentation](https://www.tasteskill.dev/docs) returned HTTP 403 from this environment. I used the [official skill and workspace guide](https://github.com/Leonxlnx/taste-skill/tree/bada7b7/skills/taste-skill) directly. Its dashboard selector proposed a directory layout with persistent selection and separate phone views. The mockups use [Instrument Sans](https://fonts.google.com/specimen/Instrument+Sans). These are raster proofs, with no font files or live controls included.

The editable mockup source is [proofs.py](proofs.py), a standalone illustration script. To regenerate the PNGs, install Pillow, set the environment variable `INSTRUMENT_SANS` to the absolute path of the [Google Fonts variable TTF](https://github.com/google/fonts/tree/main/ofl/instrumentsans), then run `python proofs.py`. The script writes both proofs next to itself.
