## Parent PRD

`Markit.md`

## What to build

The thinnest possible path from the extension to an AI agent, with nothing in
between. No panel, no page script, no drawing.

The extension activates, starts a local server on port 7332, and registers
itself with the AI agents the user actually runs — Antigravity's built-in agent
panel and Claude Code in the terminal. It exposes a single MCP tool,
`get_marks`, which returns a fixed placeholder string.

Success is the user typing "check markit" to Antigravity's agent and the agent
answering with the placeholder.

This slice exists to retire the highest risk in the project. The previous build
(see PRD §29 AD1, AD6) wrote `.mcp.json` and `.gemini/settings.json` — neither
of which Antigravity's IDE agent reads. Antigravity reads
`.agents/mcp_config.json` (workspace) or `~/.gemini/config/mcp_config.json`
(global), and requires the key `serverUrl`; its docs state that `url` and
`httpUrl` are explicitly unsupported. The result was silent failure: the tool
was never registered, so the agent never called it, and nothing reported the
problem.

Nothing else in the project is worth building until this is proven.

## Acceptance criteria

- [x] Extension activates on project open without errors
- [x] Local server listens on 127.0.0.1:7332 and is reachable
- [x] `.agents/mcp_config.json` is written with the `serverUrl` key for Antigravity
- [x] `.mcp.json` is written in Claude Code's format for the terminal agent
- [x] Both files are written idempotently and never clobber existing user entries
- [x] Antigravity's agent panel lists `markit` as an available MCP server
- [x] Asking Antigravity's agent "check markit" returns the placeholder text
- [ ] Asking Claude Code in the terminal returns the same placeholder text
- [ ] If the port is already taken, the user sees a clear error rather than silence
- [x] Status bar shows whether Markit's server is running

## Open question this slice answers

RESOLVED: Antigravity's `serverUrl` speaks **Streamable HTTP**. Verified by
reaching `get_marks` from Antigravity's agent panel. No stdio fallback is
needed, and later slices can serve live data straight from extension memory
rather than bridging through a file.

## Delivery note

Shipped as an installable `.vsix` rather than an F5 development host, matching
how SpotMark was used. `.vscodeignore` keeps the package to the bundled output
only (158 KB).

## Blocked by

None - can start immediately.

## User stories addressed

From the parent PRD:

- FR14 - agent compatibility (context consumable by external agents)
- §19 - CLI compatibility
- §29 AD1 - context reaches the agent over MCP
- §29 AD6 - zero-setup agent pairing
