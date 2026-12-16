import { focusInOrLost } from "./hand-focus.ts";
import { scrollerOf } from "./scroller-of.ts";

/**
 * Show the page before the earliest shown, the Journal's Entries or the Conversation's Messages,
 * read by `read`, which keeps what is in view where it was. Pressed with the focus on `button`,
 * the focus goes to the newest of those it brought, so the next Tab goes on through them, and not
 * from where the button was, as it goes once the earliest is shown (sections 8.4 and 8.5). That
 * one is scrolled only as far as its ring needs to be drawn whole, or not at all when it is taller
 * than the column, so what is in view otherwise keeps its place.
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
  await earlier.read();
  if (!focusInOrLost(earlier.button)) return;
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
 * edge the column keeps clear for the ring, and for a day's caption pinned over it
 * (`scroll-padding`); taller than the room those leave, to the column's own edges, its ring just
 * inside them. One taller than the column is left where it came, as no scroll draws it whole, and a
 * browser's own scroll to it would take what is in view away.
 */
function ringInView(item: HTMLElement) {
  const column = scrollerOf(item);
  if (!column) return;
  const own = item.getBoundingClientRect();
  if (own.height > column.clientHeight) return;
  const style = getComputedStyle(column);
  const inside = column.getBoundingClientRect().top + column.clientTop;
  const kept = {
    top: inside + (Number.parseFloat(style.scrollPaddingTop) || 0),
    bottom: inside + column.clientHeight - (Number.parseFloat(style.scrollPaddingBottom) || 0),
  };
  const ring = getComputedStyle(item);
  const reach =
    ring.outlineStyle === "none"
      ? 0
      : Number.parseFloat(ring.outlineWidth) + Number.parseFloat(ring.outlineOffset);
  const room =
    own.height <= kept.bottom - kept.top
      ? kept
      : { top: inside + reach, bottom: inside + column.clientHeight - reach };
  if (own.top < room.top) column.scrollTop -= room.top - own.top;
  else if (own.bottom > room.bottom) column.scrollTop += own.bottom - room.bottom;
}
