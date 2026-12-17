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
 * itself by and the composers grow by. A browser with no visual viewport has the column shown whole.
 */
export function shownAboveKeyboardNow(column: Element): Stretch {
  return shownNow(column.getBoundingClientRect());
}

/** The part of a stretch of the screen shown above the keyboard now, as `shownAboveKeyboardNow()`. */
function shownNow(stretch: Stretch): Stretch {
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
 * opened under something (`followRoom()`) listen for the keyboard. Gives what stops it.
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

/**
 * The room shown below `top`, a place read from a box as the layout viewport has it: down to the
 * bottom of the screen, or of the column `within` that clips it where it opens in one, as a chip's
 * picker in the Journal above a phone's tabs, or to a phone's on-screen keyboard, which iOS lays
 * over the page without resizing it, by the same reckoning as the composers. None for a place
 * below what is shown. The one measure a list opened under something, as a chip's picker or the
 * Context list, keeps to, so it scrolls inside itself and never runs under the keyboard or out of
 * sight.
 */
export function roomBelowNow(top: number, within?: Element): number {
  const screen = { top: 0, bottom: document.documentElement.clientHeight };
  const box = within?.getBoundingClientRect() ?? screen;
  const shown = shownNow({
    top: Math.max(box.top, screen.top),
    bottom: Math.min(box.bottom, screen.bottom),
  });
  return Math.max(shown.bottom - top, 0);
}

/**
 * Measures at once, and again as the screen turns or resizes and as a phone's on-screen keyboard
 * comes, goes or moves (`followKeyboard()`), as a list opened under something is held to the room
 * below it (`roomBelowNow()`). Gives what stops it.
 */
export function followRoom(measure: () => void): () => void {
  window.addEventListener("resize", measure);
  const stopFollowing = followKeyboard(measure);
  return () => {
    stopFollowing();
    window.removeEventListener("resize", measure);
  };
}
