/**
 * Pins marks to page content, so they survive the layout changing.
 *
 * Marks used to live in raw document pixels. That holds while scrolling, but
 * the moment the window is resized the page reflows and everything moves —
 * while the mark stayed at its old pixels, now circling empty space or the
 * wrong card.
 *
 * Each mark now records the element it was drawn around and that element's
 * box at the time. To place the mark later, its path is mapped from the old
 * box onto the element's current box: same relative position, scaled with it.
 * A loop around a card stays around that card wherever the card ends up.
 */

import type { Point, Rect } from '../types';

interface Measured {
  el: Element;
  rect: Rect;
}

/** Below this overlap a single element is not "what the user circled". */
const MIN_IOU = 0.2;

/**
 * Picks the element to pin a mark to.
 *
 * First choice: the element whose box best matches the mark (intersection
 * over union) — the card or image the user drew around. If nothing matches
 * well, the smallest element that fully contains the mark, so it at least
 * moves with its section. The body is the last resort.
 */
export function findAnchor(bounds: Rect, candidates: Measured[]): { selector: string; rect: Rect } | null {
  let best: Measured | null = null;
  let bestScore = 0;
  let container: Measured | null = null;

  for (const c of candidates) {
    const score = iou(c.rect, bounds);
    if (score > bestScore) {
      bestScore = score;
      best = c;
    }
    if (contains(c.rect, bounds) && (!container || area(c.rect) < area(container.rect))) {
      container = c;
    }
  }

  const chosen = bestScore >= MIN_IOU ? best : container;
  const el = chosen?.el ?? document.body;
  const rect = chosen?.rect ?? documentRect(document.body);
  const selector = uniqueSelector(el);
  return selector ? { selector, rect } : null;
}

/** Where the anchor element is now, in document coordinates. */
export function locateAnchor(selector: string): Rect | null {
  let el: Element | null = null;
  try {
    el = document.querySelector(selector);
  } catch {
    return null;
  }
  if (!el) return null;
  const rect = documentRect(el);
  if (rect.width < 1 || rect.height < 1) return null; // hidden at this size
  return rect;
}

/** Maps a path drawn against `from` onto the same element now at `to`. */
export function project(path: Point[], from: Rect, to: Rect): Point[] {
  const sx = from.width ? to.width / from.width : 1;
  const sy = from.height ? to.height / from.height : 1;
  return path.map((p) => ({
    x: to.x + (p.x - from.x) * sx,
    y: to.y + (p.y - from.y) * sy,
  }));
}

export function documentRect(el: Element): Rect {
  const r = el.getBoundingClientRect();
  return { x: r.left + window.scrollX, y: r.top + window.scrollY, width: r.width, height: r.height };
}

/**
 * A selector that finds this exact element again — an id when it is unique,
 * otherwise a child-index path up to the nearest unique id or the body.
 */
function uniqueSelector(el: Element): string | null {
  if (el === document.body) return 'body';
  if (el === document.documentElement) return 'html';

  const parts: string[] = [];
  let node: Element | null = el;
  while (node && node !== document.body && node !== document.documentElement) {
    if (node.id && document.querySelectorAll(`#${CSS.escape(node.id)}`).length === 1) {
      parts.unshift(`#${CSS.escape(node.id)}`);
      return parts.join(' > ');
    }
    const parent: Element | null = node.parentElement;
    if (!parent) break;
    const index = Array.prototype.indexOf.call(parent.children, node) + 1;
    parts.unshift(`${node.tagName.toLowerCase()}:nth-child(${index})`);
    node = parent;
  }
  parts.unshift('body');
  return parts.join(' > ');
}

function area(r: Rect): number {
  return r.width * r.height;
}

function contains(outer: Rect, inner: Rect): boolean {
  return (
    outer.x <= inner.x
    && outer.y <= inner.y
    && outer.x + outer.width >= inner.x + inner.width
    && outer.y + outer.height >= inner.y + inner.height
  );
}

function iou(a: Rect, b: Rect): number {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  if (w <= 0 || h <= 0) return 0;
  const inter = w * h;
  return inter / (area(a) + area(b) - inter);
}
