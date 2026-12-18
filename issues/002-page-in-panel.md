## Parent PRD

`Markit.md`

## What to build

The preview panel, and the first real connection to the user's own page.

A command opens a Markit panel inside the editor — no separate browser window
(PRD §24 is amended here: the "Markit-controlled Chrome window" was rejected by
the user; the preview lives in the IDE). The panel holds a URL bar and an
iframe showing the user's dev server.

Because the iframe is cross-origin, the panel cannot read the page. The user
therefore pastes one line into their dev page:

    <script src="http://127.0.0.1:7332/markit.js"></script>

The extension serves that file. Once loaded, it announces itself to the panel
over `postMessage` with the page's route, full URL and viewport size. The panel
forwards that to the extension host.

`get_marks` then stops returning a placeholder and reports real facts about the
live page.

There is still no drawing — that is slice 3.

## Why the script tag

The alternative was CDP against a real Chrome, which the previous build chose
(PRD §29 AD2) and which forced a second browser window. The user ruled that
out. A cross-origin iframe cannot expose DOM, computed styles or bounds, so the
only remaining route to the DOM requirements (FR5, FR6) is code running inside
the page itself. One script tag is the cheapest form of that.

## Also ships

A small demo page served at `/demo`, so slices 3-7 can be developed and
verified without the user's dev server running.

## Acceptance criteria

- [x] `Markit: Open Preview` opens a panel inside the editor, not a new window
- [x] Panel has a URL bar, defaulting to the `markit.devServerUrl` setting
- [x] The user's site loads in the panel's iframe
- [x] `http://127.0.0.1:7332/markit.js` serves the page script
- [x] `Markit: Copy Setup Snippet` puts the script tag on the clipboard
- [x] With the tag present, the panel shows "connected" within ~2s of page load
- [x] Without the tag, the panel says so and offers the snippet, rather than failing silently
- [ ] `get_marks` returns the live route, URL and viewport instead of the placeholder
- [ ] Connection survives the page reloading (dev server hot reload)
- [ ] Navigating within the site updates the reported route
- [ ] A dev server that refuses to be embedded produces a clear explanation, not a blank panel

## Blocked by

- Blocked by `issues/001-agent-handshake.md` (done)

## User stories addressed

From the parent PRD:

- FR1 - live webpage attachment
- FR8 - persistent project/session context
- §7 steps 2-3 - open live preview, establish project context

## Outcome

Verified working against the bundled demo page. Not yet exercised against the
user's own dev server, and the remaining unchecked criteria depend on that.

### Bug found and fixed in this slice

The panel armed its detection timer on the iframe's `load` event, which fires
*after* the page script has already announced itself. The handler reset the
connection to "waiting" and started a countdown nothing would ever answer, so a
working connection always reported as broken within 2.5s.

Replaced with a probe: on load the panel pings into the page and waits for a
reply, rather than assuming silence. Covered by a regression test that fails
against the old logic (`panel-race-test`).

The lesson generalises — the server, page script and registration were each
tested in isolation and all passed, while the bug sat in the one piece with no
test at all.

## Amendment — Markit serves the project itself

Testing exposed a case the slice had not accounted for: a project that is a
folder with one HTML file and one stylesheet, no build step and no dev server.

Such a user has nothing for the panel to point at, because the panel can only
display an address while their site is a file on disk. The slice as written
would have required them to install a dev server, paste a script tag, and
remember to remove it later — a great deal of ceremony for a two-file site, and
all of it jargon to someone who does not write code.

Markit now serves the project folder under `/site` and injects `markit.js` into
the HTML on the way out. `Markit: Open My Site` is the whole setup. Files on
disk are never modified.

Projects with their own dev server keep the script-tag route unchanged; this is
an additional path, not a replacement.

Path containment is enforced by `resolveWithin` and covered by a test that
walks twelve traversal attempts, including Windows separators, encoded dots and
drive-absolute paths. None escape the served folder.

- [x] Verified against the user's own static project
