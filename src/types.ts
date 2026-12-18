/**
 * Shared vocabulary across the three places Markit runs:
 *   - inside the user's page   (src/page/*, shipped as markit.js)
 *   - inside the webview panel (media/panel.js)
 *   - in the extension host    (src/*)
 */

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Identity colours, assigned in order. Colour is a label the user can refer to
 * ("align it with the yellow one"), not a category with built-in meaning.
 * Slice 3 only ever uses the first; slice 5 cycles through them.
 */
export const MARK_COLORS = [
  { name: 'red', hex: '#ef4444' },
  { name: 'yellow', hex: '#eab308' },
  { name: 'green', hex: '#22c55e' },
  { name: 'blue', hex: '#3b82f6' },
  { name: 'purple', hex: '#a855f7' },
] as const;

export type ColorName = (typeof MARK_COLORS)[number]['name'];

/** A DOM element Markit found in or near a mark. */
export interface ElementInfo {
  selector: string;
  tagName: string;
  id: string | null;
  classes: string[];
  /** Test hooks are the single best clue for locating an element in source. */
  testId: string | null;
  bounds: Rect;
  /** The element's *own* text, not its descendants'. */
  text: string | null;
}

/** Layout facts about a container. Null fields carry no information. */
export interface LayoutInfo {
  display: string | null;
  position: string | null;
  flexDirection: string | null;
  gridTemplateColumns: string | null;
  gap: string | null;
  alignItems: string | null;
  justifyContent: string | null;
  padding: string | null;
}

/** A neighbouring element plus how it sits relative to the mark. */
export interface NeighbourInfo extends ElementInfo {
  distancePx: number;
  relationship: string;
}

/** What the page knows about the spot a mark covers. */
export interface MarkContext {
  /** Innermost element fully containing the mark. */
  container: ElementInfo | null;
  layout: LayoutInfo | null;
  /**
   * Nearest ancestor that actually establishes a layout (flex or grid).
   * Usually more useful than `container`: a card may be `display: block` while
   * the grid positioning it is what the agent must write code against.
   */
  governing: { element: ElementInfo; layout: LayoutInfo } | null;
  /** Elements the mark overlaps, innermost first. */
  covering: ElementInfo[];
  /** Nearby elements outside the mark, nearest first. */
  neighbours: NeighbourInfo[];
  /** Populated when extraction partly failed (PRD §23 reliability). */
  warnings: string[];
}

/**
 * One scribble.
 *
 * `path` is what the user drew and what gets rendered; `bounds` is the tight
 * box around it and is what every downstream lookup uses. Both are in document
 * coordinates — measured from the top of the page, not the top of the visible
 * area — so a mark stays attached to its content when the page scrolls.
 */
export interface Mark {
  id: string;
  color: ColorName;
  colorHex: string;
  path: Point[];
  bounds: Rect;
  center: Point;
  /** Route it was drawn on, so it can be hidden elsewhere (slice 7). */
  route: string;
  createdAt: number;
  /**
   * When an agent last read this mark, or null if never.
   *
   * A VISUAL state only — read marks are still returned on every later call.
   * The previous build treated this as consumption and withheld read marks,
   * so an agent calling twice in one turn saw nothing the second time and
   * concluded the user had drawn nothing.
   */
  readAt?: number | null;
  /** Viewport at the moment of drawing — context for reading the coordinates. */
  viewport: { width: number; height: number; devicePixelRatio: number };
  /** What the mark is sitting on. Absent if extraction failed entirely. */
  context?: MarkContext;
  /**
   * The element the mark is pinned to, and where that element was when the
   * mark's `path` was last measured. When the layout reflows — a narrower
   * window, a hot reload — the path is re-projected onto the element's new
   * box, so the mark stays on the thing it was drawn around.
   */
  anchor?: { selector: string; rect: Rect } | null;
}

/** What the page reports about itself. */
export interface PageState {
  /** Full address, e.g. http://localhost:3000/projects?tab=1 */
  url: string;
  /** Path only, e.g. /projects — what marks are keyed on. */
  route: string;
  title: string;
  viewport: {
    width: number;
    height: number;
    devicePixelRatio: number;
  };
}

/** Page -> panel. */
export type PageMessage =
  | { __markit: 1; type: 'hello'; page: PageState }
  | { __markit: 1; type: 'page'; page: PageState }
  | { __markit: 1; type: 'marks'; marks: Mark[] }
  /** Keyboard, from inside the page: Ctrl/Cmd+Alt+M, and Escape while drawing. */
  | { __markit: 1; type: 'toggleDraw' }
  | { __markit: 1; type: 'stopDraw' };

/** Panel -> page. */
export type PanelMessage =
  | { __markit: 1; type: 'ping' }
  | { __markit: 1; type: 'setDrawMode'; on: boolean }
  | { __markit: 1; type: 'setMarks'; marks: Mark[] };
