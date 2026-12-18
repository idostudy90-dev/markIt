/**
 * Markit — slice 2: the page in the panel.
 *
 * On activation: start the local server, register with the user's AI agents.
 * On command: open the preview panel, which shows the user's dev server and
 * waits for markit.js — running inside that page — to report in.
 *
 * The design rule the project is built around is that nothing may fail
 * silently. MCP tools are pulled rather than pushed, so a missing connection
 * is indistinguishable from an agent choosing not to call. Every state is
 * therefore visible in the status bar, the panel, or the log.
 */

import * as vscode from 'vscode';
import { endpointFor, registerWithAgents } from './agentConfig';
import { MarkitPanel } from './panel';
import { MarkitServer } from './server';
import { VERSION } from './version';
import type { Mark, PageState } from './types';

let server: MarkitServer | null = null;
let status: vscode.StatusBarItem;
let output: vscode.OutputChannel;

/** Latest state the connected page reported. Null when nothing is connected. */
let page: PageState | null = null;

/**
 * The authoritative mark list. Lives here rather than in the page so it
 * survives hot reloads, navigation and re-injection; the page is only ever a
 * view onto this.
 */
let marks: Mark[] = [];

/** Tool calls seen so far — proof the agent side is live. */
let toolCalls = 0;

/** Why the server could not start, if it could not. */
let startupError: string | null = null;

/**
 * Fires once when marks have sat unread for a while.
 *
 * MCP tools are pulled, not pushed: if the agent never calls, the user's
 * scribble is ignored and nothing says so. That silence is the failure mode
 * the user knowingly accepted by choosing automatic handoff, so it has to be
 * made visible rather than left to guesswork.
 */
const UNREAD_WARNING_MS = 30_000;
let unreadTimer: NodeJS.Timeout | null = null;
let warnedForBatch = false;

function unreadCount(): number {
  const route = page?.route;
  return marks.filter((m) => !m.readAt && (!route || m.route === route)).length;
}

function armUnreadWarning(): void {
  if (unreadTimer) clearTimeout(unreadTimer);
  if (unreadCount() === 0 || warnedForBatch) return;

  unreadTimer = setTimeout(() => {
    unreadTimer = null;
    const n = unreadCount();
    if (n === 0) return;

    warnedForBatch = true;
    log(`${n} mark(s) still unread after ${UNREAD_WARNING_MS / 1000}s`);
    void vscode.window
      .showWarningMessage(
        `Markit: ${n} mark${n === 1 ? '' : 's'} still unread. `
          + 'If your agent answered without using them, it did not check — '
          + 'start your next message with "@markit" to force it.',
        'Show log',
      )
      .then((choice) => {
        if (choice === 'Show log') output.show();
      });
  }, UNREAD_WARNING_MS);
}

/** An agent read marks: fade them, and stand the warning down. */
function onMarksRead(ids: string[]): void {
  const now = Date.now();
  let changed = false;
  for (const mark of marks) {
    if (ids.includes(mark.id) && !mark.readAt) {
      mark.readAt = now;
      changed = true;
    }
  }
  if (!changed) return;

  warnedForBatch = false;
  if (unreadTimer) {
    clearTimeout(unreadTimer);
    unreadTimer = null;
  }

  log(`agent read ${ids.length} mark(s)`);
  MarkitPanel.active?.pushMarks(marks);
  render();
}

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  output = vscode.window.createOutputChannel('Markit');
  status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  status.command = 'markit.openSite';
  context.subscriptions.push(output, status);

  context.subscriptions.push(
    vscode.commands.registerCommand('markit.openPreview', () => openPreview(context)),
    vscode.commands.registerCommand('markit.openDemo', () => openPreview(context, demoUrl())),
    vscode.commands.registerCommand('markit.openSite', () => openSite(context)),
    vscode.commands.registerCommand('markit.toggleDraw', () => {
      // From the keyboard: with the panel open, arm/disarm the pen; without
      // it, the same keys open the panel — one shortcut to remember.
      if (MarkitPanel.active) MarkitPanel.active.toggleDraw();
      else openSite(context);
    }),
    vscode.commands.registerCommand('markit.clearMarks', clearMarks),
    vscode.commands.registerCommand('markit.copySnippet', copySnippet),
    vscode.commands.registerCommand('markit.showLog', () => output.show()),
    vscode.commands.registerCommand('markit.registerAgents', () => register('manual')),
  );

  await startServer(context);
  extensionContext = context;
  // Only refreshes a connection the user already agreed to; never writes
  // into a project unasked.
  await register('startup');
  watchSite(context);
}

// -------------------------------------------------------------- live reload

/**
 * Reloads the preview when the site's files change.
 *
 * "Open My Site" serves plain files with no dev server, so nothing was telling
 * the page an edit had happened: the agent saved, and the change only showed
 * once the user reloaded by hand. Dev servers bring their own hot reload, so
 * this only acts while the panel is showing Markit's own served site.
 *
 * A burst of saves (an agent editing three files) becomes one reload, and a
 * stylesheet-only change is swapped in place — no flash, scroll kept.
 */
const SITE_FILES = '**/*.{html,htm,css,js,mjs,json,svg,png,jpg,jpeg,gif,webp,avif,ico,woff,woff2,ttf,otf}';
const RELOAD_DEBOUNCE_MS = 150;

function watchSite(context: vscode.ExtensionContext): void {
  const root = workspaceRoot();
  if (!root) return;

  const watcher = vscode.workspace.createFileSystemWatcher(
    new vscode.RelativePattern(root, SITE_FILES),
  );

  let timer: NodeJS.Timeout | null = null;
  let cssOnly = true;

  const changed = (uri: vscode.Uri) => {
    const rel = uri.fsPath.slice(root.length).replace(/\\/g, '/');
    if (/\/(node_modules|\.[^/]+)\//.test(rel)) return;
    if (!page?.url.startsWith(siteUrl())) return; // a dev server handles its own

    if (!rel.toLowerCase().endsWith('.css')) cssOnly = false;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      log(`files changed — ${cssOnly ? 'refreshing styles' : 'reloading page'}`);
      MarkitPanel.active?.reload(cssOnly);
      cssOnly = true;
    }, RELOAD_DEBOUNCE_MS);
  };

  watcher.onDidChange(changed);
  watcher.onDidCreate(changed);
  watcher.onDidDelete(changed);
  context.subscriptions.push(watcher, { dispose: () => timer && clearTimeout(timer) });
}

// ------------------------------------------------------------------- server

async function startServer(context: vscode.ExtensionContext): Promise<void> {
  const port = setting<number>('port', 7332);

  server = new MarkitServer({
    extensionPath: context.extensionPath,
    getPageState: () => page,
    getMarks: () => marks,
    onMarksRead,
    getSiteRoot: () => workspaceRoot(),
    log: (message) => log(message),
    onToolCall: () => {
      toolCalls += 1;
      log(`agent called get_marks (${toolCalls} total)`);
      render();
    },
  });

  try {
    await server.listen(port);
    startupError = null;
    log(`markit ${VERSION} listening on ${endpointFor(port)}`);
    log(`script served at ${scriptUrl()}`);
    log(`demo page at ${demoUrl()}`);
    if (workspaceRoot()) log(`your project served at ${siteUrl()}`);
  } catch (error) {
    server = null;
    startupError = (error as Error).message;
    log(`server failed to start: ${startupError}`);
    // A dead server means everything else is dead too, and the failure mode is
    // silent — an older Markit keeps serving happily, so the user sees a
    // working-looking panel from the wrong build. Say it loudly and keep it
    // visible in the status bar, not just in a toast they can dismiss.
    void vscode.window
      .showErrorMessage(`Markit: ${startupError}`, 'Show log')
      .then((choice) => {
        if (choice === 'Show log') output.show();
      });
  }

  render();
}

// -------------------------------------------------------------------- panel

function openPreview(context: vscode.ExtensionContext, forced?: string): void {
  if (!server) {
    void vscode.window
      .showErrorMessage(`Markit: ${startupError ?? 'the server is not running.'}`, 'Show log')
      .then((choice) => {
        if (choice === 'Show log') output.show();
      });
    return;
  }

  const url = forced ?? setting<string>('devServerUrl', 'http://localhost:3000');

  // First time Markit is opened in this project: ask whether to connect the
  // agents. Not awaited — the preview should not wait on a toast.
  void register('firstUse');

  MarkitPanel.show(context, url, snippet(), {
    log: (message) => log(message),
    onDeleteMark: (id) => {
      const before = marks.length;
      marks = marks.filter((m) => m.id !== id);
      if (marks.length === before) return;
      log(`removed ${id} — ${marks.length} left`);
      syncMarks();
    },
    onClearMarks: clearMarks,
    onMarks: (next) => {
      // The page re-measures marks on reload and sends the whole set back, so
      // carry read state across — a re-measure is not a new mark.
      const readBefore = new Map(marks.map((m) => [m.id, m.readAt ?? null]));
      marks = next.map((m) => ({ ...m, readAt: m.readAt ?? readBefore.get(m.id) ?? null }));

      log(`${marks.length} mark(s) on the page, ${unreadCount()} unread`);
      armUnreadWarning();
      render();
    },
    onPageState: (state, first) => {
      page = state;
      if (first) {
        log(`connected — ${state.route} at ${state.viewport.width}x${state.viewport.height}`);
        // A fresh page has no marks drawn on it; restore what we hold.
        if (marks.length) MarkitPanel.active?.pushMarks(marks);
      }
      render();
    },
    onDisconnected: () => {
      page = null;
      render();
    },
  });
}

/**
 * Opens the panel on the user's own project folder, served by Markit itself.
 *
 * For a static site — an index.html and a stylesheet, no build step — this is
 * the whole setup. Markit serves the folder and injects its own script, so
 * there is no dev server to install and nothing to paste into the page.
 */
function openSite(context: vscode.ExtensionContext): void {
  const root = workspaceRoot();
  if (!root) {
    void vscode.window.showWarningMessage(
      'Markit: open your project folder in the editor first (File > Open Folder).',
    );
    return;
  }
  openPreview(context, siteUrl());
}

/**
 * Removes every mark on the page currently displayed.
 *
 * Scoped to the route rather than wiping everything: marks elsewhere are
 * hidden, not gone, and clearing what you can see should not silently discard
 * what you cannot (PRD §29 AD5).
 */
function clearMarks(): void {
  const route = page?.route;
  const before = marks.length;
  marks = route ? marks.filter((m) => m.route !== route) : [];

  const removed = before - marks.length;
  if (removed === 0) {
    void vscode.window.showInformationMessage('Markit: nothing to clear on this page.');
    return;
  }

  log(`cleared ${removed} mark(s)${route ? ` on ${route}` : ''}`);
  syncMarks();
}

/** Pushes the list to the page and refreshes every indicator. */
function syncMarks(): void {
  MarkitPanel.active?.pushMarks(marks);
  // Removing the last unread mark should stand the warning down.
  if (unreadCount() === 0 && unreadTimer) {
    clearTimeout(unreadTimer);
    unreadTimer = null;
  }
  warnedForBatch = false;
  armUnreadWarning();
  render();
}

// ---------------------------------------------------------------- registration

let extensionContext: vscode.ExtensionContext | undefined;

/** Per-project answer to "connect your agents?", kept in workspace state. */
type Consent = 'granted' | 'declined' | undefined;
const CONSENT_KEY = 'markit.agentConsent';

/**
 * Writes the agent config files — but only with the user's say-so.
 *
 * Markit edits files in the user's project (.mcp.json, .agents/mcp_config.json,
 * CLAUDE.md, AGENTS.md). Doing that silently on every folder opened is the kind
 * of thing that rightly loses an extension its users' trust, so:
 *
 *   startup  — refresh only where the user already said yes (keeps the port
 *              current); otherwise do nothing.
 *   firstUse — the first time Markit is opened in a project, ask once.
 *   manual   — the command: the user asked, so just do it.
 */
async function register(trigger: 'startup' | 'firstUse' | 'manual'): Promise<void> {
  const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  if (!root) {
    log('no workspace folder open — nothing to register');
    if (trigger === 'manual') void vscode.window.showWarningMessage('Markit: open a project folder first.');
    return;
  }

  const state = extensionContext?.workspaceState;
  const consent = state?.get<Consent>(CONSENT_KEY);

  if (trigger !== 'manual') {
    if (!setting<boolean>('registerAgents', true)) return;
    if (consent === 'declined') return;
    if (consent !== 'granted') {
      if (trigger === 'startup') return;
      const choice = await vscode.window.showInformationMessage(
        // A toast shows only its message (a `detail` needs a modal), so the
        // full disclosure goes here.
        'Markit: connect your AI agents in this project? This adds a "markit" entry to '
          + '.mcp.json and .agents/mcp_config.json, and a short marked block to CLAUDE.md '
          + 'and AGENTS.md. Nothing else is changed.',
        'Connect',
        'Not for this project',
      );
      if (choice === 'Not for this project') {
        await state?.update(CONSENT_KEY, 'declined');
        log('agent registration declined for this project');
        return;
      }
      if (choice !== 'Connect') return; // dismissed — ask again next time
    }
  }

  await state?.update(CONSENT_KEY, 'granted');
  const { written, errors } = await registerWithAgents(root, setting<number>('port', 7332));

  for (const entry of written) log(`registered with ${entry}`);
  for (const error of errors) log(`registration failed — ${error}`);

  if (errors.length) {
    void vscode.window.showWarningMessage(
      `Markit could not register with ${errors.length} agent(s). See the Markit log.`,
    );
  } else if (trigger !== 'startup') {
    void vscode.window.showInformationMessage(
      'Markit: connected. Restart your agent so it picks up the tool.',
    );
  }
}

// ------------------------------------------------------------------ snippet

function scriptUrl(): string {
  return `http://127.0.0.1:${setting<number>('port', 7332)}/markit.js`;
}

function demoUrl(): string {
  return `http://127.0.0.1:${setting<number>('port', 7332)}/demo`;
}

/** The user's own folder, served by Markit. */
function siteUrl(): string {
  return `http://127.0.0.1:${setting<number>('port', 7332)}/site/`;
}

function workspaceRoot(): string | null {
  return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? null;
}

/** The one line the user pastes into their dev page. */
function snippet(): string {
  return `<script src="${scriptUrl()}"></script>`;
}

async function copySnippet(): Promise<void> {
  await vscode.env.clipboard.writeText(snippet());
  void vscode.window.showInformationMessage(
    'Markit: script tag copied. Paste it into your page inside <body>, then reload.',
  );
}

// ------------------------------------------------------------------- status

function render(): void {
  if (!server) {
    status.text = '$(error) Markit not running';
    status.tooltip = startupError ?? 'Markit server is not running. Click for the log.';
  } else if (!page) {
    status.text = '$(circle-outline) Markit';
    status.tooltip = 'Markit is running. No page connected — click to open the preview.';
  } else {
    const unread = unreadCount();
    status.text = unread
      ? `$(circle-filled) Markit ${unread} unread`
      : marks.length
        ? `$(check) Markit ${marks.length}`
        : '$(circle-filled) Markit';
    status.tooltip =
      `Connected to ${page.route} (${page.viewport.width}x${page.viewport.height}). `
      + `${marks.length} mark(s), ${unread} not yet read. `
      + `Agents have called Markit ${toolCalls} time(s).`;
  }
  status.show();
}

// ------------------------------------------------------------------ helpers

function setting<T>(key: string, fallback: T): T {
  return vscode.workspace.getConfiguration('markit').get<T>(key, fallback);
}

function log(message: string): void {
  output.appendLine(`[${new Date().toISOString().slice(11, 19)}] ${message}`);
}

export async function deactivate(): Promise<void> {
  if (unreadTimer) clearTimeout(unreadTimer);
  await server?.dispose();
}
