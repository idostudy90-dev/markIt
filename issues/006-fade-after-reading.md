## Parent PRD

`Markit.md`

## What to build

Two halves of the same problem: knowing whether the agent has seen your marks.

**Fading.** When an agent reads a mark, it goes pale in the page and its chip
dims in the panel. It stays there — the user asked for this explicitly, and PRD
§16 asks for it too, because corrections are the normal case: "no, a bit lower"
needs the reference still on screen.

**The unread guard.** MCP tools are pulled, not pushed. If the agent never
calls `get_marks`, the user's scribble is ignored and *nothing says so* — the
answer just comes back as though they had drawn nothing. This is the failure
mode the user knowingly accepted when choosing automatic handoff over pasting,
so it must be made visible rather than left silent:

- the panel pill shows unread vs read counts
- the status bar shows the unread count
- marks left unread for 90 seconds raise one warning, offering the `@markit`
  nudge — once per batch, never nagging

## The trap this slice must not fall into

The previous build marked annotations "used" the instant an agent read them and
then refused to hand them over again. Agents commonly call a tool twice in one
turn; the second call returned nothing, and the agent concluded the user had
drawn nothing. Fading is a VISUAL state only. Read marks are always returned,
labelled as already-seen so a follow-up reads as a follow-up.

## Acceptance criteria

- [ ] Reading marks sets a read timestamp; drawing a new one does not clear it
- [ ] Read marks render pale in the page but stay visible
- [ ] Read marks are STILL returned by `get_marks` on every later call
- [ ] Read marks are labelled as already-seen in the agent-facing text
- [ ] Panel chips dim once read
- [ ] Panel pill shows how many marks are unread
- [ ] Status bar shows the unread count
- [ ] Marks unread for 90s raise exactly one warning, not a repeating one
- [ ] The warning names the `@markit` escape hatch
- [ ] Drawing a new mark after a read re-arms the warning

## Blocked by

- Blocked by `issues/005-several-marks.md` (done)

## User stories addressed

From the parent PRD:

- §16 - annotation lifecycle (created -> active -> referenced -> consumed)
- §29 AD3 - trigger is an invisible rule with an escape hatch, and a missed
  call must not fail silently
- §29 AD4 - annotations fade after being read rather than vanishing
