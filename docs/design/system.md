# Editor design system

The approved [editor](review.md) and [dark study](round-two.md) set the structure. The [Taste Skill workspace guide](https://github.com/Leonxlnx/taste-skill/tree/main/skills/taste-skill/subskills/workspace) informs selection, scope and keyboard behavior.

## Hierarchy

Keep the working draft visible. Place navigation on the quiet surface, editing on the brightest workspace surface and the paper on a recessed stage. The paper retains its authored colors in either theme. Use the same sample contents across templates so the choice shows typography and layout.

Use Instrument Sans at 15px for controls, 16px for editable content and tabs, 17px for section names and 14px for supporting labels. Weights 470–530 carry content, 600–650 mark actions and headings. Use the 4px spacing scale with 8px within groups, 16px between fields and 24px around a pane.

## Surfaces and state

Use the semantic properties in web/app.css. Ink carries content, quiet carries metadata, accent identifies action and selection, tint connects selected items to the page and danger marks destructive actions. Reserve full borders for controls or a selected sample. Separate collapsed sections with a single hairline. Give the active section a tinted title and the selected field a visible focus edge. Keep a visible keyboard outline independent of hover. Use 8px control corners and 16px dialogs.

## Responsive behavior

Collapse navigation at 1170px. Through 760px show edit or preview with a persistent draft name. Wrap long values, stack action groups and allow each pane to scroll vertically. Zoomed paper can pan. Preserve 44px touch targets on phones. Close overlays with Escape and return focus. Move tab and navigation indicators with selection, ease surface changes over 180ms and suppress movement under reduced motion.

## Review

Use fictional data in an isolated loopback workspace. Check the smallest phone, both sides of the two layout boundaries and a wide desktop. Include dark mode, long names, empty searches, review dialogs, keyboard navigation and reduced motion. Inspect the paper separately from application controls.
