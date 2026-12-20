import { createComputed, createMemo, on } from "solid-js";
import { scrollerOf } from "./scroller-of.ts";

/**
 * What removes itself, or turns itself off, as it is pressed hands the keyboard's focus on, so the
 * next Tab goes on from there and a screen reader keeps its place (section 8.4). It hands on only
 * the focus it held: a press that never gave it the focus, as a tap in Safari does not, leaves the
 * focus where it was, so a touch screen's keyboard never opens for it.
 */

/** Whether the keyboard's focus is on `element` or inside it. */
export function focusIn(element: Element | null | undefined): boolean {
  const at = document.activeElement;
  return at !== null && !!element?.contains(at);
}

/**
 * Whether the focus is on or inside `element`, or already on nothing, as it is once what held it
 * went while an answer was awaited: a row taken by the live channel, or a control turned off.
 */
export function focusInOrLost(element: Element | null | undefined): boolean {
  const at = document.activeElement;
  return at === null || at === document.body || focusIn(element);
}

/**
 * Do what takes `from` away, or turns it off, and hand the focus it held on to `to`: only if the
 * focus was on or inside `from` as it began, and is still there or lost once it is done. What is
 * done once an answer comes, as Try again is, hands it on once it has, and only if it was done.
 */
export function handFocus(
  from: Element | null | undefined,
  act: () => void,
  to: HTMLElement | null | undefined,
  options?: FocusOptions,
): void;
export function handFocus(
  from: Element | null | undefined,
  act: () => Promise<boolean>,
  to: HTMLElement | null | undefined,
  options?: FocusOptions,
): Promise<void>;
export function handFocus(
  from: Element | null | undefined,
  act: () => unknown,
  to: HTMLElement | null | undefined,
  options?: FocusOptions,
): void | Promise<void> {
  const held = focusIn(from);
  const handOn = () => {
    if (held && focusInOrLost(from)) to?.focus(options);
  };
  const done = act();
  if (!(done instanceof Promise)) return handOn();
  return done.then((acted) => {
    if (acted) handOn();
  });
}

/**
 * Put the focus on what the code hands it to where that may stand out of view, as a page of earlier
 * ones drawn under a button, or a line said where the top of a tall row was: its scroller scrolls
 * only as far as its ring needs to be drawn whole, and not at all where it is in view already.
 */
export function focusInView(item: HTMLElement) {
  item.focus({ preventScroll: true });
  ringInView(item);
}

/**
 * Hand the focus on from what has just been taken away, as by the answer to what was pressed in it,
 * only if it went with it: one the person has moved on meanwhile, as to the Keep it of another row,
 * where Escape keeps and elsewhere leaves Settings, stays where it is.
 */
export function focusIfLost(to: HTMLElement | null | undefined) {
  if (to && focusInOrLost(null)) focusInView(to);
}

/**
 * Put the focus on `first` in what has just been opened in place, as a Context's Delete form is
 * under its row, and scroll the whole of `opened` into view: only as far as it needs, and where the
 * room is too short for it, to its top.
 */
export function focusOpened(opened: HTMLElement, first: HTMLElement) {
  first.focus({ preventScroll: true });
  ringInView(opened, true);
}

/**
 * Scroll the column holding `item`, then the page, which scrolls too on a screen too short for its
 * columns (`scrollsAsPage()`): Settings is then as tall as what it holds, and only the page scrolls.
 * `topOfTaller` is `ringInside`'s.
 */
function ringInView(item: HTMLElement, topOfTaller = false) {
  const page = document.documentElement;
  const column = scrollerOf(item);
  if (column && column !== page) ringInside(column, item, topOfTaller);
  ringInside(page, item, topOfTaller);
}

/**
 * Scroll `column` only as far as the focus ring of `item` needs to be drawn whole: to the edges the
 * column keeps clear for the ring, and for a day's caption pinned over it (`scroll-padding`), or by
 * the reach `item` keeps round itself (`scroll-margin`), so an item at one of them has its ring
 * drawn whole inside it. One taller than the room between those edges is left where it came, as no
 * scroll shows its whole ring, and a browser's own scroll to it would take what is in view away; or
 * its top is put at the room's, for one read from there (`topOfTaller`).
 */
function ringInside(column: HTMLElement, item: HTMLElement, topOfTaller: boolean) {
  const columnStyle = getComputedStyle(column);
  const ownStyle = getComputedStyle(item);
  const px = (length: string) => Number.parseFloat(length) || 0;
  // The page's own box moves as it scrolls: what it shows is the window's height, from its top.
  const inside =
    column === document.documentElement ? 0 : column.getBoundingClientRect().top + column.clientTop;
  const top = inside + px(columnStyle.scrollPaddingTop);
  const bottom = inside + column.clientHeight - px(columnStyle.scrollPaddingBottom);
  const box = item.getBoundingClientRect();
  const own = {
    top: box.top - px(ownStyle.scrollMarginTop),
    bottom: box.bottom + px(ownStyle.scrollMarginBottom),
  };
  const taller = own.bottom - own.top > bottom - top;
  if (taller && !topOfTaller) return;
  // In whole pixels, as a browser may scroll by no less, and drop a half one the ring still needs.
  if (taller) column.scrollTop += Math.floor(own.top - top);
  else if (own.top < top) column.scrollTop -= Math.ceil(top - own.top);
  else if (own.bottom > bottom) column.scrollTop += Math.ceil(own.bottom - bottom);
}

/**
 * As `goes` comes to hold, hand the focus on from what it takes away, or turns off, to `to`,
 * whatever brought it about: the focus is read in `from` before the screen is drawn without it, and
 * handed on once it is.
 */
export function handFocusAsItGoes(
  goes: () => boolean,
  from: () => Element | null | undefined,
  to: () => HTMLElement | null | undefined,
) {
  createComputed(
    on(
      createMemo(goes),
      (gone) => {
        if (!gone || !focusIn(from())) return;
        queueMicrotask(() => {
          const item = to();
          if (item) focusInView(item);
        });
      },
      { defer: true },
    ),
  );
}
