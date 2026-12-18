# Changelog

## 1.5.1

- **Asks before touching your project.** Markit no longer writes agent config
  on its own; the first time you open it in a project it asks, once.
- Runs only in trusted workspaces.
- Third-party licence notices included.

## 1.5.0

- **One-click start.** A pen button in the editor's top-right toolbar opens
  Markit whenever an HTML file is open.
- **Shortcut: Ctrl+Alt+M** (Cmd+Alt+M on Mac). Opens Markit if it isn't open;
  with the panel open, switches Mark on and off — even while your page has
  focus. **Esc** puts the pen down.
- Marks stay pinned to the element you drew around when the window resizes.
- Pen cursor drawn by the page itself, so it never falls back to a crosshair.
- Live reload for *Open My Site*; stylesheet edits apply without a reload.
- Tray open by default; larger type; chevron icons; toolbar spacing fixed.

## 1.3.0

- **Pen cursor.** Draw mode now shows a pen nib (Material Symbols *ink_pen*)
  instead of a crosshair. The nib is tinted with the colour your next mark will
  get, and the stroke starts exactly at its tip.
- **Mark button** uses the *screenshot_region* icon from the design.
- **Safer local server.** Requests not addressed to `127.0.0.1` / `localhost`
  are refused (DNS-rebinding guard), and dotfiles such as `.env` or `.git` are
  never served from your project folder.
- Marketplace listing: icon, README, keywords, licence.

## 1.2.0

- Toolbar and mark tray redesigned to match the Figma file.
- Read / unread state on every mark chip.

## 1.1.1

- Page picker for folders without a root `index.html`.

## 1.1.0

- First public build: draw on the live page, agent reads marks over MCP.
