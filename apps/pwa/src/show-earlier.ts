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
 * edges the column keeps clear for the ring, and for a day's caption pinned over it
 * (`scroll-padding`). One taller than the room the column shows it in, those edges less the ring's
 * reach on both sides, is left where it came, as no scroll shows its whole ring, and a browser's
 * own scroll to it would take what is in view away.
 */
function ringInView(item: HTMLElement) {
  const column = scrollerOf(item);
  if (!column) return;
  const kept = getComputedStyle(column);
  const inside = column.getBoundingClientRect().top + column.clientTop;
  const top = inside + (Number.parseFloat(kept.scrollPaddingTop) || 0);
  const bottom = inside + column.clientHeight - (Number.parseFloat(kept.scrollPaddingBottom) || 0);
  const style = getComputedStyle(item);
  const reach =
    style.outlineStyle === "none"
      ? 0
      : Number.parseFloat(style.outlineWidth) + Number.parseFloat(style.outlineOffset);
  const own = item.getBoundingClientRect();
  if (own.height > bottom - top - 2 * reach) return;
  if (own.top < top) column.scrollTop -= top - own.top;
  else if (own.bottom > bottom) column.scrollTop += own.bottom - bottom;
}
