/**
 * The local server. Two jobs:
 *
 *   1. Serve markit.js to the user's page (a plain cross-origin script tag).
 *   2. Answer MCP tool calls from Antigravity and Claude Code.
 *   3. Optionally serve the user's own project folder under /site, injecting
 *      markit.js into its HTML — so a plain static site needs no dev server
 *      and nothing pasted into the page.
 *
 * Slice 1 proved Antigravity's `serverUrl` speaks Streamable HTTP, so that is
 * settled and no SSE fallback is carried here.
 */

import * as fs from 'node:fs/promises';
import * as http from 'node:http';
import * as path from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { serveStatic } from './static';
import { VERSION } from './version';
import type { ElementInfo, LayoutInfo, Mark, PageState } from './types';

const NOT_CONNECTED =
  'MARKIT IS NOT CONNECTED TO A PAGE.\n\n'
  + 'The user has not opened the Markit preview, or their page is missing the '
  + 'Markit script tag. Nothing visual is available — answer from the code alone, '
  + 'and if the request depends on where something sits on screen, ask the user '
  + 'to run "Markit: Open Preview".';

/**
 * The single most load-bearing string in the product.
 *
 * MCP is pull-based, so if an agent does not call this the user's mark is
 * silently ignored and the answer arrives as though they had drawn nothing.
 * The earlier wording listed demonstratives ("here", "this") and missed the
 * commonest real request — "add an image" — which names no location at all
 * while absolutely depending on one.
 */
const DESCRIPTION =
  'Reads the areas the user has physically drawn on their live web page, with '
  + 'the element, container, layout and neighbours at that spot.\n\n'
  + 'CALL THIS BEFORE EDITING ANY FILE when the request involves where '
  + 'something sits on screen. That covers:\n'
  + '  - demonstratives: "here", "this", "that", "there"\n'
  + '  - colours: "the red area", "align it with yellow"\n'
  + '  - placement: "move it up", "next to", "make this wider", "centre it"\n'
  + '  - ADDING OR POSITIONING ANYTHING, even with no location named at all: '
  + '"add an image", "put a button in the header", "insert a card". If the '
  + 'user has marked a spot, that is where they want it.\n\n'
  + 'It returns immediately when nothing is drawn, so calling it speculatively '
  + 'costs almost nothing — and far less than placing the element in the wrong '
  + 'part of the page.\n\n'
  + 'The coordinates mean WHERE THE USER POINTED. They are not a request for '
  + 'absolute positioning: never translate them into left/top values.';

/**
 * Renders what the agent reads. Deliberately prose-shaped rather than JSON:
 * markedly cheaper in tokens, and models follow labelled sections more
 * reliably than nested objects.
 *
 * Slice 4 adds DOM and layout context beneath each mark.
 */
function describe(page: PageState | null, marks: Mark[]): string {
  if (!page) return NOT_CONNECTED;

  const lines = [
    'MARKIT — LIVE PAGE',
    '='.repeat(46),
    '',
    `URL:      ${page.url}`,
    `Route:    ${page.route}`,
    `Title:    ${page.title}`,
    `Viewport: ${page.viewport.width} x ${page.viewport.height}`
      + ` (device pixel ratio ${page.viewport.devicePixelRatio})`,
    '',
  ];

  // A mark belongs to the page it was drawn on; showing one from elsewhere
  // would point the agent at coordinates that mean nothing here.
  const visible = marks.filter((mark) => mark.route === page.route);

  if (visible.length === 0) {
    lines.push(
      'The user has not drawn anything on this page.',
      '',
      'If their request points at something on screen, ask them to click Draw',
      'in the Markit panel and scribble around what they mean.',
    );
    return lines.join('\n');
  }

  lines.push(
    `${visible.length} mark${visible.length === 1 ? '' : 's'} on this page. `
      + 'Each is an area the user scribbled around.',
    '',
  );

  // Colour is how the user refers to a mark in conversation. Without this the
  // agent has coordinates it cannot match to "the red area" (PRD §10, §15).
  if (visible.length > 1) {
    lines.push(
      `The user may refer to these by colour — ${visible
        .map((m) => m.color)
        .join(', ')} — and expect you to keep them apart. For example "put it `
        + `in ${visible[0].color}, aligned with ${visible[1].color}" means use `
        + `${visible[0].color}'s region as the target and ${visible[1].color}'s `
        + 'as the alignment reference. Colour carries no meaning of its own; it '
        + 'is a name, and the instruction says what each one is for.',
      '',
    );
  }

  for (const mark of visible) {
    lines.push(...describeMark(mark));
  }

  lines.push(
    '-'.repeat(46),
    'HOW TO READ THIS',
    '',
    'Coordinates are measured from the top-left of the whole page and say',
    'WHERE THE USER POINTED. They are not a request for absolute positioning —',
    'do not turn them into `left`/`top` values. Make the change inside the',
    'layout named above, using the spacing and alignment it already uses.',
    '',
    'Marks stay available after you read them. If the user follows up with a',
    'correction ("no, a bit lower"), call this tool again — the marks will',
    'still be here, re-measured against the current page.',
  );

  return lines.join('\n');
}

function describeMark(mark: Mark): string[] {
  const b = mark.bounds;
  const lines = [
    '-'.repeat(46),
    `${mark.id} — ${mark.color.toUpperCase()}`
      + (mark.readAt ? '   (you have already been shown this one)' : ''),
    '',
    `  Region: x=${b.x} y=${b.y} w=${b.width} h=${b.height}`,
    `  Centre: x=${mark.center.x} y=${mark.center.y}`,
    '',
  ];

  const ctx = mark.context;
  if (!ctx) {
    lines.push('  (No page context was captured for this mark.)', '');
    return lines;
  }

  if (ctx.container) {
    lines.push('  CONTAINER — innermost element enclosing the mark');
    lines.push(...elementLines(ctx.container));
    if (ctx.layout) {
      const facts = layoutFacts(ctx.layout);
      if (facts.length) lines.push(`    layout: ${facts.join('  ')}`);
    }
    lines.push('');
  }

  // The layout that actually governs placement is usually an ancestor, so it
  // gets its own heading rather than being buried — PRD §18 turns on this.
  if (ctx.governing) {
    const sameAsContainer = ctx.governing.element.selector === ctx.container?.selector;
    lines.push(
      sameAsContainer
        ? '  GOVERNING LAYOUT — the container above is itself the layout owner'
        : '  GOVERNING LAYOUT — nearest flex/grid ancestor',
    );
    // No point repeating the box and text we just printed.
    if (!sameAsContainer) lines.push(...elementLines(ctx.governing.element));
    const facts = layoutFacts(ctx.governing.layout);
    if (facts.length) lines.push(`    layout: ${facts.join('  ')}`);
    lines.push('    -> put the change inside this layout, not at an offset');
    lines.push('');
  }

  if (ctx.covering.length) {
    lines.push('  UNDER THE MARK — innermost first');
    for (const el of ctx.covering) {
      lines.push(`    ${el.selector}${el.text ? `   "${el.text}"` : ''}`);
    }
    lines.push('');
  }

  if (ctx.neighbours.length) {
    lines.push('  NEARBY');
    for (const n of ctx.neighbours) {
      lines.push(`    ${n.selector}`);
      lines.push(`      ${n.distancePx}px away, ${n.relationship}`);
    }
    lines.push('');
  }

  if (ctx.warnings.length) {
    lines.push('  NOTES');
    for (const w of ctx.warnings) lines.push(`    ! ${w}`);
    lines.push('');
  }

  return lines;
}

function elementLines(el: ElementInfo): string[] {
  const out = [`    ${el.selector}`];
  // A test hook is the single best clue for finding the element in source.
  if (el.testId) out.push(`    data-testid: ${el.testId}`);
  const b = el.bounds;
  out.push(`    box: x=${b.x} y=${b.y} w=${b.width} h=${b.height}`);
  if (el.text) out.push(`    text: "${el.text}"`);
  return out;
}

/** Drops properties carrying no information, so the agent reads only signal. */
function layoutFacts(layout: LayoutInfo): string[] {
  return Object.entries(layout)
    .filter(([, v]) => v !== null && v !== '' && v !== 'normal')
    .map(([k, v]) => `${k}=${v}`);
}

export interface ServerHooks {
  /** Latest state the page reported, or null when nothing is connected. */
  getPageState: () => PageState | null;
  /** The marks the user has drawn, newest last. */
  getMarks: () => Mark[];
  /**
   * Called with the ids an agent has just been shown, so they can fade.
   * Marking read is a VISUAL signal only — read marks stay in `getMarks` and
   * are returned again on every later call.
   */
  onMarksRead: (ids: string[]) => void;
  /** Absolute path to the extension's install directory. */
  extensionPath: string;
  /**
   * The user's project folder, served under /site with markit.js injected.
   * Null when no folder is open. Lets a plain HTML project work with no dev
   * server and nothing pasted into the page.
   */
  getSiteRoot: () => string | null;
  onToolCall: () => void;
  log: (message: string) => void;
}

export class MarkitServer {
  private server: http.Server | null = null;

  constructor(private readonly hooks: ServerHooks) {}

  async listen(port: number): Promise<void> {
    const server = http.createServer((req, res) => {
      void this.route(req, res);
    });

    await new Promise<void>((resolve, reject) => {
      const onError = (error: NodeJS.ErrnoException) => {
        if (error.code !== 'EADDRINUSE') return reject(error);
        // Overwhelmingly the cause is another Markit still running — a stale
        // extension host from before an update, which keeps serving its own
        // older build while the new one sits dead. Diagnose it rather than
        // making the user work it out from a generic "port in use".
        void identifyOccupant(port).then((occupant) => reject(new Error(occupant)));
      };
      server.once('error', onError);
      // Loopback only: a tool that reads the user's page has no business
      // being reachable from the network.
      server.listen(port, '127.0.0.1', () => {
        server.off('error', onError);
        resolve();
      });
    });

    this.server = server;
  }

  private async route(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const url = (req.url ?? '').split('?')[0];

    // DNS-rebinding guard. Binding to loopback stops the network reaching
    // this server, but not a web page whose domain has been re-pointed at
    // 127.0.0.1 — that page would arrive with its own name in Host. Only
    // answer requests addressed to loopback itself.
    if (!isLoopbackHost(req.headers.host)) {
      res.writeHead(403, { 'Content-Type': 'text/plain' }).end('Forbidden');
      return;
    }

    if (url === '/health') {
      return json(res, 200, { ok: true, server: 'markit', version: VERSION });
    }
    if (url === '/markit.js') return this.serveScript(res);
    if (url === '/demo' || url === '/demo/') return this.serveDemo(res);
    if (url === '/mcp') return this.serveMcp(req, res);
    if (url === '/site' || url.startsWith('/site/')) return this.serveSite(url, res);

    res.writeHead(404).end();
  }

  /** The user's own project folder, with markit.js injected into its HTML. */
  private async serveSite(url: string, res: http.ServerResponse): Promise<void> {
    const root = this.hooks.getSiteRoot();
    if (!root) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('No project folder is open in the editor.');
      return;
    }

    try {
      const result = await serveStatic(root, url.slice('/site'.length) || '/');
      res.writeHead(result.status, result.headers);
      res.end(result.body);
    } catch (error) {
      this.hooks.log(`static serve failed for ${url}: ${(error as Error).message}`);
      res.writeHead(500, { 'Content-Type': 'text/plain' });
      res.end('Markit could not read that file.');
    }
  }

  /**
   * The page loads this from a different origin than its own. A classic
   * script tag is exempt from CORS, but the header costs nothing and makes the
   * file usable from a module context too.
   */
  private async serveScript(res: http.ServerResponse): Promise<void> {
    const file = path.join(this.hooks.extensionPath, 'dist', 'markit.js');
    try {
      const source = await fs.readFile(file, 'utf8');
      res.writeHead(200, {
        'Content-Type': 'application/javascript; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
        // Hot reload must always fetch the current build, never a stale copy.
        'Cache-Control': 'no-store',
      });
      res.end(source);
    } catch (error) {
      this.hooks.log(`could not read ${file}: ${(error as Error).message}`);
      res.writeHead(500).end('markit.js is missing from the extension build');
    }
  }

  /** A page to develop against when the user's own dev server isn't running. */
  private async serveDemo(res: http.ServerResponse): Promise<void> {
    const file = path.join(this.hooks.extensionPath, 'media', 'demo.html');
    try {
      const html = await fs.readFile(file, 'utf8');
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(html);
    } catch (error) {
      this.hooks.log(`could not read ${file}: ${(error as Error).message}`);
      res.writeHead(500).end('demo page is missing from the extension build');
    }
  }

  private async serveMcp(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    if (req.method !== 'POST') {
      res.writeHead(405, { Allow: 'POST' }).end();
      return;
    }

    let transport: StreamableHTTPServerTransport | undefined;
    let mcp: McpServer | undefined;

    try {
      const body = await readJson(req);

      // Stateless: a fresh server per request. Markit's real state lives in
      // the extension host, so there is no session worth keeping here.
      transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
      mcp = new McpServer({ name: 'markit', version: VERSION });
      mcp.registerTool(
        'get_marks',
        { title: 'Get visual marks from the live page', description: DESCRIPTION, inputSchema: {} },
        async () => {
          this.hooks.onToolCall();

          const page = this.hooks.getPageState();
          const marks = this.hooks.getMarks();

          // Render first, so this response still shows each mark's read state
          // as it was BEFORE this call — a first read should not describe
          // itself as already seen.
          const text = describe(page, marks);

          if (page) {
            const shown = marks.filter((m) => m.route === page.route).map((m) => m.id);
            if (shown.length) this.hooks.onMarksRead(shown);
          }

          return { content: [{ type: 'text' as const, text }] };
        },
      );

      await mcp.connect(transport);
      await transport.handleRequest(req, res, body);
    } catch (error) {
      const message = (error as Error).message;
      this.hooks.log(`mcp request failed: ${message}`);
      if (!res.headersSent) {
        json(res, 500, { jsonrpc: '2.0', error: { code: -32603, message }, id: null });
      }
    } finally {
      res.on('close', () => {
        void transport?.close();
        void mcp?.close();
      });
    }
  }

  async dispose(): Promise<void> {
    const server = this.server;
    this.server = null;
    if (!server) return;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

/**
 * Works out who already holds the port, so the error can say something useful.
 *
 * An older Markit answers /health with its own version, which turns "port in
 * use" into "you are running two Markits and the old one is winning" — the
 * actual situation, and one the user cannot otherwise see: the stale host
 * keeps serving its build quite happily, so everything looks alive while the
 * new version is dead.
 */
async function identifyOccupant(port: number): Promise<string> {
  const health = await new Promise<{ server?: string; version?: string } | null>((resolve) => {
    const req = http.get(
      { host: '127.0.0.1', port, path: '/health', timeout: 1500 },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => {
          try {
            resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
          } catch {
            resolve(null);
          }
        });
      },
    );
    req.on('error', () => resolve(null));
    req.on('timeout', () => {
      req.destroy();
      resolve(null);
    });
  });

  if (health?.server === 'markit') {
    return (
      `Another Markit (version ${health.version ?? 'unknown'}) is already running on port ${port}, `
      + 'so this one could not start and you are seeing the older build. '
      + 'Quit every Antigravity window and reopen — closing just this window is not enough, '
      + 'the old extension host keeps running.'
    );
  }

  return (
    `Port ${port} is already in use by another program. `
    + 'Change "markit.port" in settings, or close whatever is using it.'
  );
}

function json(res: http.ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

function readJson(req: http.IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('error', reject);
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve(undefined);
      try {
        resolve(JSON.parse(raw));
      } catch (error) {
        reject(new Error(`invalid JSON body: ${(error as Error).message}`));
      }
    });
  });
}

/** True when the Host header names this machine's loopback interface. */
function isLoopbackHost(host: string | undefined): boolean {
  if (!host) return false;
  const name = host.replace(/:\d+$/, '').replace(/^\[|\]$/g, '').toLowerCase();
  return name === '127.0.0.1' || name === 'localhost' || name === '::1';
}
