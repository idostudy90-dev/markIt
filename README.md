# Markit

**Draw on your live page. Your AI coding agent sees exactly where you pointed.**

Instead of typing *"the second card in the row under the hero, a bit to the
right of the button"*, circle it and say *"add a card here"*.

## How it works

1. Open an HTML file and click the **pen button** in the editor's top-right
   toolbar — or press **Ctrl+Alt+M** (**Cmd+Alt+M** on Mac). Using a dev
   server? Run **Markit: Open Preview** from the Command Palette instead.
2. Click **Mark** or press **Ctrl+Alt+M** again — the cursor becomes a pen.
   Loop around anything on the page. **Esc** puts the pen down.
3. Ask your agent in plain words: *"make this wider"*, *"put it in red, aligned
   with yellow"*.

Your agent receives more than coordinates: the element you circled, the
grid or flex layout that governs it, its neighbours and the viewport — so it
edits inside your existing layout rather than nudging pixels.

## Features

- **Freeform marks**, up to five at once, named by colour — red, yellow, green,
  blue, purple — so one sentence can point at several places.
- **Read receipts.** A solid dot means your agent hasn't looked yet; hollow
  means it has. The toolbar shows *"2 Unread"* or *"3 Read"*.
- **Survives reloads.** When the agent edits code and the page hot-reloads,
  marks come back and re-measure against the new layout.
- **Works with** Claude Code and Antigravity, both at once.

## Commands

| Command | Use when |
|---|---|
| Markit: Open My Site | A plain HTML/CSS folder. Markit serves it for you — nothing to set up. |
| Markit: Open Preview (dev server) | React, Next, Vite… Paste the line from *Copy Setup Snippet* into your page. |
| Markit: Open Demo Page | Try it without a project. |
| Markit: Clear All Marks | Remove every mark. |
| Markit: Re-register With AI Agents | Rewrite the agent config files. |

Tip: start a message with `@markit` to make your agent check your marks.

## Settings

| Setting | Default | |
|---|---|---|
| `markit.devServerUrl` | `http://localhost:3000` | Address shown by *Open Preview*. |
| `markit.port` | `7332` | Port for the page script and the MCP endpoint. |
| `markit.registerAgents` | `true` | Register Markit with your agents when a project opens. |

## What Markit writes to your project

The first time you open Markit in a project, it **asks** whether to connect
your AI agents. Only if you say yes does it add a `markit` entry to
`.mcp.json` and `.agents/mcp_config.json`, and a short marked block to
`CLAUDE.md` and `AGENTS.md` telling the agent to check your marks. Nothing
outside those entries is changed. Choose *Not for this project* and it never
asks there again; run **Markit: Re-register With AI Agents** to connect later.

Markit only runs in folders you've marked as trusted (VS Code's Workspace
Trust), because it serves your project's files and writes config into it.

## Privacy

Everything stays on your machine. Markit's server listens on `127.0.0.1` only,
answers only requests addressed to loopback, and never serves dotfiles such as
`.env`.

## Known limits

- The agent gets a text description of the page, not a screenshot.
- Root-absolute asset paths (`/style.css`) in nested pages load unstyled under
  *Open My Site*; relative paths work.
- Some dev servers refuse to be embedded (`X-Frame-Options`); the panel tells
  you when that happens.
