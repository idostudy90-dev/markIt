/**
 * markit.js — the half of Markit that runs inside the user's own page.
 *
 * Loaded either by a script tag the user pastes in, or injected automatically
 * when Markit serves the project folder itself. It exists because the panel
 * shows the page through a cross-origin iframe and therefore cannot read it;
 * code running inside the page can.
 *
 * Responsibilities: report the page's identity, own the drawing surface, and
 * relay marks up to the panel.
 */

import { Overlay } from './overlay';
import type { Mark, PageMessage, PageState } from '../types';

import { VERSION } from '../version';

/** Hot reload can re-run this script in a page that already has it. */
if ((window as unknown as Record<string, unknown>).__markitLoaded) {
  console.info('[markit] already loaded, skipping');
} else {
  (window as unknown as Record<string, unknown>).__markitLoaded = true;
  ready(boot);
}

/** The overlay appends to <body>, which may not exist yet. */
function ready(fn: () => void): void {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', fn, { once: true });
  } else {
    fn();
  }
}

function boot(): void {
  if (window.parent === window) {
    // Opened directly in a browser rather than through the Markit panel. Not
    // an error — say so plainly instead of failing mysteriously.
    console.info(
      `[markit ${VERSION}] loaded, but this page is not inside the Markit panel. `
      + 'Open it via "Markit: Open My Site" in your editor.',
    );
    return;
  }

  const overlay = new Overlay({
    currentRoute: () => location.pathname,
    onMarksChanged: (marks) => sendMarks(marks),
  });

  send('hello');

  window.addEventListener('message', (event: MessageEvent) => {
    const data = event.data as {
      __markit?: number; type?: string; on?: boolean; marks?: Mark[]; cssOnly?: boolean;
    } | null;
    if (!data || data.__markit !== 1) return;

    switch (data.type) {
      case 'ping':
        send('page');
        break;
      case 'setDrawMode':
        overlay.setDrawMode(Boolean(data.on));
        break;
      case 'reload':
        if (data.cssOnly) refreshStyles();
        else location.reload();
        break;
      case 'setMarks':
        // The extension host owns the real list; this is a view onto it. That
        // is what lets marks come back after a hot reload wipes the page.
        overlay.setMarks(data.marks ?? []);
        break;
    }
  });

  watchRouteChanges(() => overlay.refresh());

  // Once the user clicks into their page, keystrokes go to the page, not the
  // editor, so the editor's Ctrl/Cmd+Alt+M binding never fires. Catch it
  // here and pass it up. Escape puts the pen down.
  window.addEventListener(
    'keydown',
    (event) => {
      const mod = event.ctrlKey || event.metaKey;
      if (mod && event.altKey && !event.shiftKey && event.code === 'KeyM') {
        event.preventDefault();
        event.stopPropagation();
        post({ __markit: 1, type: 'toggleDraw' });
      } else if (event.key === 'Escape' && document.getElementById('markit-capture')) {
        post({ __markit: 1, type: 'stopDraw' });
      }
    },
    true,
  );

  console.info(`[markit ${VERSION}] connected to panel`);
}

function readPageState(): PageState {
  return {
    url: location.href,
    route: location.pathname,
    title: document.title,
    viewport: {
      width: window.innerWidth,
      height: window.innerHeight,
      devicePixelRatio: window.devicePixelRatio,
    },
  };
}

function post(message: PageMessage): void {
  // The panel's origin is vscode-webview://<uuid>, which we cannot know ahead
  // of time, so '*' is unavoidable. Nothing secret travels this way: it is the
  // user's own page describing itself to the user's own editor.
  window.parent.postMessage(message, '*');
}

function send(type: 'hello' | 'page'): void {
  post({ __markit: 1, type, page: readPageState() });
}

function sendMarks(marks: Mark[]): void {
  post({ __markit: 1, type: 'marks', marks });
}

/**
 * Single-page apps change route without a page load, so the URL alone is not
 * enough. Patch the history methods and listen for the events that remain.
 */
function watchRouteChanges(onChange: () => void): void {
  let last = location.href;

  const report = () => {
    if (location.href === last) return;
    last = location.href;
    // Marks are per-route: what is on screen has to change with the route.
    onChange();
    send('page');
  };

  for (const name of ['pushState', 'replaceState'] as const) {
    const original = history[name];
    history[name] = function patched(this: History, ...args: unknown[]) {
      const result = (original as (...a: unknown[]) => unknown).apply(this, args);
      // Let the framework finish its own work before reading location.
      setTimeout(report, 0);
      return result;
    } as typeof history[typeof name];
  }

  window.addEventListener('popstate', report);
  window.addEventListener('hashchange', report);
  window.addEventListener('resize', () => send('page'));
}

/**
 * Re-fetches every same-origin stylesheet by giving its URL a fresh query.
 * The new sheet is loaded before the old one is removed, so the page never
 * flashes unstyled.
 */
function refreshStyles(): void {
  const links = document.querySelectorAll<HTMLLinkElement>('link[rel~="stylesheet"][href]');
  for (const link of Array.from(links)) {
    let url: URL;
    try {
      url = new URL(link.href, location.href);
    } catch {
      continue;
    }
    if (url.origin !== location.origin) continue;
    url.searchParams.set('markit', String(Date.now()));

    const next = link.cloneNode() as HTMLLinkElement;
    next.href = url.href;
    next.addEventListener('load', () => link.remove(), { once: true });
    next.addEventListener('error', () => next.remove(), { once: true });
    link.after(next);
  }
}
