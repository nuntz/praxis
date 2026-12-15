/**
 * What folds away as the focus leaves it, a composer at rest or the search's chips, folds once a
 * press is done, never during it: folded at the press's start, it would move what is under the
 * pointer, and the press would land on something else, or on nothing. A composer waits longer, until
 * no second press of a double-click could still come, so the column does not move between the two.
 */

/**
 * The longest a double-click's second press follows its first, as most systems have it. The
 * browser does not say the system's own.
 */
const MULTI_CLICK_MS = 500;

/**
 * How far from the last press a press can land and still be the next of its series. Systems count
 * a few pixels; a little more only keeps a composer open a moment longer.
 */
const SAME_SPOT_PX = 8;

let pressing = false;
let waiting: (() => void)[] = [];
let heldForClicks: (() => void)[] = [];
let clicksOver: ReturnType<typeof setTimeout> | undefined;
let lastPress = { x: Number.NaN, y: Number.NaN };

if (typeof document !== "undefined") {
  document.addEventListener(
    "pointerdown",
    (event) => {
      pressing = true;
      clearTimeout(clicksOver);
      // A press elsewhere ends the series: what waited for it goes once this press is done. One
      // where the last landed is a further press of it, and what waits for the series waits again.
      const near =
        Math.abs(event.clientX - lastPress.x) <= SAME_SPOT_PX &&
        Math.abs(event.clientY - lastPress.y) <= SAME_SPOT_PX;
      if (!near) {
        waiting.push(...heldForClicks);
        heldForClicks = [];
      }
      lastPress = { x: event.clientX, y: event.clientY };
    },
    true,
  );
  const released = () => {
    pressing = false;
    // After the press's click, which is dispatched once the pointer is up.
    setTimeout(() => {
      const run = waiting;
      waiting = [];
      for (const each of run) each();
    });
    clearTimeout(clicksOver);
    clicksOver = setTimeout(() => {
      const run = heldForClicks;
      heldForClicks = [];
      for (const each of run) each();
    }, MULTI_CLICK_MS);
  };
  document.addEventListener("pointerup", released, true);
  document.addEventListener("pointercancel", released, true);
}

/** Run `fold` now, or, while a press is under way, once it is done. */
export function afterPress(fold: () => void): void {
  if (pressing) waiting.push(fold);
  else fold();
}

/**
 * Run `fold` now, or, while a press is under way, once no further press of its series could come:
 * a double-click's second press lands where its first did.
 */
export function afterClicks(fold: () => void): void {
  if (pressing) heldForClicks.push(fold);
  else fold();
}
