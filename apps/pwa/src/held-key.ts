/**
 * A key that acted is spent, and so are its repeats while it is held, wherever they land: in the
 * composer or the page it gave the focus, so holding it a moment long types or presses nothing
 * there (section 8.11). The main screen's keys and the keys on a focused row are spent so alike.
 *
 * The key is known by its place on the keyboard, not by what it types, which Shift pressed before
 * its keyup changes; and let go as the window loses the focus, since its keyup then goes elsewhere.
 * Its repeats are taken as they are first heard, before anything on the screen hears them.
 */
let held: string | null = null;
// Whether its listeners are on the document and the window: put there once and kept while the
// screen is open, since a key held outlives what spent it, as `x` outlives the row it finished.
let listening = false;

/** Takes the key `event` is, and its repeats until it is let go. */
export function spendKey(event: KeyboardEvent): void {
  event.preventDefault();
  held = event.code;
  if (listening) return;
  listening = true;
  document.addEventListener(
    "keydown",
    (pressed) => {
      if (pressed.repeat && pressed.code === held) pressed.preventDefault();
    },
    true,
  );
  document.addEventListener(
    "keyup",
    (released) => {
      if (released.code === held) held = null;
    },
    true,
  );
  window.addEventListener("blur", () => {
    held = null;
  });
}
