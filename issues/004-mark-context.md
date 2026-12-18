## Parent PRD

`Markit.md`

## What to build

The slice that turns a mark from a rectangle into a piece of information.

Today `get_marks` reports "x=340 y=260 w=120 h=80" and the agent has to guess
what lives there. After this slice it reports what the mark is actually sitting
on: the element it covers, the container holding it, the flex or grid layout
that governs that spot, and what sits nearby with real distances.

Extraction runs inside the page — `markit.js` is the only part of Markit that
can read the DOM — at the moment the mark is drawn.

## Why the governing layout gets its own heading

The element enclosing a mark is very often `display: block` and says nothing
useful about how to place something there. The layout the agent must actually
write code against usually lives further up the tree. Markit walks up to the
nearest flex or grid ancestor and reports it separately (PRD §29 AD8).

Without this, PRD §18 — the argument that coordinates mean *where the user
pointed*, not *write `left: 340px`* — has nothing to stand on. The agent needs
somewhere to put the change instead.

## Known traps from the previous build

The previous implementation called extraction once per mark, and each call
walked every element on the page calling `getBoundingClientRect` and
`getComputedStyle`. Five marks meant five full-page reflow storms, against a
PRD asking for sub-100ms response. This slice walks once and reuses the result.

It also read `textContent` for element labels, which returns all descendant
text — so a container's "text" was the entire section beneath it. Own text
nodes only.

## Acceptance criteria

- [ ] The mark reports the innermost element that contains it
- [ ] The mark reports the nearest flex/grid ancestor, separately and labelled
- [ ] Layout facts are reported: display, gap, grid columns, flex direction
- [ ] Elements under the mark are listed, innermost first
- [ ] Nearby elements are listed with distance in px and a plain-language relationship
- [ ] Element labels use own text only, never the whole subtree
- [ ] Framework-generated class hashes are filtered out of selectors
- [ ] `data-testid` and `id` are surfaced when present, as source-locating hints
- [ ] Extraction walks the page once regardless of mark count
- [ ] Extraction completes in under 100ms on a page of ~2000 elements
- [ ] Markit's own overlay never appears in its own output
- [ ] If extraction fails, the mark still reports its geometry rather than nothing

## Blocked by

- Blocked by `issues/003-draw-one-mark.md` (done)

## User stories addressed

From the parent PRD:

- FR5 - DOM context extraction
- FR6 - layout context
- §11 - context extraction (geometry, DOM, layout, relationships)
- §13 - context builder
- §18 - responsive design context
- §29 AD8 - governing layout reported separately
