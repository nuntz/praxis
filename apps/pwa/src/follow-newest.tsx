import ArrowDownIcon from "lucide-solid/icons/arrow-down";
import { createEffect, createSignal, on, onCleanup, Show } from "solid-js";
import { countFormat } from "./design/count.ts";
import { Said } from "./design/Said.tsx";
import { handFocus } from "./hand-focus.ts";
import type { ScrollAnchor } from "./stored.ts";

/** Within this many pixels of its end, a column is at its newest. */
const NEAR_THE_END = 40;

/** Where an element's top is in its scroller: the `scrollTop` that puts it at the column's top. */
function topIn(scroller: HTMLElement, element: HTMLElement): number {
  const padding = Number.parseFloat(getComputedStyle(scroller).paddingTop) || 0;
  const top =
    element.getBoundingClientRect().top -
    scroller.getBoundingClientRect().top -
    scroller.clientTop +
    scroller.scrollTop;
  return Math.max(0, top - padding);
}

/**
 * One column behaviour for the Journal and the Conversation (section 8.1): each keeps time order,
 * oldest first, and opens at its newest, beside its composer. At its newest it stays there as more
 * arrives. Scrolled away, it keeps the person's place and counts what arrived below, for a pill
 * above the composer that takes them back. The person's own send always brings it into view, and
 * older items added above keep what is in view where it was. Items are told apart by their ids, so
 * one patched in place is not counted as arriving, and one that arrived and then went, as an Entry
 * deleted elsewhere does, is no longer counted. What arrives below the newest seen is counted, and
 * where asked, so is what is placed among those seen, as an answer under the Message it answers
 * is in the Conversation. What arrives
 * taller than the column is followed only until its top is beside the column's top, so it is read
 * from its start, and a fold the person opens or closes leaves the column where it was.
 */
export function followNewest(options: {
  /** What the column shows, oldest first. */
  items: () => readonly { id: string }[];
  /**
   * Whether the column is held to its newest now: the Journal's search results are not, and keep
   * their own order, and the column goes back to where it was once they go.
   */
  anchored?: () => boolean;
  /**
   * How what arrived below is said, by its count, as the Journal says "2 new Entries.": a status
   * out of sight, always there, so it is announced once each time the count changes, since the
   * pill that shows the count is not.
   */
  arrivalsSaid?: (count: number) => string;
  /**
   * Where the focus goes once the pill, pressed with the focus on it, goes: the Journal's composer,
   * where the newest is written, with no scroll.
   */
  handOnTo?: () => HTMLElement | null;
  /**
   * Whether what is placed among the items seen counts as arriving, as an answer placed under the
   * Message it answers does in the Conversation. Else only what lands below the newest seen does,
   * as in the Journal, where an Entry placed among older ones by its time is not what Jump to
   * latest shows.
   */
  countPlacedAmong?: boolean;
}) {
  const anchored = options.anchored ?? (() => true);
  let scroller: HTMLElement | undefined;
  let content: HTMLElement | undefined;
  const [atNewest, setAtNewest] = createSignal(true);
  // The ids of what arrived below while the column was scrolled away, and is still there.
  const [arrived, setArrived] = createSignal<ReadonlySet<string>>(new Set());
  // Where the person left the column, from its top, for when it is shown again: a column hidden,
  // as a phone's tab is, loses its place.
  let left = 0;
  let shownHeight = 0;
  // What arrived at the newest to be read from its top, as an answer is, and its id once whole.
  let reading: { element: HTMLElement; id: string | null } | null = null;
  // A fold opened or closed by the person: until the frame after, the column stays where it is.
  let holdStill = false;
  // Where the column was scrolled away to, by the item at its top, as last seen while it was shown:
  // a column hidden, as a phone's tab is, has no item at its top to read.
  let lastAnchor: ScrollAnchor | null = null;
  // Where the column is to be scrolled to once it is shown, as a reload into a Release left it.
  let pending: ScrollAnchor | null = null;

  /** Each item drawn, in order, as it marks itself with its id (`data-item`). */
  function itemElements(): HTMLElement[] {
    return content ? [...content.querySelectorAll<HTMLElement>("[data-item]")] : [];
  }

  /** The item at the column's top, and how far below it its top is, while the column is shown. */
  function measure(): ScrollAnchor | null {
    if (!scroller || scroller.clientHeight === 0 || !anchored()) return null;
    const top = scroller.getBoundingClientRect().top;
    const items = itemElements();
    // The first item not wholly above the column's top: the items are in order, top to bottom.
    let low = 0;
    let high = items.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      const item = items[middle];
      if (item && item.getBoundingClientRect().bottom <= top) low = middle + 1;
      else high = middle;
    }
    const first = items[low];
    const item = first?.dataset.item;
    if (!first || item === undefined) return null;
    const offset = Math.round(first.getBoundingClientRect().top - top);
    return { item, offset, shown: options.items().length };
  }

  /** Scroll to the anchor pending, once the column is shown: whether it was placed. */
  function placePending(): boolean {
    const anchor = pending;
    if (!anchor || !scroller || scroller.clientHeight === 0) return false;
    pending = null;
    const item = itemElements().find((element) => element.dataset.item === anchor.item);
    if (!item) return false;
    reading = null;
    setAtNewest(false);
    const top = scroller.getBoundingClientRect().top;
    scroller.scrollTop += item.getBoundingClientRect().top - top - anchor.offset;
    left = scroller.scrollTop;
    lastAnchor = anchor;
    return true;
  }

  /**
   * At the newest the column follows its end, but not past the top of what arrived to be read from
   * its top: one taller than the column stops there, beside the column's top, and the column is
   * then left there as if the person had scrolled to it, so what arrives after it is counted.
   */
  function toEnd() {
    if (!scroller) return;
    const end = scroller.scrollHeight - scroller.clientHeight;
    const top = reading?.element.isConnected ? topIn(scroller, reading.element) : null;
    if (top === null || top >= end) {
      // Whole and in view to its end, it is read, and the column follows its end again.
      if (reading?.id) reading = null;
      scroller.scrollTop = scroller.scrollHeight;
      return;
    }
    scroller.scrollTop = top;
    left = scroller.scrollTop;
    setAtNewest(false);
  }

  /**
   * The person's own send, or the pill: the newest comes into view. An answer to what was sent may
   * have come before the send was answered: while it is the last thing shown, it is still read
   * from its top.
   */
  function toNewest() {
    if (content?.lastElementChild !== reading?.element) reading = null;
    setAtNewest(true);
    setArrived(new Set<string>());
    toEnd();
  }

  /**
   * Where the person scrolled to: at the newest, what arrived is seen. Only scrolling up leaves the
   * newest. A scroll is heard a frame after it is made, and the column may be shorter by then, as a
   * composer growing with words pasted in makes it: read then, the column seems far from its end
   * where nobody moved it, and is followed there once it is resized.
   */
  function scrolled() {
    if (!scroller || scroller.clientHeight === 0 || !anchored()) return;
    const up = scroller.scrollTop < left;
    const moved = scroller.scrollTop !== left;
    left = scroller.scrollTop;
    // toEnd leaving the column at an answer's top is heard here too, where it left it: the end may
    // be near, only a piece past, but the person has not moved, and the answer is still read from
    // its top.
    if (reading && !atNewest() && !moved) return;
    // Only a scroll that changed where the column was last left (`left`) takes it back to its
    // newest. Adding earlier pages scrolls the column itself, and that scroll is heard after
    // `letGo()` recorded where it left the column to bring an older Entry into view: near its end,
    // held to its newest again, the column would scroll back to its end from that Entry.
    const near =
      moved && scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight <= NEAR_THE_END;
    // Left at an answer's top, the person scrolled on from it, up or to the end: what they read is
    // theirs, and the column follows its end from there.
    if ((near && !atNewest()) || up) reading = null;
    if (near) {
      setAtNewest(true);
      setArrived(new Set<string>());
    } else if (up) setAtNewest(false);
    if (!atNewest()) lastAnchor = measure() ?? lastAnchor;
  }

  /** The column or what it holds changed size: at its newest it stays there. */
  function resized() {
    if (!scroller) return;
    const wasHidden = shownHeight === 0;
    shownHeight = scroller.clientHeight;
    if (shownHeight === 0 || !anchored()) return;
    if (placePending()) return;
    if (holdStill) {
      // Nothing moves for a fold, and the column is at its newest only while its end is in view.
      left = scroller.scrollTop;
      setAtNewest(
        scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight <= NEAR_THE_END,
      );
    } else if (atNewest()) toEnd();
    else if (wasHidden) scroller.scrollTop = left;
  }

  const observer = new ResizeObserver(resized);
  onCleanup(() => observer.disconnect());

  // What arrived after the newest seen counts for the pill while it is there, or where asked,
  // after the oldest seen, wherever it was placed; what was added above all of it, as earlier pages
  // are, does not. A column that held nothing opens at its newest.
  let seen = new Set<string>();
  createEffect(
    on(
      () => options.items().map((item) => item.id),
      (ids) => {
        const opening = seen.size === 0;
        const from = options.countPlacedAmong
          ? Math.max(
              0,
              ids.findIndex((id) => seen.has(id)),
            )
          : ids.findLastIndex((id) => seen.has(id)) + 1;
        const added = ids.slice(from).filter((id) => !seen.has(id) && id !== reading?.id);
        seen = new Set(ids);
        const still = [...arrived()].filter((id) => seen.has(id));
        if (still.length < arrived().size) setArrived(new Set(still));
        if (ids.length === 0) return;
        if (opening) return toNewest();
        if (atNewest()) {
          if (anchored()) toEnd();
        } else if (added.length > 0) setArrived(new Set([...still, ...added]));
      },
    ),
  );

  // The search gone, the column is back where it was.
  createEffect(
    on(anchored, (now) => {
      if (!now || !scroller || placePending()) return;
      if (atNewest()) toEnd();
      else scroller.scrollTop = left;
    }),
  );

  /** The pill above the composer, while the column is scrolled away from what arrived. */
  function JumpToLatest() {
    const pill = () => anchored() && arrived().size > 0;
    const said = options.arrivalsSaid;
    return (
      <>
        <Show when={pill()}>
          <button
            type="button"
            class="jump-to-latest"
            onClick={(event) =>
              handFocus(event.currentTarget, toNewest, options.handOnTo?.(), {
                preventScroll: true,
              })
            }
          >
            <ArrowDownIcon size={16} aria-hidden="true" />
            {/* Its dot held to what it follows, so a line that wraps never begins with it. */}
            {countFormat.format(arrived().size)} new{"\u00a0"}· Jump to latest
          </button>
        </Show>
        {/* What is said follows the pill's count, of arrivals still there. */}
        {said && <Said words={pill() ? said(arrived().size) : null} />}
      </>
    );
  }

  return {
    /** The column's scrolling element, as its `ref`. */
    scroller(element: HTMLElement) {
      scroller = element;
      element.addEventListener("scroll", scrolled, { passive: true });
      observer.observe(element);
    },
    /** What the column holds, as its `ref`, so a change in its size is seen. */
    content(element: HTMLElement) {
      content = element;
      observer.observe(element);
    },
    toNewest,
    /**
     * What arrived to be read from its top, as an answer is as it is written, and once whole, with
     * its id: at the newest the column follows it only until its top is beside the column's top.
     * The whole answer taking the place of the one being written, where the column was left at its
     * top, is in view, so it holds the column there and is not counted as arriving.
     */
    readFromTop(element: HTMLElement, id: string | null = null) {
      if (atNewest()) {
        reading = { element, id };
        return toEnd();
      }
      // Whole, in the place of the one being written, which the column was left at the top of.
      if (id === null || reading?.id !== null || reading.element.isConnected) return;
      reading = { element, id };
      if (arrived().has(id)) setArrived(new Set([...arrived()].filter((each) => each !== id)));
    },
    /**
     * The person opens or closes a fold in the column: what is in view stays where it is as the
     * column changes size for it, rather than following its end.
     */
    keepStill() {
      holdStill = true;
      // The size it takes is seen in the next frame, after that frame's animation callbacks.
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          holdStill = false;
        }),
      );
    },
    /**
     * What the person chose in the column kept in view above what opens under it, as the composer
     * opens under the Entry Follow up names: once it has, in the next frame, an element ending below
     * what the column shows is brought up by the least that shows it, and otherwise nothing moves.
     */
    keepAboveFoot(element: HTMLElement) {
      requestAnimationFrame(() => {
        if (!scroller || !element.isConnected) return;
        const shownEnd =
          scroller.getBoundingClientRect().top +
          scroller.clientTop +
          scroller.clientHeight -
          (Number.parseFloat(getComputedStyle(scroller).scrollPaddingBottom) || 0);
        const under = element.getBoundingClientRect().bottom - shownEnd;
        if (under > 0) scroller.scrollTop += Math.ceil(under);
      });
    },
    /**
     * Something older is brought into view, as a hit opened from search is: the column lets go of
     * its newest, which would scroll it back as the column changes size, and takes hold again only
     * as it does when the person scrolls there.
     */
    letGo() {
      reading = null;
      setAtNewest(false);
      if (scroller) left = scroller.scrollTop;
    },
    /**
     * Where the column is scrolled, for a reload into a Release to land there (section 8.8): the
     * item at its top, or null at its newest. Hidden, as a phone's tab is, it is where it was last
     * seen.
     */
    anchor(): ScrollAnchor | null {
      return atNewest() ? null : (measure() ?? lastAnchor);
    },
    /**
     * Scroll to where the column was as the screen reloaded, its item drawn: now, or once the
     * column is shown, the search gone too. An item no longer drawn leaves the column where it is.
     */
    toAnchor(anchor: ScrollAnchor) {
      if (!itemElements().some((element) => element.dataset.item === anchor.item)) return;
      pending = anchor;
      if (anchored()) placePending();
    },
    /**
     * Add older items above, keeping what is in view where it was: the distance to the end stays
     * the same, as nothing below changed.
     */
    keepPlace(add: () => void) {
      if (!scroller) return add();
      const fromEnd = scroller.scrollHeight - scroller.scrollTop;
      add();
      scroller.scrollTop = scroller.scrollHeight - fromEnd;
    },
    JumpToLatest,
  };
}
