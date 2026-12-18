/**
 * Works out what a mark is sitting on.
 *
 * Runs inside the user's page, because that is the only place with access to
 * the DOM — the panel sees the page through a cross-origin iframe and can read
 * nothing through it.
 *
 * Two mistakes from the previous build are corrected here:
 *
 *   - It walked every element, measuring each one, once per mark. Five marks
 *     meant five full-page reflow storms. `collectCandidates` now runs once
 *     and the result is shared across every mark in the batch.
 *
 *   - It labelled elements with `textContent`, which returns all descendant
 *     text, so a container's label was the entire section beneath it. Only own
 *     text nodes are read now.
 */

import type {
  ElementInfo,
  LayoutInfo,
  Mark,
  MarkContext,
  NeighbourInfo,
  Rect,
} from '../types';

/** How far outside the mark something can be and still count as a neighbour. */
const NEIGHBOUR_RADIUS_PX = 320;
const MAX_COVERING = 8;
const MAX_NEIGHBOURS = 6;
/** Guard against pathological pages; beyond this the walk stops paying off. */
const MAX_CANDIDATES = 4000;

interface Candidate {
  el: Element;
  rect: Rect;
  depth: number;
}

/**
 * Every laid-out element, in document coordinates, measured once.
 *
 * Markit's own overlay is skipped so it can never describe itself back to the
 * agent — which would be both useless and confusing.
 */
export function collectCandidates(): Candidate[] {
  const out: Candidate[] = [];
  if (!document.body) return out;

  const scrollX = window.scrollX;
  const scrollY = window.scrollY;

  const all = document.body.querySelectorAll('*');
  for (let i = 0; i < all.length && out.length < MAX_CANDIDATES; i++) {
    const el = all[i];

    if (el.id === 'markit-root' || el.id === 'markit-capture' || el.id === 'markit-pen') continue;
    if (el.closest('#markit-root, #markit-capture, #markit-pen')) continue;

    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) continue;

    const style = window.getComputedStyle(el);
    if (style.visibility === 'hidden' || style.display === 'none' || style.opacity === '0') {
      continue;
    }

    out.push({
      el,
      rect: { x: r.left + scrollX, y: r.top + scrollY, width: r.width, height: r.height },
      depth: depthOf(el),
    });
  }

  return out;
}

/**
 * Builds the context for one mark from an already-measured candidate list.
 *
 * Never throws: PRD §23 requires that a mark degrade to bare geometry rather
 * than failing outright, so problems are collected as warnings instead.
 */
export function extractContext(bounds: Rect, candidates: Candidate[]): MarkContext {
  const warnings: string[] = [];

  let container: ElementInfo | null = null;
  let layout: LayoutInfo | null = null;
  let governing: { element: ElementInfo; layout: LayoutInfo } | null = null;
  let covering: ElementInfo[] = [];
  let neighbours: NeighbourInfo[] = [];

  try {
    const overlapping = candidates.filter((c) => intersects(c.rect, bounds));
    // Deepest first: the innermost elements are the ones the user meant.
    overlapping.sort((a, b) => b.depth - a.depth);
    covering = overlapping.slice(0, MAX_COVERING).map((c) => describe(c.el, c.rect));

    const containing = candidates
      .filter((c) => contains(c.rect, bounds))
      .sort((a, b) => b.depth - a.depth);

    if (containing[0]) {
      const el = containing[0].el;
      container = describe(el, containing[0].rect);
      layout = readLayout(el);

      // The element the mark sits in is often a plain block; the layout the
      // agent has to write against usually lives further up.
      //
      // Reported even when the container IS the layout owner. It duplicates a
      // line in that case, but the alternative is dropping the "work inside
      // this layout" instruction exactly when the layout is most obvious —
      // and that instruction is the whole of PRD §18.
      const ancestor = findLayoutAncestor(el);
      if (ancestor) {
        const r = ancestor.getBoundingClientRect();
        governing = {
          element: describe(ancestor, {
            x: r.left + window.scrollX,
            y: r.top + window.scrollY,
            width: r.width,
            height: r.height,
          }),
          layout: readLayout(ancestor),
        };
      }
    } else {
      warnings.push('No single element contains this mark; it may span several containers.');
    }

    const overlapped = new Set(overlapping.map((c) => c.el));
    neighbours = candidates
      .filter((c) => !overlapped.has(c.el) && !contains(c.rect, bounds))
      .map((c) => ({ c, distancePx: gapBetween(c.rect, bounds) }))
      .filter((n) => n.distancePx <= NEIGHBOUR_RADIUS_PX)
      .sort((a, b) => a.distancePx - b.distancePx)
      .slice(0, MAX_NEIGHBOURS)
      .map(({ c, distancePx }) => ({
        ...describe(c.el, c.rect),
        distancePx: Math.round(distancePx),
        relationship: relationshipOf(c.rect, bounds),
      }));
  } catch (error) {
    warnings.push(`Context extraction failed: ${(error as Error).message}`);
  }

  return { container, layout, governing, covering, neighbours, warnings };
}

/** Convenience wrapper: measures once, then builds context for every mark. */
export function extractAll(marks: Mark[]): Map<string, MarkContext> {
  const candidates = collectCandidates();
  const out = new Map<string, MarkContext>();
  for (const mark of marks) out.set(mark.id, extractContext(mark.bounds, candidates));
  return out;
}

// ---------------------------------------------------------------- describing

function depthOf(el: Element): number {
  let depth = 0;
  let node: Element | null = el;
  while ((node = node.parentElement)) depth++;
  return depth;
}

/**
 * The element's own text, ignoring descendants. A container labelled with its
 * whole subtree tells the agent nothing and costs a great many tokens.
 */
function ownText(el: Element): string | null {
  let text = '';
  for (const node of Array.from(el.childNodes)) {
    if (node.nodeType === 3) text += node.nodeValue ?? '';
  }
  text = text.trim().replace(/\s+/g, ' ');
  return text ? text.slice(0, 80) : null;
}

function describe(el: Element, rect: Rect): ElementInfo {
  return {
    selector: selectorFor(el),
    tagName: el.tagName.toLowerCase(),
    id: el.id || null,
    classes: meaningfulClasses(el).slice(0, 6),
    testId:
      el.getAttribute('data-testid')
      ?? el.getAttribute('data-test-id')
      ?? el.getAttribute('data-cy')
      ?? null,
    bounds: roundRect(rect),
    text: ownText(el),
  };
}

/**
 * Drops classes that are generated rather than written — CSS-module hashes,
 * styled-components ids and the like. They differ on every build, so they are
 * noise to a human reading the context and useless for finding the source.
 */
function meaningfulClasses(el: Element): string[] {
  return Array.from(el.classList).filter(
    (c) =>
      c.length < 40
      && !/^(css-|sc-|jsx-|emotion-|svelte-)/.test(c)
      // hash-like tails: `Button_root__a1b2c` or `x1f6kntn`
      && !/__[a-z0-9]{5,}$/i.test(c)
      && !/^[a-z]{1,2}[0-9a-z]{7,}$/i.test(c),
  );
}

/** A selector specific enough for the agent to find the element in source. */
function selectorFor(el: Element): string {
  if (el.id) return `#${el.id}`;

  const testId = el.getAttribute('data-testid');
  if (testId) return `[data-testid="${testId}"]`;

  const parts: string[] = [];
  let node: Element | null = el;
  let hops = 0;

  while (node && hops < 4 && node !== document.body) {
    let part = node.tagName.toLowerCase();

    const classes = meaningfulClasses(node).slice(0, 2);
    if (classes.length) part += `.${classes.join('.')}`;

    const parent: Element | null = node.parentElement;
    if (parent) {
      const tag = node.tagName;
      const sameTag = Array.from(parent.children).filter((s) => s.tagName === tag);
      if (sameTag.length > 1) {
        part += `:nth-child(${Array.from(parent.children).indexOf(node) + 1})`;
      }
    }

    parts.unshift(part);
    node = node.parentElement;
    hops++;
  }

  return parts.join(' > ');
}

// ------------------------------------------------------------------- layout

function readLayout(el: Element): LayoutInfo {
  const s = window.getComputedStyle(el);
  const isFlex = s.display.includes('flex');
  const isGrid = s.display.includes('grid');

  return {
    display: s.display || null,
    position: s.position && s.position !== 'static' ? s.position : null,
    flexDirection: isFlex ? s.flexDirection : null,
    gridTemplateColumns: isGrid ? s.gridTemplateColumns : null,
    gap: s.gap && s.gap !== 'normal' ? s.gap : null,
    alignItems: isFlex || isGrid ? s.alignItems : null,
    justifyContent: isFlex || isGrid ? s.justifyContent : null,
    padding: s.padding && s.padding !== '0px' ? s.padding : null,
  };
}

/**
 * Walks up to the first flex or grid container, starting at the element itself
 * since it may already be the layout owner.
 */
function findLayoutAncestor(start: Element): Element | null {
  let node: Element | null = start;
  let hops = 0;

  while (node && hops < 8 && node !== document.documentElement) {
    const display = window.getComputedStyle(node).display;
    if (display.includes('flex') || display.includes('grid')) return node;
    node = node.parentElement;
    hops++;
  }
  return null;
}

// ----------------------------------------------------------------- geometry

function intersects(a: Rect, b: Rect): boolean {
  return !(
    a.x + a.width < b.x
    || b.x + b.width < a.x
    || a.y + a.height < b.y
    || b.y + b.height < a.y
  );
}

function contains(outer: Rect, inner: Rect): boolean {
  return (
    outer.x <= inner.x
    && outer.y <= inner.y
    && outer.x + outer.width >= inner.x + inner.width
    && outer.y + outer.height >= inner.y + inner.height
  );
}

/** Shortest edge-to-edge gap; 0 when the rects touch or overlap. */
function gapBetween(a: Rect, b: Rect): number {
  const dx = Math.max(0, Math.max(a.x - (b.x + b.width), b.x - (a.x + a.width)));
  const dy = Math.max(0, Math.max(a.y - (b.y + b.height), b.y - (a.y + a.height)));
  return Math.hypot(dx, dy);
}

/** Plain-language placement, phrased from the mark's point of view. */
function relationshipOf(other: Rect, mark: Rect): string {
  const parts: string[] = [];

  const dx = other.x + other.width / 2 - (mark.x + mark.width / 2);
  const dy = other.y + other.height / 2 - (mark.y + mark.height / 2);

  if (Math.abs(dy) > mark.height / 2) parts.push(dy < 0 ? 'above' : 'below');
  if (Math.abs(dx) > mark.width / 2) parts.push(dx < 0 ? 'left of' : 'right of');

  // Alignment is worth naming: it is usually the thing the user is pointing at.
  if (Math.abs(other.x - mark.x) < 4) parts.push('left-aligned with');
  if (Math.abs(other.x + other.width - (mark.x + mark.width)) < 4) {
    parts.push('right-aligned with');
  }

  return parts.length ? `${parts.join(', ')} the mark` : 'overlapping the mark';
}

function roundRect(r: Rect): Rect {
  return {
    x: Math.round(r.x),
    y: Math.round(r.y),
    width: Math.round(r.width),
    height: Math.round(r.height),
  };
}
