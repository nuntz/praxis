import { followKeyboard, shownAboveKeyboardNow } from "./above-keyboard.ts";

// The room a list opened under something keeps to, as a chip's picker or the Context list: what of
// the screen, of the column that clips it and above a phone's on-screen keyboard is shown below it
// and beside it, measured again as any of these move. So it scrolls inside itself and never runs
// under the keyboard, out of sight or past the screen's edge.

/**
 * The room shown below `top`, a place read from a box as the layout viewport has it: down to the
 * bottom of the screen, or of the column `within` that clips it where it opens in one, as a chip's
 * picker in the Journal above a phone's tabs, or to a phone's on-screen keyboard, which iOS lays
 * over the page without resizing it, by the same reckoning as the composers. None for a place
 * below what is shown.
 */
export function roomBelowNow(top: number, within?: Element): number {
  const screen = { top: 0, bottom: document.documentElement.clientHeight };
  const box = within?.getBoundingClientRect() ?? screen;
  const shown = shownAboveKeyboardNow({
    top: Math.max(box.top, screen.top),
    bottom: Math.min(box.bottom, screen.bottom),
  });
  return Math.max(shown.bottom - top, 0);
}

/** The room on the screen beside `left`, to its end: none for a place past it. */
export function roomBesideNow(left: number): number {
  return Math.max(document.documentElement.clientWidth - left, 0);
}

/**
 * Measures at once, and again as the screen turns or resizes and as a phone's on-screen keyboard
 * comes, goes or moves (`followKeyboard()`), as a list opened under something is held to the room
 * shown. Gives what stops it.
 */
export function followRoom(measure: () => void): () => void {
  window.addEventListener("resize", measure);
  const stopFollowing = followKeyboard(measure);
  return () => {
    stopFollowing();
    window.removeEventListener("resize", measure);
  };
}
