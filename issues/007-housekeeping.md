## Parent PRD

`Markit.md`

## What to build

The three things missing once marks accumulate.

**Remove one.** Clicking a mark's chip in the panel deletes that mark. The chip
is the handle rather than a badge drawn on the page: draw mode owns the
pointer inside the page, so an in-page delete control would either fight it or
require a third interaction mode for a rarely-used action.

**Clear all.** A button in the toolbar and a command in the palette.

**Route scoping.** A mark belongs to the page it was drawn on. Navigating
elsewhere hides it rather than deleting it, and coming back brings it
straight back. `get_marks` already filters by route (slice 3); this slice
makes the rendering and the chips agree with it, so what the user sees matches
what the agent is told.

## Why hidden and not deleted

An accidental click on a link would otherwise destroy work the user cannot get
back — the mark is a hand-drawn shape, not something they can retype. PRD §29
AD5 settled this: per-route, hidden elsewhere, never discarded.

## Acceptance criteria

- [ ] Clicking a chip removes that mark from the page and from the agent's view
- [ ] A Clear button removes every mark on the current route
- [ ] `Markit: Clear All Marks` does the same from the command palette
- [ ] Clearing does not touch marks belonging to other routes
- [ ] Navigating to another route hides marks rather than deleting them
- [ ] Returning to the original route brings its marks back, read state intact
- [ ] Chips show only the marks for the route currently displayed
- [ ] Removing a mark does not renumber or recolour the others
- [ ] The unread warning stands down when the last unread mark is removed

## Blocked by

- Blocked by `issues/006-fade-after-reading.md` (done)

## User stories addressed

From the parent PRD:

- §16 - annotation lifecycle; the user can keep, edit or delete
- §20 - minimal frontend controls (select, annotate, delete, clear)
- §29 AD5 - annotations are per-route, hidden rather than deleted elsewhere
