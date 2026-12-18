## Parent PRD

`Markit.md`

## What to build

The pen. The first slice where Markit does the thing it exists to do.

A Draw toggle appears in the panel toolbar. With it on, the user scribbles
loosely over their page; on release the stroke is simplified, smoothed and
closed into a clean shape. The mark lives inside the page (not on a canvas over
it), so it is positioned in document coordinates and scrolls with the content
it points at.

The mark's geometry — its outline, tight bounding box, centre, and the viewport
it was drawn in — travels page -> panel -> extension host. `get_marks` reports
it instead of "no marks yet".

Scope is deliberately one mark: drawing again replaces it. Colours and multiple
simultaneous marks are slice 5.

## Design decisions already settled

- Freeform scribble, not a drag-rectangle. A box is always upright and
  swallows neighbours the user did not mean, which then get reported to the
  agent as context (PRD §29 AD7).
- The pen lives inside the page rather than on a layer over the iframe. This
  removes the two rough edges SpotMark's own spec listed as unsolved: scroll
  desync and devicePixelRatio drift. Coordinates are page coordinates from
  birth, so there is no mapping to get wrong.

## Acceptance criteria

- [ ] A Draw toggle in the toolbar turns drawing on and off
- [ ] With draw off, the page behaves normally — links, scrolling, buttons
- [ ] With draw on, dragging across the page leaves a visible stroke
- [ ] On release the stroke smooths and closes into a clean shape
- [ ] The mark stays attached to the content when the page is scrolled
- [ ] Drawing a second mark replaces the first
- [ ] `get_marks` reports the mark's position, size and centre
- [ ] The agent, asked "what did I mark?", describes the correct region
- [ ] A stray click without dragging does not create a mark
- [ ] The mark survives the page being reloaded

## Blocked by

- Blocked by `issues/002-page-in-panel.md` (done)

## User stories addressed

From the parent PRD:

- FR2 - annotation creation (freeform pen, auto-closed and smoothed)
- FR3 - annotation identification (id, geometry, timestamp, route)
- FR4 - geometry extraction (x, y, width, height, centre, viewport)
- §8, §9 - the user creates an annotation; annotation data
- §29 AD7 - pen, not rectangle
