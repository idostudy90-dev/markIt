/**
 * Serves the user's project folder over HTTP, and injects markit.js into any
 * HTML it hands out.
 *
 * This exists for the plainest possible project: a folder with an index.html
 * and a stylesheet, no build step, no dev server. Such a user has nothing for
 * the panel to point at, because the panel can only display an address and
 * their site is a file on disk. Asking them to install a dev server, and then
 * to paste a script tag and remember to remove it later, is a great deal of
 * ceremony for someone whose whole site is two files.
 *
 * Serving it here collapses that to nothing: they open the panel and it works.
 *
 * Projects that already run their own dev server keep the script-tag route.
 * This is an additional path, not a replacement.
 */

import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type * as http from 'node:http';

/** Enough of the web to render a static site. Anything else downloads as-is. */
const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
  '.txt': 'text/plain; charset=utf-8',
};

const SCRIPT_TAG = '<script src="/markit.js"></script>';

/**
 * Puts markit.js into the page. Prefers just inside </body>, because a script
 * there runs after the document is parsed and can measure a laid-out page.
 * Falls back to </html>, then to appending, so malformed markup still works —
 * hand-written HTML frequently omits closing tags.
 */
export function injectScript(html: string): string {
  if (html.includes('/markit.js')) return html; // already present, don't double up

  for (const tag of ['</body>', '</html>']) {
    const at = html.toLowerCase().lastIndexOf(tag);
    if (at !== -1) return `${html.slice(0, at)}${SCRIPT_TAG}\n${html.slice(at)}`;
  }
  return `${html}\n${SCRIPT_TAG}\n`;
}

/**
 * Maps a URL path to a file inside `root`, or null if it escapes.
 *
 * The server is bound to loopback, but "only I can reach it" is not a reason
 * to serve arbitrary files: anything running locally can reach loopback too.
 * Resolve first, then verify containment.
 */
export function resolveWithin(root: string, urlPath: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  if (decoded.includes('\0')) return null;

  // Never hand out dotfiles or dot-folders (.env, .git, .vscode …). A static
  // site has no reason to link them, and they are where secrets live.
  if (decoded.split(/[\\/]/).some((part) => part.startsWith('.') && part !== '.' && part !== '..')) {
    return null;
  }

  const target = path.resolve(root, `.${path.posix.normalize(`/${decoded}`)}`);
  const base = path.resolve(root);
  const rel = path.relative(base, target);

  if (rel.startsWith('..') || path.isAbsolute(rel)) return null;
  return target;
}

export interface StaticResult {
  status: number;
  headers: Record<string, string>;
  body: string | Buffer;
}

/** The site root's default document, and the fallback listing when absent. */
async function pickIndex(dir: string): Promise<string | null> {
  for (const name of ['index.html', 'index.htm']) {
    const candidate = path.join(dir, name);
    try {
      const stat = await fs.stat(candidate);
      if (stat.isFile()) return candidate;
    } catch {
      // keep looking
    }
  }
  return null;
}

/**
 * Serves `urlPath` from `root`. HTML gets markit.js injected on the way out;
 * everything else is passed through untouched.
 */
export async function serveStatic(root: string, urlPath: string): Promise<StaticResult> {
  const resolved = resolveWithin(root, urlPath);
  if (!resolved) {
    return { status: 403, headers: { 'Content-Type': 'text/plain' }, body: 'Forbidden' };
  }

  let target = resolved;
  try {
    const stat = await fs.stat(target);
    if (stat.isDirectory()) {
      const index = await pickIndex(target);
      if (!index) {
        return {
          status: 404,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
          body: await listing(root, target),
        };
      }
      target = index;
    }
  } catch {
    return { status: 404, headers: { 'Content-Type': 'text/plain' }, body: 'Not found' };
  }

  const ext = path.extname(target).toLowerCase();
  const type = CONTENT_TYPES[ext] ?? 'application/octet-stream';

  // Never cache: the point is to see edits immediately after saving.
  const headers = { 'Content-Type': type, 'Cache-Control': 'no-store' };

  if (ext === '.html' || ext === '.htm') {
    const html = await fs.readFile(target, 'utf8');
    return { status: 200, headers, body: injectScript(html) };
  }

  return { status: 200, headers, body: await fs.readFile(target) };
}

/**
 * Folders that never hold the page you want to preview. Skipping them keeps
 * the search cheap and the list readable — a node_modules tree would bury the
 * two files that actually matter under hundreds of vendored pages.
 */
const SKIP_DIRS = /^(node_modules|dist|build|out|coverage|vendor|__pycache__)$/i;

/** How far down to look, and how many pages to show once found. */
const MAX_DEPTH = 3;
const MAX_PAGES = 60;

/**
 * Every page under `dir`, nearest first.
 *
 * Searching subfolders matters because keeping two versions of a site side by
 * side — `v1/index.html`, `v2/index.html` — leaves the root with no HTML at
 * all. Looking only at the top level reported "no HTML files here" to someone
 * staring at a folder full of them.
 */
async function findPages(dir: string, depth = 0): Promise<string[]> {
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }

  const pages: string[] = [];
  const subdirs: string[] = [];

  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    if (entry.isFile() && /\.html?$/i.test(entry.name)) {
      pages.push(path.join(dir, entry.name));
    } else if (entry.isDirectory() && !SKIP_DIRS.test(entry.name)) {
      subdirs.push(path.join(dir, entry.name));
    }
  }

  // An index is what someone means by "the site", so it leads its own folder.
  pages.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));

  if (depth < MAX_DEPTH) {
    for (const sub of subdirs.sort()) {
      if (pages.length >= MAX_PAGES) break;
      pages.push(...(await findPages(sub, depth + 1)));
    }
  }

  return pages.slice(0, MAX_PAGES);
}

function rank(file: string): number {
  return /^index\.html?$/i.test(path.basename(file)) ? 0 : 1;
}

/**
 * Shown when a folder has no index.html. A bare 404 would leave someone whose
 * file is called something else, or one level down, with no idea what to do.
 *
 * markit.js is injected here like any other page. Without it the panel finds
 * no script, and stacks its own "Markit can't see this page yet" notice on top
 * of this one — two alarming messages for the single mundane fact that the
 * root has no index.html.
 */
async function listing(root: string, dir: string): Promise<string> {
  const found = await findPages(dir);
  const pages = found.map((file) => ({
    href: path.posix.join('/site', toPosix(path.relative(root, file))),
    label: toPosix(path.relative(dir, file)),
  }));

  const links = pages.length
    ? `<p>Markit found ${pages.length === 1 ? 'this page' : `these ${pages.length} pages`}:</p>
<ul>${pages.map((p) => `<li><a href="${p.href}">${p.label}</a></li>`).join('')}</ul>`
    : `<p>No HTML files were found in this folder or the ${MAX_DEPTH} levels
beneath it. Open the folder that actually contains your site, or — if you run
your own dev server — use <code>Markit: Open Preview</code> instead.</p>`;

  return injectScript(`<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>Markit</title>
<style>
 body{font:15px/1.6 system-ui,sans-serif;margin:0;padding:40px;color:#18181b;background:#fafafa}
 h1{font-size:18px;margin:0 0 8px} p{color:#71717a;max-width:60ch}
 ul{padding-left:18px;margin:12px 0} li{margin:2px 0} a{color:#2563eb}
 code{background:#f4f4f5;padding:1px 5px;border-radius:4px}
</style></head>
<body>
<h1>No <code>index.html</code> here</h1>
<p>Markit is serving this folder, but there is no <code>index.html</code> at its
root. Pick a page below — marks you draw belong to whichever one you open.</p>
${links}
</body></html>`);
}

function toPosix(value: string): string {
  return value.split(path.sep).join('/');
}
