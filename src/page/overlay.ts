/**
 * The drawing surface, living inside the user's own page.
 *
 * Two layers, both outside the page's own layout so nothing reflows:
 *
 *   #markit-root     absolute at (0,0), zero-sized, overflow visible.
 *                    Holds the SVG the marks render into. Never takes pointer
 *                    events, so the page stays fully usable underneath.
 *
 *   #markit-capture  fixed, covering the viewport, only present while draw
 *                    mode is on. Catches the pointer so a scribble does not
 *                    select text or click links.
 *
 * Marks are stored in *document* coordinates. That is the whole reason the pen
 * lives in the page rather than on a layer over the iframe: a mark drawn at
 * document y=1200 stays on its content when the page scrolls, with no offset
 * arithmetic anywhere and nothing to drift out of sync.
 */

import { collectCandidates, extractContext } from './extract';
import { boundsOf, simplify, toSmoothClosedPath } from './geometry';
import { findAnchor, locateAnchor, project } from './anchor';
import { MARK_COLORS, type Mark, type Point, type Rect } from '../types';

const NS = 'http://www.w3.org/2000/svg';
const ROOT_ID = 'markit-root';
const CAPTURE_ID = 'markit-capture';

/** Below a few pixels of travel it was a click, not a scribble. */
const MIN_TRAVEL_PX = 12;
/** Fewer points than this cannot describe an area. */
const MIN_POINTS = 4;

/**
 * Pen cursor — Material Symbols "ink_pen" (filled, weight 400), the same nib
 * shape design tools use for their pen tool.
 *
 * The nib is filled with the colour the next mark will get, so you know which
 * one you are about to draw before you touch the page. A dark outer edge and a
 * white inner halo keep it readable on any background, light or dark.
 *
 * The hotspot sits exactly on the nib's tip (bottom-left of the glyph), so the
 * stroke starts where the pen visibly touches.
 */
const INK_PEN_PATH =
  'M585-461 461-585l155-155-30-30-234 234-43-43 228-228q25-25 49.5-25.5T637-807'
  + 'l23 23 45-45q11-11 25-11t25 11l73 73q11 11 11 26t-11 26L585-461ZM244-120H120'
  + 'v-124l298-298 124 124-298 298Z';
const CURSOR_SIZE = 28;
/** viewBox origin and span, in Material's 960-unit grid. */
const CURSOR_VIEW = { x: 64, y: -896, size: 832 };

/** Where the nib's tip sits inside the pen graphic, in CSS pixels. */
const PEN_HOTSPOT = {
  x: (120 - CURSOR_VIEW.x) * (CURSOR_SIZE / CURSOR_VIEW.size),
  y: (-120 - CURSOR_VIEW.y) * (CURSOR_SIZE / CURSOR_VIEW.size),
};

function penSvg(fill: string): string {
  return (
    `<svg xmlns="${NS}" width="${CURSOR_SIZE}" height="${CURSOR_SIZE}" `
    + `viewBox="${CURSOR_VIEW.x} ${CURSOR_VIEW.y} ${CURSOR_VIEW.size} ${CURSOR_VIEW.size}" style="display:block">`
    + `<path d="${INK_PEN_PATH}" fill="none" stroke="#000" stroke-opacity="0.7" stroke-width="88" stroke-linejoin="round"/>`
    + `<path d="${INK_PEN_PATH}" fill="none" stroke="#fff" stroke-width="48" stroke-linejoin="round"/>`
    + `<path d="${INK_PEN_PATH}" fill="${fill}"/>`
    + '</svg>'
  );
}

/** How long the layout must sit still before marks are re-measured. */
const REFLOW_SETTLE_MS = 300;

export interface OverlayHooks {
  /** Fires with the full list whenever it changes — created or re-measured. */
  onMarksChanged: (marks: Mark[]) => void;
  currentRoute: () => string;
}

export class Overlay {
  private root: HTMLElement;
  private svg: SVGSVGElement;
  private capture: HTMLElement | null = null;

  private marks: Mark[] = [];
  private drawing: Point[] | null = null;
  private livePath: SVGPathElement | null = null;
  private seq = 0;

  /**
   * The pen. Drawn by the page rather than set as a CSS cursor: a custom
   * cursor image can be silently refused (embedded frames, OS cursor
   * settings, size limits) and the user is left with a plain crosshair. An
   * element that follows the pointer always shows, and always looks the same.
   */
  private pen: HTMLElement | null = null;
  private penColor = '';
  private reflowFrame = 0;
  private reflowTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly hooks: OverlayHooks) {
    this.root = document.createElement('div');
    this.root.id = ROOT_ID;
    // z-index just under the 32-bit max, so it clears typical app chrome
    // without being so extreme that a devtools overlay cannot beat it.
    this.root.setAttribute(
      'style',
      'position:absolute;top:0;left:0;width:0;height:0;overflow:visible;'
        + 'pointer-events:none;z-index:2147483000;',
    );

    this.svg = document.createElementNS(NS, 'svg');
    this.svg.setAttribute('width', '1');
    this.svg.setAttribute('height', '1');
    // Paths sit far outside this 1x1 box; overflow:visible is what lets them
    // paint, and saves having to track the document's changing size.
    this.svg.setAttribute('style', 'overflow:visible;pointer-events:none;');

    this.root.appendChild(this.svg);
    document.body.appendChild(this.root);

    // The window resizing, or the page's own layout shifting (images
    // loading, fonts swapping, a hot reload), moves content. Follow it.
    window.addEventListener('resize', this.onReflow);
    if ('ResizeObserver' in window) {
      new ResizeObserver(this.onReflow).observe(document.documentElement);
    }
  }

  /** Re-place marks every frame while the layout moves; re-measure once it settles. */
  private onReflow = (): void => {
    if (!this.marks.length) return;
    cancelAnimationFrame(this.reflowFrame);
    this.reflowFrame = requestAnimationFrame(() => this.render());

    if (this.reflowTimer) clearTimeout(this.reflowTimer);
    this.reflowTimer = setTimeout(() => {
      this.reflowTimer = null;
      if (this.rebase()) this.hooks.onMarksChanged(this.marks);
    }, REFLOW_SETTLE_MS);
  };

  /** Re-renders for the current route. Called when the page navigates. */
  refresh(): void {
    this.render();
  }

  // ------------------------------------------------------------- draw mode

  setDrawMode(on: boolean): void {
    if (on === Boolean(this.capture)) return;
    if (on) this.attachCapture();
    else this.detachCapture();
  }

  private attachCapture(): void {
    const capture = document.createElement('div');
    capture.id = CAPTURE_ID;
    capture.setAttribute(
      'style',
      'position:fixed;inset:0;z-index:2147483001;cursor:none;'
        + 'pointer-events:auto;background:transparent;touch-action:none;',
    );

    capture.addEventListener('pointerdown', this.onPointerDown);
    capture.addEventListener('pointermove', this.onPointerMove);
    capture.addEventListener('pointerup', this.onPointerUp);
    capture.addEventListener('pointercancel', this.onPointerUp);
    capture.addEventListener('pointerenter', this.movePen);
    capture.addEventListener('pointerleave', this.hidePen);

    const pen = document.createElement('div');
    pen.id = 'markit-pen';
    pen.setAttribute(
      'style',
      'position:fixed;left:0;top:0;z-index:2147483002;pointer-events:none;'
        + 'display:none;will-change:transform;'
        + 'filter:drop-shadow(0 1px 1.5px rgba(0,0,0,0.35));',
    );

    document.body.append(capture, pen);
    this.capture = capture;
    this.pen = pen;
    this.penColor = '';
    this.paintPen();
  }

  private detachCapture(): void {
    this.capture?.remove();
    this.capture = null;
    this.pen?.remove();
    this.pen = null;
    this.abandonStroke();
  }

  /** Nib in the colour the next mark will get, so you know before you draw. */
  private paintPen(): void {
    if (!this.pen) return;
    const color = this.nextColor().hex;
    if (color === this.penColor) return;
    this.penColor = color;
    this.pen.innerHTML = penSvg(color);
  }

  private movePen = (event: PointerEvent): void => {
    if (!this.pen) return;
    this.pen.style.display = 'block';
    this.pen.style.transform =
      `translate(${event.clientX - PEN_HOTSPOT.x}px, ${event.clientY - PEN_HOTSPOT.y}px)`;
  };

  private hidePen = (): void => {
    if (this.pen && !this.drawing) this.pen.style.display = 'none';
  };

  // --------------------------------------------------------------- drawing

  /**
   * The capture layer is fixed to the viewport, so its coordinates are
   * viewport-relative. Adding the scroll offset converts them to the document
   * space marks are stored in.
   */
  private toDocument(event: PointerEvent): Point {
    return { x: event.clientX + window.scrollX, y: event.clientY + window.scrollY };
  }

  private onPointerDown = (event: PointerEvent): void => {
    if (event.button !== 0) return;
    event.preventDefault();
    (event.target as Element).setPointerCapture?.(event.pointerId);

    this.drawing = [this.toDocument(event)];

    this.livePath = document.createElementNS(NS, 'path');
    this.livePath.setAttribute('fill', 'none');
    // Preview the colour this mark will actually get, so the user knows which
    // one they are drawing before they let go.
    this.livePath.setAttribute('stroke', this.nextColor().hex);
    this.livePath.setAttribute('stroke-width', '3');
    this.livePath.setAttribute('stroke-linecap', 'round');
    this.livePath.setAttribute('stroke-linejoin', 'round');
    this.svg.appendChild(this.livePath);
  };

  private onPointerMove = (event: PointerEvent): void => {
    this.movePen(event);
    if (!this.drawing || !this.livePath) return;
    event.preventDefault();

    this.drawing.push(this.toDocument(event));
    // Raw polyline while the pointer is down: smoothing every frame is wasted
    // work, and the user is watching their own hand, not a curve.
    this.livePath.setAttribute('d', polyline(this.drawing));
  };

  private onPointerUp = (event: PointerEvent): void => {
    if (!this.drawing) return;
    event.preventDefault();

    const raw = this.drawing;
    this.abandonStroke();

    if (raw.length < MIN_POINTS || travelOf(raw) < MIN_TRAVEL_PX) {
      // A click or a twitch. Silently drop it rather than littering the page
      // with specks the user did not mean to make.
      return;
    }

    const path = simplify(raw, 2);
    const bounds = boundsOf(path);
    const color = this.nextColor();
    // Measured once, shared by the anchor lookup and the context walk.
    const candidates = safeCandidates();

    const mark: Mark = {
      id: `A${++this.seq}`,
      color: color.name,
      colorHex: color.hex,
      path,
      bounds: round(bounds),
      center: {
        x: Math.round(bounds.x + bounds.width / 2),
        y: Math.round(bounds.y + bounds.height / 2),
      },
      route: this.hooks.currentRoute(),
      createdAt: Date.now(),
      viewport: {
        width: window.innerWidth,
        height: window.innerHeight,
        devicePixelRatio: window.devicePixelRatio,
      },
      anchor: findAnchor(bounds, candidates),
    };

    // Render before extracting: the user should see their shape land
    // immediately, not after a page walk.
    this.marks = [...this.marks, mark];
    this.render();

    mark.context = this.contextFor(mark, candidates);
    this.hooks.onMarksChanged(this.marks);
  };

  /**
   * Works out what the mark is sitting on.
   *
   * Runs once per scribble, on pointer release — never during the drag, where
   * a full page measurement would stutter the stroke. Failure here must not
   * cost the user their mark, so the mark keeps its geometry and the problem
   * travels to the agent as a warning (PRD §23).
   */
  private contextFor(mark: Mark, candidates = safeCandidates()) {
    const started = performance.now();
    try {
      const context = extractContext(mark.bounds, candidates);
      const ms = Math.round(performance.now() - started);
      if (ms > 100) {
        context.warnings.push(`Context extraction took ${ms}ms on this page.`);
      }
      return context;
    } catch (error) {
      return {
        container: null,
        layout: null,
        governing: null,
        covering: [],
        neighbours: [],
        warnings: [`Context extraction failed: ${(error as Error).message}`],
      };
    }
  }

  /**
   * Colour of the mark that would be created next. An identity label the user
   * can say out loud ("the red one"), not a category — meaning comes from
   * their sentence.
   *
   * Picks the first colour not already on this page rather than indexing by
   * count. Counting breaks as soon as a mark is deleted: remove yellow from
   * red/yellow/green and the next mark would be green again, leaving two
   * greens and no way to say which one you mean — which is precisely the
   * ability the colours exist to provide.
   *
   * Cycles by count only once all five are genuinely in use.
   */
  private nextColor(): (typeof MARK_COLORS)[number] {
    const route = this.hooks.currentRoute();
    const taken = new Set(
      this.marks.filter((m) => m.route === route).map((m) => m.color),
    );
    return (
      MARK_COLORS.find((c) => !taken.has(c.name))
      ?? MARK_COLORS[taken.size % MARK_COLORS.length]
    );
  }

  private abandonStroke(): void {
    this.drawing = null;
    this.livePath?.remove();
    this.livePath = null;
  }

  // -------------------------------------------------------------- rendering

  /**
   * Replaces the rendered marks. The extension host owns the real list.
   *
   * Also re-measures them. Marks survive a reload, but the context captured
   * when they were drawn does not survive the page *changing* — and the normal
   * workflow is exactly that: the agent edits code, the page hot-reloads, and
   * every mark is now describing a layout that may no longer exist. Stale
   * context is worse than none, because the agent has no way to tell.
   *
   * One page walk covers the whole set.
   */
  setMarks(marks: Mark[]): void {
    this.marks = marks;

    // Keep new ids ahead of anything restored after a reload.
    for (const mark of marks) {
      const n = Number.parseInt(mark.id.replace(/^A/, ''), 10);
      if (Number.isFinite(n) && n > this.seq) this.seq = n;
    }

    this.render();

    if (marks.length === 0) return;
    // A reload may come back at a different size, or with content moved by
    // the agent's edit: re-pin to where things are now, then re-describe.
    if (this.rebase(true)) this.hooks.onMarksChanged(this.marks);
  }

  /** Where a mark should be drawn right now, following its anchor. */
  private placed(mark: Mark): Point[] {
    if (!mark.anchor) return mark.path;
    const now = locateAnchor(mark.anchor.selector);
    return now ? project(mark.path, mark.anchor.rect, now) : mark.path;
  }

  /**
   * Commits the current placement of this page's marks: path, bounds and
   * anchor box all move to where the content is now, and the context is
   * re-measured so the agent reads today's layout, not the one at drawing
   * time. Returns whether anything changed.
   *
   * Marks drawn before anchoring existed get an anchor here, on first sight.
   */
  private rebase(force = false): boolean {
    const route = this.hooks.currentRoute();
    const onThisPage = this.marks.filter((m) => m.route === route);
    if (!onThisPage.length) return false;

    const candidates = safeCandidates();
    let changed = force;

    for (const mark of onThisPage) {
      if (!mark.anchor) {
        mark.anchor = findAnchor(mark.bounds, candidates);
        changed = true;
        continue;
      }
      const now = locateAnchor(mark.anchor.selector);
      if (!now || sameRect(now, mark.anchor.rect)) continue;

      mark.path = project(mark.path, mark.anchor.rect, now);
      const bounds = round(boundsOf(mark.path));
      mark.bounds = bounds;
      mark.center = {
        x: Math.round(bounds.x + bounds.width / 2),
        y: Math.round(bounds.y + bounds.height / 2),
      };
      mark.anchor = { selector: mark.anchor.selector, rect: now };
      mark.viewport = {
        width: window.innerWidth,
        height: window.innerHeight,
        devicePixelRatio: window.devicePixelRatio,
      };
      changed = true;
    }

    if (!changed) return false;
    for (const mark of onThisPage) mark.context = this.contextFor(mark, candidates);
    this.render();
    return true;
  }

  private render(): void {
    this.svg.textContent = '';

    // Marks were added or removed, so the next colour may have changed — keep
    // the pen's nib showing the one you will actually get.
    this.paintPen();

    // A mark belongs to the page it was drawn on. Elsewhere it is hidden, not
    // discarded — an accidental click on a link must never destroy a shape the
    // user cannot retype (PRD §29 AD5).
    const route = this.hooks.currentRoute();

    for (const mark of this.marks.filter((m) => m.route === route)) {
      // Read marks go pale but stay: a correction ("no, a bit lower") needs
      // the reference still on screen.
      const read = Boolean(mark.readAt);

      const outline = document.createElementNS(NS, 'path');
      outline.setAttribute('d', toSmoothClosedPath(this.placed(mark)));
      outline.setAttribute('fill', mark.colorHex);
      outline.setAttribute('fill-opacity', read ? '0.04' : '0.12');
      outline.setAttribute('stroke', mark.colorHex);
      outline.setAttribute('stroke-width', read ? '1.5' : '2.5');
      outline.setAttribute('stroke-opacity', read ? '0.4' : '1');
      if (read) outline.setAttribute('stroke-dasharray', '6 4');
      outline.setAttribute('stroke-linejoin', 'round');
      outline.setAttribute('pointer-events', 'none');
      this.svg.appendChild(outline);
    }
  }
}

/** Straight-segment path, used only for the in-progress stroke. */
function polyline(points: Point[]): string {
  return points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
}

/** Total distance travelled, to tell a scribble from a click. */
function travelOf(points: Point[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  }
  return total;
}

function round(rect: { x: number; y: number; width: number; height: number }) {
  return {
    x: Math.round(rect.x),
    y: Math.round(rect.y),
    width: Math.round(rect.width),
    height: Math.round(rect.height),
  };
}

function safeCandidates() {
  try {
    return collectCandidates();
  } catch {
    return [];
  }
}

/** Within half a pixel — sub-pixel jitter is not a layout change. */
function sameRect(a: Rect, b: Rect): boolean {
  return (
    Math.abs(a.x - b.x) < 0.5
    && Math.abs(a.y - b.y) < 0.5
    && Math.abs(a.width - b.width) < 0.5
    && Math.abs(a.height - b.height) < 0.5
  );
}
