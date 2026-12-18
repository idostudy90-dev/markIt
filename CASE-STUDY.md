# Markit

**Draw on your live page. Your AI coding agent understands where you pointed.**

A case study: what it does, how it works, how it was built, and what broke along
the way.

---

## Part 1 — The problem, in one picture

You are looking at your website. You want a button moved. You know exactly where
it should go — you can see the spot.

But your AI agent cannot see your screen. So you type:

> "Move the button slightly below the card, aligned with the left edge of the
> section, and keep the same spacing. Make sure it stays responsive."

Forty words to describe something you could point at in half a second. The agent
guesses. It gets it slightly wrong. You explain again.

**Markit lets you circle the spot instead.** You scribble on your page, then
type four words:

> "add a button here"

The agent receives your instruction *plus* everything about where you circled —
which element is there, what layout governs it, what sits nearby and how far.

That is the entire product. Everything below is in service of that one sentence.

---

## Part 2 — How it works

### The obstacle everything else follows from

The preview lives inside your editor, in a panel. That panel shows your website
through an **iframe** — a window-within-a-window.

Browsers enforce a hard security rule here: **the panel is not allowed to look
inside that window.** It can display your site but cannot read it. It cannot see
that there is a button at that spot, or that things are spaced 32px apart.

This single restriction shaped every other decision.

There are only two ways around it:

1. **Drive a real browser from outside** using a debugging protocol. Full access
   to everything — but it means a second browser window opening on your desktop.
2. **Put a piece of Markit inside the page itself**, where it is allowed to look
   around. Costs one line in your project.

Markit takes route 2. Route 1 was built first, in an earlier attempt, and
abandoned — see Part 5.

### The four pieces

```
   ANTIGRAVITY (your editor)
   ┌──────────────────────────────────────────────┐
   │                                              │
   │   ┌────────────────────────────────────┐     │
   │   │  THE PANEL                         │     │
   │   │  toolbar: Draw · chips · Clear     │     │
   │   │  ┌──────────────────────────────┐  │     │
   │   │  │  iframe: YOUR PAGE           │  │     │
   │   │  │                              │  │     │
   │   │  │   + markit.js lives here ◄───┼──┼──┐  │
   │   │  │     · draws your scribbles   │  │  │  │
   │   │  │     · reads the DOM          │  │  │  │
   │   │  └──────────────────────────────┘  │  │  │
   │   └────────────────┬───────────────────┘  │  │
   │                    │ postMessage          │  │
   │   ┌────────────────▼───────────────────┐  │  │
   │   │  THE EXTENSION                     │  │  │
   │   │  · holds the authoritative marks   │  │  │
   │   │  · runs a small local server ──────┼──┘  │
   │   │    (serves markit.js + your files) │     │
   │   └────────────────┬───────────────────┘     │
   │                    │ MCP                     │
   │   ┌────────────────▼───────────────────┐     │
   │   │  YOUR AI AGENT                     │     │
   │   │  Antigravity's panel, or Claude    │     │
   │   │  Code in the terminal              │     │
   │   └────────────────────────────────────┘     │
   └──────────────────────────────────────────────┘
```

**The panel** — a tab inside your editor showing your site. It never tries to
read the iframe; it only relays messages.

**`markit.js`** — the half of Markit that runs *inside* your page. It owns the
pen, and it is the only part that can read the DOM. About 22KB.

**The extension** — holds the real list of marks and runs a small web server on
port 7332. That server does three jobs: serves `markit.js`, serves your project
folder, and answers the AI.

**Your agent** — connects over **MCP**, a standard plug system for AI tools.
Think of it as a USB port: register a tool once, and the AI can reach out and
grab things from it.

### The chain of custody

```
  you scribble
       │
       ▼
  markit.js measures the page at that spot
       │  (which element, what layout, what's nearby)
       ▼
  panel relays it up
       │
       ▼
  extension stores it  ── the authoritative copy
       │
       ▼
  agent calls get_marks
       │
       ▼
  agent receives text it can act on
```

The extension holds the truth, not the page. That is deliberate: when the agent
edits your code the page reloads and everything in it is destroyed. Because the
marks live outside, they come straight back.

### What the agent actually receives

Not JSON — a labelled text block, because it is cheaper in tokens and models
follow headed sections more reliably:

```
MARKIT — LIVE PAGE
==============================================

URL:      http://127.0.0.1:7332/site/
Route:    /site/
Viewport: 1200 x 800 (device pixel ratio 1)

1 mark on this page.

----------------------------------------------
A1 — RED

  Region: x=400 y=480 w=120 h=80
  Centre: x=460 y=520

  CONTAINER — innermost element enclosing the mark
    main > div.projects-grid > article.project-card:nth-child(2)
    box: x=376 y=440 w=312 h=200
    text: "Beta"

  GOVERNING LAYOUT — nearest flex/grid ancestor
    main > div.projects-grid
    layout: display=grid  gridTemplateColumns=repeat(3, 1fr)  gap=32px
    -> put the change inside this layout, not at an offset

  NEARBY
    ...article.project-card:nth-child(1)
      56px away, left of the mark

----------------------------------------------
HOW TO READ THIS

Coordinates say WHERE THE USER POINTED. They are not a request for
absolute positioning — do not turn them into `left`/`top` values.
```

That last paragraph is the most important text in the product. Without it the
agent's cheapest move is `left: 400px` — which looks right once and breaks the
moment the window is resized.

**GOVERNING LAYOUT** is the second most important. The element you circled is
often a plain block that says nothing about how things get positioned. The
layout that actually decides — the grid, the flex row — usually lives further up
the tree. Markit walks up to find it and reports it separately, because that is
where the agent has to put the change.

---

## Part 3 — The decisions, and why

Before any code, six questions were settled one at a time. Each had a real
alternative that stays tempting later, so the reasoning is kept.

### 1. One script tag, or coordinates only?

**Chosen: one script tag.**

Without it the agent gets `x=812 y=260` and nothing else — it has to guess which
element you meant, and you have to type a note describing it every time, which
defeats the entire premise. One line buys the DOM.

### 2. Draw on the glass, or in the page?

**Chosen: in the page.**

Drawing on a layer *over* the iframe means the mark is stuck to the panel. Scroll
and it floats away from what it was pointing at. Because the script tag already
put Markit inside the page, the pen could live there too — so marks are attached
to content and scroll with it, with no coordinate maths to get wrong.

### 3. Automatic, or paste?

**Chosen: automatic** — with the downside accepted openly.

The alternative was a text block copied to your clipboard that you paste into
chat. Bulletproof: no server, no config, nothing to fail. But you paste every
time.

Automatic is invisible and smooth *when it works*. The risk is that the AI simply
doesn't check, and **nothing says so** — the answer arrives as though you had
drawn nothing. That risk was accepted deliberately, which made making the failure
*visible* a hard requirement rather than a nicety.

### 4. Box, or scribble?

**Chosen: scribble.**

A dragged box is always upright, so circling one card in a row swallows its
neighbours — which then get reported to the agent as context, muddying the
message. A freeform loop hugs what you meant. It is smoothed and closed
automatically on release.

### 5. One mark, or several?

**Chosen: several, colour-coded.**

Each new scribble takes the next colour. That buys a sentence you cannot
otherwise say:

> "Add a card in **red**, align it with **yellow**, same width as **green**."

Three spatial references in one instruction. Colour is a *name*, not a category —
red does not mean "delete". Your sentence says what each one is for.

### 6. What happens after the agent reads a mark?

**Chosen: it fades but stays.**

Disappearing is cleaner but wrong: the agent's first attempt is often slightly
off, and "no, a bit lower" needs the reference still on screen. Fading is purely
visual — read marks are still handed over on every later call.

---

## Part 4 — How it was built

Seven **tracer bullets**: thin slices each cutting the whole way from scribble to
agent, rather than building one layer at a time. Every slice was something you
could actually try.

### Slice 1 — Agent handshake

No panel, no drawing. Just: does the AI see a tool Markit publishes?

This went first because it is where the previous attempt died. Alone it proved
Antigravity's connection format works, and settled a question guesswork could
not: whether the endpoint speaks modern Streamable HTTP or the legacy protocol.
It speaks Streamable HTTP. Everything after relies on that.

### Slice 2 — Your page in the panel

The panel, the iframe, and the script tag that lets Markit see inside.

**Testing changed the design.** A plain HTML-and-CSS folder has no dev server —
nothing for a panel to point at. The slice as written would have demanded
installing a dev server, pasting a tag, and remembering to remove it later: a
great deal of ceremony for a two-file site.

So Markit now **serves your folder itself** and injects its own script on the way
out. Your files on disk are never touched. For a static site the entire setup
became: open the folder, run one command.

### Slice 3 — Draw one mark

The pen. Scribble in, smooth closed shape out, geometry to the agent.

A 200-point wobbly circle simplifies to about 20 points while holding its shape
within 6 pixels. Strokes under 12 pixels of travel are discarded as stray clicks.

### Slice 4 — The mark understands what it is on

The slice that made it useful. Container, governing layout, elements underneath,
neighbours with distances and directions.

Before: a rectangle on a blank map. After: *"you circled the card that says Beta,
inside a 3-column grid with 32px gaps, 56px from the card on its left."*

### Slice 5 — Several marks, colour-coded

Red, yellow, green, blue, purple. Plus something not originally scoped: marks are
**re-measured when the page reloads**. Marks already survived a reload, but their
*understanding* of the page did not — and the normal workflow is precisely that
the agent edits code and the page reloads underneath them. Stale context is worse
than none, because the agent cannot tell.

### Slice 6 — Fade after reading, and proof it worked

Read marks go pale and dashed. Chips hollow out. The pill counts unread. And
marks left unread raise one warning naming the `@markit` escape hatch.

This is the answer to the risk accepted in decision 3: you no longer have to
wonder whether it worked.

### Slice 7 — Housekeeping

Click a chip to delete that mark. Clear for all. Marks are per-page: navigate
away and they hide, come back and they return. Hidden rather than deleted,
because an accidental click on a link must not destroy a hand-drawn shape you
cannot retype.

---

## Part 5 — Two earlier attempts, and why they failed

This was the third try. The first two failed in exactly opposite ways, and that
is the most useful thing in this document.

### Attempt 1 — SpotMark

Chose the simple path deliberately: iframe and canvas, **no DOM access, no
browser control, no sandbox fighting.** It worked and shipped as an installable
package.

But with no DOM access the agent got only a box and a note *you* had to type — so
you were back to describing things in words, which is the problem the product
exists to solve.

### Attempt 2 — Markit v1

The opposite trade. Drove a real Chrome over a debugging protocol: full DOM, full
layout, real screenshots. Genuinely good code, about 2,000 lines.

It failed for a reason that had nothing to do with any of that. It registered
itself with the AI in **two formats Antigravity does not read** — the docs are
explicit that the key it used is unsupported. So the tool was never there to call.
Nothing errored. Nothing warned. It simply did nothing.

It also opened a second browser window, which was unwanted.

### What the third attempt did differently

Neither trade-off was accepted. The in-IDE preview was kept *and* full DOM access
was kept, by putting Markit inside the page rather than choosing between them.

And the registration was proved first, in isolation, before anything was built on
top of it.

---

## Part 6 — Bugs worth knowing about

Seven bugs, each teaching something.

### The connection that killed itself

The panel marked itself connected when the page reported in — then the iframe's
`load` event fired, reset the connection to "waiting", and started a countdown
nothing would ever answer. It **always** reported failure, 2.5 seconds after
succeeding.

*Lesson:* the server, page script and registration were each tested in isolation
and all passed. The bug sat in the one piece with no test at all.

### The mark that vanished on second reading

The previous build marked annotations "used" on first read and refused to hand
them over again. Agents routinely call a tool twice in one turn — the second call
came back empty, so the agent concluded nothing had been drawn.

Now fading is *visual only*. Read marks are returned on every later call, labelled
as already-seen.

### The duplicate colour

Colours were assigned by counting. Delete yellow from red/yellow/green and the
next mark came out green too — two greens, and "align it with green" becomes
meaningless. That would have silently broken the entire point of slice 5.

Colours are now chosen by taking the first one *not currently in use*.

### The old version that would not die

Seven versions installed side by side. Installing a new one never removes the old,
and a **stale extension host kept running**, holding the port. The new version
could not start its server, so the old one kept serving happily — the panel looked
alive but was several versions behind.

Two bugs hid it. The health endpoint had a hardcoded version string that went
stale in slice 2 and lied through five releases — the one thing whose entire job
is answering "which build is running?". And "port in use" said nothing useful.

Both fixed: the version is stamped in at build time, and a port conflict now
names the culprit and tells you every window must be quit.

### The trigger that was only half built

The design called for **two** mechanisms: a tool description, and a rule written
into the project's instructions file repeating it. Only the first was built.

So the agent had the tool but nothing telling it *when* to reach for it. Asked to
"add an image" — a sentence with no "here" or "this" in it, while depending
entirely on a location — it never checked, and put the image somewhere else.

Fixed by writing the rule file, and by rewriting the description to cover
requests that name no location at all.

*Lesson:* the failure was not in code that ran wrong. It was in code that was
never written, because a design decision was half-implemented and nothing tested
for the absence.

### The folder that said it had no pages

Keeping two versions of a site side by side is ordinary: `v1/index.html` and
`v2/index.html`. That leaves the **root** with no HTML in it at all.

Markit found no `index.html`, so it fell back to listing the pages it could
offer — and the listing read the top folder only. It reported *"No HTML files
were found in this folder"* to someone staring at a folder full of them.

Then a second message piled on top. The listing page is built as a string and
handed straight out, so it was the one page Markit served **without injecting
its own script**. The panel probed, heard nothing, and raised *"Markit can't see
this page yet — add this line to your page"*: a script-tag error, about a page
that has no script tag to add, for the mundane fact that a folder has no index.

One cause, two alarming messages, neither describing it. The search now goes
three folders deep — skipping `node_modules` and friends, indexes first — and
the listing goes through the same injection path as every other page.

*Lesson:* the fallback was written for the case where an index is *missing*, and
tested against a folder with one file called the wrong thing. Nobody ran it
against the shape that actually produces it. A path that only executes when
something has already gone slightly wrong is exactly the path nobody exercises.

---

## Part 7 — Using it

### Setup

Install the `.vsix`, open your project folder, and run **Markit: Open My Site**.
That is all — Markit serves your folder and injects its own script.

If the folder has no `index.html` at its root — two versions kept side by side,
say — Markit lists every page it finds up to three folders down, and you click
the one you want.

If you run your own dev server (React, Next.js, Vite), use **Markit: Open
Preview** and paste the one line from **Markit: Copy Setup Snippet** into your
page instead. Remove it before publishing.

### Day to day

1. Click **Draw**. The button turns red — the page stops responding to clicks
   while it is armed.
2. Scribble around what you mean.
3. Click **Draw** again to turn it off.
4. Talk to your agent normally: *"add a card here"*.

Watch the chips. Solid means unread; hollow means the agent has taken it in.

### With Claude Code in a terminal

Already configured — Markit writes `.mcp.json` into your project. Run `claude`
from the same folder and approve the server the first time. `/mcp` lists it.

Antigravity and Claude Code can both be connected at once.

### When the agent ignores your mark

Start your message with `@markit`. Three things will already have told you: the
chip stayed solid, the pill still says unread, and after 30 seconds a warning
appears.

---

## Part 8 — What this honestly is not

**No screenshots.** The agent gets a rich text description, not a picture.
Capturing a real image requires controlling a browser from outside, which is the
second-window approach that was ruled out. Antigravity's own agent can open and
photograph pages by itself if it wants a look.

**The agent can still ignore you.** MCP is pull-based: the AI decides whether to
call. The rule file and description make it far more likely, but nothing makes it
certain. That was the accepted trade in decision 3. What exists instead is three
ways to notice within thirty seconds.

**Chrome-family layout only, in the panel.** The preview renders in the editor's
own browser engine.

**Untested at scale.** Extraction is linear and fast on a 2,000-element page in
simulation, but simulated measurements are far cheaper than a real browser's. A
built-in guard reports any extraction over 100ms.

---

## Part 9 — The question that decides everything

From the original brief, and still unanswered:

> **If users can annotate a live interface, and the system converts that into
> spatial, DOM and visual context, will they communicate frontend changes with
> significantly less explanation and fewer correction cycles?**

Everything here exists to test that. The honest measures are not "does the tool
work" but:

- **Words per instruction.** Forty down to eight?
- **Iterations per change.** Four rounds down to two?
- **First-attempt accuracy.** Does it land in the right place first time?

The build is finished. The hypothesis is not yet tested.

---

## Appendix — Facts

| | |
|---|---|
| Source | ~2,900 lines TypeScript, CSS, JS |
| Package | 180 KB |
| Runtime dependencies | 1 (the MCP protocol library) |
| Editor | Antigravity, or any VS Code fork |
| Agents | Antigravity's panel, Claude Code; anything speaking MCP |
| Port | 7332 (loopback only, never network-reachable) |

**Version history**

| Version | Brought |
|---|---|
| 0.2.0 | Agent handshake |
| 0.3.0 | Panel, page connection, folder serving |
| 0.4.0 | The pen |
| 0.5.0 | DOM and layout context |
| 0.6.0 | Several marks, colour-coded |
| 0.7.0 | Fade after reading, unread guard |
| 1.0.0 | Delete, clear, per-page marks |
| 1.0.1 | Real version reporting, port-conflict diagnosis |
| 1.1.0 | The missing half of the trigger |
| 1.1.1 | Finds pages in subfolders; no false script-tag error |
| 1.2.0 | Toolbar redesigned to the Figma frame: pen Mark button, gradient bar, mark tray, pen tab icon |

**Files**

```
src/
  extension.ts     wiring, commands, status, unread guard
  server.ts        local server: markit.js, your folder, the AI endpoint
  panel.ts         the webview panel
  agentConfig.ts   registers with agents; writes the rule file
  static.ts        serves your project folder
  types.ts         shared vocabulary
  version.ts       build-time version stamp
  page/
    main.ts        markit.js entry — runs inside your page
    overlay.ts     the pen and the drawing surface
    extract.ts     reads the DOM around a mark
    geometry.ts    smoothing and simplification
media/
  panel.html/css/js   the panel's interface
  demo.html           a page to test against
```
