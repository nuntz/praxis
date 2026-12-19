import { focusIn, focusInOrLost } from "./hand-focus.ts";
import { scrollerOf } from "./scroller-of.ts";

/**
 * Show the page before the earliest shown, the Journal's Entries or the Conversation's Messages,
 * read by `read`, which keeps what is in view where it was. Pressed with the focus on `button`,
 * the focus goes to the newest of those it brought, so the next Tab goes on through them, and not
 * from where the button was, as it goes once the earliest is shown (sections 8.4 and 8.5). That
 * one is scrolled only as far as its ring needs to be drawn whole, or not at all when it is taller
 * than the room its column shows it in, so what is in view otherwise keeps its place.
 */
export async function showEarlier(earlier: {
  button: HTMLElement;
  /** What is shown, oldest first. */
  shown: () => readonly { id: string }[];
  read: () => Promise<unknown>;
  /** The item shown for one of them, which takes the focus. */
  itemOf: (id: string) => HTMLElement | null | undefined;
}): Promise<void> {
  const oldest = earlier.shown()[0]?.id;
  // Only the focus it held: a press that never gave it the focus, as a tap in Safari does not,
  // moves no focus and scrolls nothing.
  const held = focusIn(earlier.button);
  await earlier.read();
  if (!held || !focusInOrLost(earlier.button)) return;
  const all = earlier.shown();
  const at = all.findIndex((each) => each.id === oldest);
  const newest = at > 0 ? all[at - 1] : undefined;
  const item = newest && earlier.itemOf(newest.id);
  if (!item) return;
  item.focus({ preventScroll: true });
  ringInView(item);
}

/**
 * Scroll the column holding `item` only as far as its focus ring needs to be drawn whole: to the
 * edges the column keeps clear for the ring, and for a day's caption pinned over it
 * (`scroll-padding`), so an item at one of them has its ring drawn whole inside it. One taller than
 * the room between those edges is left where it came, as no scroll shows its whole ring, and a
 * browser's own scroll to it would take what is in view away.
 */
function ringInView(item: HTMLElement) {
  const column = scrollerOf(item);
  if (!column) return;
  const columnStyle = getComputedStyle(column);
  const inside = column.getBoundingClientRect().top + column.clientTop;
  const top = inside + (Number.parseFloat(columnStyle.scrollPaddingTop) || 0);
  const bottom =
    inside + column.clientHeight - (Number.parseFloat(columnStyle.scrollPaddingBottom) || 0);
  const own = item.getBoundingClientRect();
  if (own.height > bottom - top) return;
  if (own.top < top) column.scrollTop -= top - own.top;
  else if (own.bottom > bottom) column.scrollTop += own.bottom - bottom;
}

/**
 * The focus "Show earlier" hands on under a list of Settings, newest first, as the Trash's and
 * Changes' are: to the first row its page brought, or to what `openerOf` finds in it, whether the
 * button stays for a page after it or goes, so the next Tab goes on through what came. The view
 * says when it is pressed, and from its read (`followedRead()`) when a list is shown or a read
 * failed: the page may come with a change's read that overtook it, rows newer than any shown with
 * it, so the first it brought is the one after the last that stood there before.
 */
export function earlierFocus(list: {
  /** What finds the list's rows beside the button. A row still listed stays the element it was. */
  rows: string;
  openerOf?: (row: HTMLElement) => HTMLElement | null;
  /** Whether earlier ones are left, so the button stays. */
  more: () => boolean;
}) {
  let pressed: HTMLElement | null = null;
  return {
    pressed(button: HTMLElement) {
      pressed = button;
    },
    /** A list is about to be drawn, the page pressed for in it (`onShown`). */
    shown() {
      const button = pressed;
      pressed = null;
      const within = button?.parentElement;
      // Only the focus it held, as `showEarlier()` has it.
      if (!within || !focusIn(button)) return;
      const rows = () => [...within.querySelectorAll<HTMLElement>(list.rows)];
      const before = new Set(rows());
      queueMicrotask(() => {
        if (!focusInOrLost(button)) return;
        const now = rows();
        const last = now.findLastIndex((row) => before.has(row));
        // Bringing none, as when what was left went meanwhile, the button that stays keeps the
        // focus, and one that goes gives it to the last row shown.
        const row = now[last + 1] ?? (list.more() ? undefined : now[last]);
        const to = row && (list.openerOf ? list.openerOf(row) : row);
        if (!to) return;
        to.focus({ preventScroll: true });
        // No further than its ring needs to be drawn whole, its own `scroll-margin` the reach.
        to.scrollIntoView({ block: "nearest" });
      });
    },
    /** The page pressed for could not be read: the focus stays on the button (`onFailed`). */
    failed() {
      pressed = null;
    },
  };
}
