/** A stretch of the screen from its top to its bottom, in the layout viewport's pixels. */
export type Stretch = { top: number; bottom: number };

/** Where the visual viewport is on the page and how far it is zoomed, and where the page is scrolled to. */
export type ViewportReading = { pageTop: number; scrollY: number; height: number; scale: number };

/**
 * The least scale a page pinched in is read at. WebKit can read a page not pinched a hair over 1,
 * as after a rotation, which taken for a pinch would leave the keyboard over the column.
 */
const PINCHED = 1.01;

/**
 * The part of the column shown above a phone's on-screen keyboard. iOS scrolls the page under its
 * keyboard and gives the visual viewport's offsetTop from the page's top, not from where it is
 * scrolled to, so what is shown is placed by pageTop less scrollY, which is offsetTop where a
 * browser follows the standard. A page pinched in shows less too, with no keyboard: the column is
 * taken as shown whole, so nothing sized by it follows the zoom or the panning.
 */
export function shownAboveKeyboard(column: Stretch, view: ViewportReading): Stretch {
  if (view.scale > PINCHED) return { top: column.top, bottom: column.bottom };
  const shownTop = view.pageTop - view.scrollY;
  const top = Math.max(column.top, shownTop);
  // A column wholly under the keyboard has nothing shown, rather than a stretch that ends above it.
  const bottom = Math.max(top, Math.min(column.bottom, shownTop + view.height));
  return { top, bottom };
}

/**
 * The part of the column shown above the keyboard now: the one reckoning an Entry's page fits
 * itself by and the composers grow by (`shownNow()`).
 */
export function shownAboveKeyboardNow(column: Element): Stretch {
  return shownNow(column.getBoundingClientRect());
}

/**
 * The part of a stretch of the screen shown above the keyboard now, as a column's, or the room the
 * lists opened under something keep to (room-shown.ts). A browser with no visual viewport has it
 * shown whole.
 */
export function shownNow(stretch: Stretch): Stretch {
  const view = window.visualViewport;
  if (!view) return { top: stretch.top, bottom: stretch.bottom };
  const { pageTop, height, scale } = view;
  return shownAboveKeyboard(stretch, { pageTop, scrollY: window.scrollY, height, scale });
}

/** How long after the keyboard moves iOS's readings may still change. */
const SETTLE_MS = 600;

/**
 * Measures at once, and again whenever what is shown above the keyboard may change: the visual
 * viewport resized or scrolled, or the page scrolled under it, as the keyboard opens, changes to
 * emoji or dictation, or its predictive bar comes or goes. While the keyboard moves, iOS's readings
 * disagree for a moment, and once they settle it says nothing more, so each change is measured
 * again on every frame for a while after. The one way an Entry's page, the composers and the lists
 * opened under something (room-shown.ts) listen for the keyboard. Gives what stops it.
 */
export function followKeyboard(measure: () => void): () => void {
  let settling = 0;
  let settleUntil = 0;
  const moved = () => {
    measure();
    settleUntil = performance.now() + SETTLE_MS;
    if (settling) return;
    const again = () => {
      measure();
      settling = performance.now() < settleUntil ? requestAnimationFrame(again) : 0;
    };
    settling = requestAnimationFrame(again);
  };
  window.visualViewport?.addEventListener("resize", moved);
  window.visualViewport?.addEventListener("scroll", moved);
  window.addEventListener("scroll", moved);
  moved();
  return () => {
    cancelAnimationFrame(settling);
    window.visualViewport?.removeEventListener("resize", moved);
    window.visualViewport?.removeEventListener("scroll", moved);
    window.removeEventListener("scroll", moved);
  };
}
