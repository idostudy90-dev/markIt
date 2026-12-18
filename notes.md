# Markit — working notes

Read this first when picking the project back up. `CASE-STUDY.md` is the full
story; this is the state of play.

**Current version: 1.3.0** — packaged as `markit-1.3.0.vsix` in the repo root.

---

## What this version does

### Getting a page on screen

| Command | Use when |
|---|---|
| **Markit: Open My Site** | Plain HTML/CSS folder, no dev server. Markit serves the folder and injects its own script — nothing to set up, nothing to paste. |
| **Markit: Open Preview (dev server)** | You run React / Next / Vite yourself. Point it at your URL and paste the line from **Copy Setup Snippet** into the page. |
| **Markit: Open Demo Page** | Trying it out without a project of your own. |

If the folder has no `index.html` at its root, Markit lists every page it finds
up to three folders down and you click one. This is what two versions kept side
by side look like, and it was broken until 1.1.1.

### Drawing

Click **Mark** (blue → turns red — the page stops taking clicks), scribble a
loop around what you mean, click **Mark** again to stop.

Freeform, not a rectangle, so circling one card in a row does not swallow its
neighbours. The stroke is smoothed and closed on release; a stray click under
12px of travel is discarded.

### Talking to the agent

Type normally — *"add a card here"*, *"make this wider"*, *"put it in red,
aligned with yellow"*.

Up to five marks at once, coloured red → yellow → green → blue → purple in
order. Colour is a **name**, not a category: it exists so one sentence can point
at three different places.

What the agent receives is not just coordinates — it is the element you circled,
the grid or flex layout that actually governs placement, the neighbours with
distances and directions, and the viewport.

### Knowing it worked

The agent can always decline to look, so this part matters:

- **Solid dot** on a chip = unread · **hollow dot** = the agent has taken it in
- The status text on the right says **"2 Unread"** (amber) or **"3 Read"** (green)
- **30 seconds** unread raises a warning

Start a message with **`@markit`** to force the check.

### Housekeeping

- **Clear** opens the mark tray: one chip per mark (Red, Yel, Gre…). The ✕ on
  a chip deletes that mark, **clear all** removes every mark on this page, the
  arrow on the left closes the tray
- Navigate away and marks hide, come back and they return — hidden, never
  deleted, because a hand-drawn shape cannot be retyped
- When the agent edits code and the page reloads, marks survive **and
  re-measure** against the new layout

### Agents

Antigravity's panel and Claude Code in the terminal, both connected at once.
Claude Code needs no setup — Markit writes `.mcp.json`; run `claude` from the
folder and approve it once.

---

### Look (1.2.0)

The toolbar follows the Figma file *my-final-portfolio*, frames `515:1378`
(the bar) and `172:367` (the tray). Icons live in `media/icons/`. The Go and
separate Reload buttons are gone: press Enter in the address, or click the
refresh arrow inside it. The editor tab shows the Markit pen.

## Known limits

- **No screenshots.** The agent gets a text description, not a picture. Capturing
  a real image needs an outside-controlled browser, which was ruled out.
- **Nothing forces the agent to call.** MCP is pull-based. The rule file and
  tool description make it likely; the three unread signals make a miss visible.
- **Root-absolute asset paths break.** A nested page linking `/style.css` will
  load unstyled, because Markit serves your folder under `/site/`. Relative
  paths (`style.css`, `./assets/…`) are fine. A `<base>` tag in the injection
  would fix it — not built yet.
- **Untested at scale.** Fast on a simulated 2,000-element page, but simulated
  measurement is far cheaper than a real browser's. A guard reports any
  extraction over 100ms.
- **Chrome-family layout only**, since the panel uses the editor's engine.

---

## Installing a new build

Uninstall the old `.vsix`, install the new one, then **quit every editor
window** — not just the one. A stale extension host keeps running and holds port
7332, so the old build carries on serving and the panel looks alive while being
several versions behind. `/health` reports the running version if in doubt.

---

## Open

The hypothesis is still untested. The build works; nobody has measured whether
it does the thing it exists to do:

- **Words per instruction** — forty down to eight?
- **Iterations per change** — four rounds down to two?
- **First-attempt accuracy** — does it land in the right place first time?

Next obvious pieces of work, in rough order:

1. Run the hypothesis on a real task and write down the numbers.
2. `<base>` tag in the injection, so nested sites with absolute paths render.
3. Gesture vocabulary (arrow, strikethrough) — deliberately deferred, still is.
