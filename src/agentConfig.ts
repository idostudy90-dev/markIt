/**
 * Tells the user's AI agents that Markit exists.
 *
 * This is the file the previous build got wrong, and it failed silently: the
 * server was running fine, but Antigravity was never told about it, so the
 * tool simply did not exist to be called.
 *
 * Each agent looks in a different place, in a different shape:
 *
 *   Antigravity IDE agent -> .agents/mcp_config.json   key: serverUrl
 *   Claude Code (terminal) -> .mcp.json                key: type + url
 *
 * Antigravity's docs are explicit that `url` and `httpUrl` are NOT accepted;
 * it reads `serverUrl` only. Writing Claude Code's shape into Antigravity's
 * file, or vice versa, produces no error anywhere — just a missing tool.
 */

import * as fs from 'node:fs/promises';
import * as path from 'node:path';

export interface RegisterResult {
  written: string[];
  errors: string[];
}

const BEGIN = '<!-- markit:begin -->';
const END = '<!-- markit:end -->';

/**
 * The project rule, and the second half of the trigger.
 *
 * Registering the tool is not enough: MCP is pull-based, so an agent that does
 * not think to call `get_marks` produces a confident answer that ignores the
 * user's mark entirely, with nothing anywhere saying so. The tool description
 * does most of the work, but it only gets read once the agent is already
 * considering tools. This rule sits in the file the agent reads first.
 *
 * The phrasing deliberately covers requests that contain no demonstrative at
 * all — "add an image", "put a button in the header" — because those are the
 * ones the description alone misses.
 */
const AGENT_RULE = `${BEGIN}
## Markit — the user can draw on their page

This project uses Markit. The user can scribble directly on their running page
to show you where they mean, and those marks are available to you through the
\`markit\` MCP server.

**Call \`get_marks\` BEFORE editing any file** whenever the request involves
where something goes on screen. That includes:

- demonstratives — "here", "this", "that", "there"
- colour references — "the red area", "align it with yellow"
- placement — "move it up", "next to", "make this wider", "centre it"
- **adding or positioning anything at all** — "add an image", "put a button in
  the header", "insert a card" — even with no demonstrative in the sentence.
  If the user has marked a spot, that is where they want it.

It returns immediately when nothing is drawn, so calling it speculatively costs
almost nothing. Calling it and finding nothing is far cheaper than putting the
element in the wrong place.

If the user starts a message with \`@markit\`, always call it.

The coordinates it returns mean *where the user pointed*. They are not a
request for absolute positioning — never translate them into \`left\`/\`top\`
values. Use the container and layout facts it reports and work inside the
page's existing layout.
${END}`;

/**
 * Adds (or refreshes) the Markit block in an agent instructions file.
 *
 * Marker-delimited and idempotent: everything outside the markers is left
 * exactly as the user wrote it, and re-running replaces only our block.
 */
async function writeInstructions(file: string): Promise<void> {
  let existing = '';
  try {
    existing = await fs.readFile(file, 'utf8');
  } catch {
    // No file yet — we create it.
  }

  const start = existing.indexOf(BEGIN);
  const end = existing.indexOf(END);

  if (start !== -1 && end !== -1) {
    const next = existing.slice(0, start) + AGENT_RULE + existing.slice(end + END.length);
    if (next === existing) return; // already current, do not touch the file
    await fs.writeFile(file, next, 'utf8');
    return;
  }

  const separator = existing.length && !existing.endsWith('\n\n') ? '\n\n' : '';
  await fs.writeFile(file, `${existing}${separator}${AGENT_RULE}\n`, 'utf8');
}

/** Where the MCP endpoint lives. Loopback only — never exposed to a network. */
export function endpointFor(port: number): string {
  return `http://127.0.0.1:${port}/mcp`;
}

/**
 * Reads a JSON config, or returns an empty object if it is missing or corrupt.
 * A broken file is replaced rather than repaired: we cannot merge into JSON we
 * cannot parse, and refusing to write would leave the user with a dead tool.
 */
async function readConfig(file: string): Promise<Record<string, unknown>> {
  try {
    const parsed = JSON.parse(await fs.readFile(file, 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/**
 * Merges our entry into an existing `mcpServers` map and writes it back.
 * Only the `markit` key is ever touched, so servers the user configured
 * themselves survive untouched.
 */
async function writeServerEntry(
  file: string,
  entry: Record<string, string>,
): Promise<void> {
  const config = await readConfig(file);

  const existing =
    config.mcpServers && typeof config.mcpServers === 'object' && !Array.isArray(config.mcpServers)
      ? (config.mcpServers as Record<string, unknown>)
      : {};

  config.mcpServers = { ...existing, markit: entry };

  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, `${JSON.stringify(config, null, 2)}\n`, 'utf8');
}

/**
 * Registers Markit with every agent we know about. Failures are collected
 * rather than thrown: one agent's config being unwritable (read-only file,
 * odd permissions) must not stop the others from being registered.
 */
export async function registerWithAgents(root: string, port: number): Promise<RegisterResult> {
  const url = endpointFor(port);
  const written: string[] = [];
  const errors: string[] = [];

  const targets: Array<[string, string, Record<string, string>]> = [
    // Antigravity's IDE agent. `serverUrl` is mandatory here.
    ['Antigravity', path.join(root, '.agents', 'mcp_config.json'), { serverUrl: url }],
    // Claude Code in the integrated terminal.
    ['Claude Code', path.join(root, '.mcp.json'), { type: 'http', url }],
  ];

  for (const [label, file, entry] of targets) {
    try {
      await writeServerEntry(file, entry);
      written.push(`${label} (${path.relative(root, file)})`);
    } catch (error) {
      errors.push(`${label}: ${(error as Error).message}`);
    }
  }

  // The second half of the trigger (PRD §29 AD3). Registering the tool only
  // makes it available; this is what makes an agent reach for it.
  for (const name of ['CLAUDE.md', 'AGENTS.md']) {
    try {
      await writeInstructions(path.join(root, name));
      written.push(name);
    } catch (error) {
      errors.push(`${name}: ${(error as Error).message}`);
    }
  }

  return { written, errors };
}
