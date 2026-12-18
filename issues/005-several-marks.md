## Parent PRD

`Markit.md`

## What to build

Several marks at once, each in its own colour, so the user can cross-reference
them in a single sentence:

> "Add a card in red, align it with yellow, and match green's width."

Colours are assigned in order — red, yellow, green, blue, purple, then cycling
— and are an identity label, not a category. Red does not mean "delete" or
"target"; it means "the red one". Meaning comes from the user's sentence, which
is the point: three spatial references travel in one instruction.

Drawing no longer replaces the previous mark. The panel shows a chip per mark
so the user can tell at a glance which colour is which without hunting the
page.

## Also in this slice

Marks are re-measured when the page reloads. Marks already survive a reload
(slice 3 restores them from the extension host), but their captured context
does not survive the page *changing* — and the normal workflow is precisely
that the agent edits code and the page hot-reloads underneath the marks. Stale
context is worse than none: it describes a layout that no longer exists.

Re-extraction runs once for the whole set, reusing the single page walk from
slice 4.

## Acceptance criteria

- [ ] A second scribble adds a mark rather than replacing the first
- [ ] Each new mark takes the next colour in order
- [ ] Colours cycle after the fifth mark rather than running out
- [ ] Every mark keeps a stable id across reloads
- [ ] The panel shows a chip per mark in its colour
- [ ] `get_marks` reports every mark on the current route, each labelled by colour
- [ ] The agent-facing text tells the agent the user may refer to marks by colour
- [ ] Marks are re-measured after the page reloads, so context is never stale
- [ ] Re-measuring walks the page once for the whole set, not once per mark
- [ ] Asked to "align red with yellow", the agent can tell the two apart

## Blocked by

- Blocked by `issues/004-mark-context.md` (done)

## User stories addressed

From the parent PRD:

- FR10 - multiple simultaneous annotations
- FR11 - colour differentiation
- FR12 - annotation references the agent can distinguish
- §10 - colour-coded annotations
- §15 - multiple annotations in one instruction
- §17 - dynamic context refresh
