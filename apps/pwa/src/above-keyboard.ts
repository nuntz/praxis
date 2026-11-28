/** A stretch of the screen from its top to its bottom, in the layout viewport's pixels. */
export type Stretch = { top: number; bottom: number };

/** Where the visual viewport is on the page and how far it is zoomed, and where the page is scrolled to. */
export type ViewportReading = { pageTop: number; scrollY: number; height: number; scale: number };

/**
 * The part of the column shown above a phone's on-screen keyboard. iOS scrolls the page under its
 * keyboard and gives the visual viewport's offsetTop from the page's top, not from where it is
 * scrolled to, so what is shown is placed by pageTop less scrollY, which is offsetTop where a
 * browser follows the standard. A page pinched in shows less too, with no keyboard: the column is
 * taken as shown whole, so nothing sized by it follows the zoom or the panning.
 */
export function shownAboveKeyboard(column: Stretch, view: ViewportReading): Stretch {
  if (view.scale > 1) return { top: column.top, bottom: column.bottom };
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
  const box = column.getBoundingClientRect();
  const view = window.visualViewport;
  if (!view) return { top: box.top, bottom: box.bottom };
  const { pageTop, height, scale } = view;
  return shownAboveKeyboard(box, { pageTop, scrollY: window.scrollY, height, scale });
}
