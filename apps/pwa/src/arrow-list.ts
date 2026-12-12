import { onCleanup } from "solid-js";

/**
 * Rows that are one Tab stop together, moved along by the arrows, as Attention's rows and the
 * search's hits are (sections 8.3 and 8.4). The markup stays as it is, lists under their headings
 * with no grid or listbox role: only `tabindex` moves, so a screen reader reads them as before.
 *
 * The stop is the row focused last, on its home control, the one that opens its record; while the
 * focus is on another control of that row, as a Task's round control, that control is the stop, so
 * Tab leaves the rows from it rather than landing on its own row's home. Up and Down move to the
 * previous or next row's home, Home and End to the first or last, Left and Right between a row's
 * controls, and nothing wraps. A row gone or hidden gives the stop back to the first.
 */
export type ArrowList = {
  /**
   * Takes in the element the rows are drawn in, as its `ref`, and keeps one stop among its rows
   * until it is taken away.
   */
  within: (element: HTMLElement) => void;
  /** Gives the stop the focus, scrolled into view; whether there was a row to take it. */
  focusStop: () => boolean;
  /** Gives the first row the focus, scrolled into view; whether there was one. */
  focusFirst: () => boolean;
  /** The stop goes back to the first row. */
  toFirst: () => void;
};

export function createArrowList(options: {
  /** The rows within `element`, as the screen shows them, in order: none hidden. */
  rows: (element: HTMLElement) => HTMLElement[];
  /** A row's controls, left to right. */
  parts: (row: HTMLElement) => HTMLElement[];
  /** The control a row is the stop on: the one that opens its record. */
  home: (row: HTMLElement) => HTMLElement | null;
  /** Up from the first row, where it leads, as the search's back to its field; whether it did. */
  beforeFirst?: () => boolean;
}): ArrowList {
  let element: HTMLElement | undefined;
  // The row focused last, and the control in it while the focus is there.
  let stop: HTMLElement | null = null;
  let focusedPart: HTMLElement | null = null;

  const rows = () => (element ? options.rows(element) : []);
  const reachable = (row: HTMLElement) =>
    options.parts(row).filter((part) => !(part as HTMLButtonElement).disabled);

  /** The stop row, the first row where the last one focused is gone or hidden. */
  function stopRow(all: HTMLElement[]): HTMLElement | null {
    if (stop && all.includes(stop)) return stop;
    stop = null;
    focusedPart = null;
    return all[0] ?? null;
  }

  /** Every control of the rows out of the Tab order, but the stop's. */
  function apply() {
    const all = rows();
    const row = stopRow(all);
    // A control disabled meanwhile, as a round control while its finish is sent, takes no focus.
    const kept =
      focusedPart && row?.contains(focusedPart) && reachable(row).includes(focusedPart)
        ? focusedPart
        : null;
    const tabStop = row && (kept ?? options.home(row));
    for (const each of all) {
      for (const part of options.parts(each)) {
        const index = part === tabStop ? 0 : -1;
        if (part.tabIndex !== index) part.tabIndex = index;
      }
    }
  }

  /** The row `target` is a control of, and the rows in order. */
  function rowOf(target: EventTarget | null) {
    const all = rows();
    const row = all.find((each) => options.parts(each).includes(target as HTMLElement));
    return { all, row };
  }

  function moveTo(part: HTMLElement | null | undefined): boolean {
    if (!part) return false;
    // Moved by the person to a row, which is meant to be scrolled to.
    part.focus({ preventScroll: false });
    return true;
  }

  function onFocusIn(event: FocusEvent) {
    const { row } = rowOf(event.target);
    if (!row) return;
    stop = row;
    focusedPart = event.target as HTMLElement;
    apply();
  }

  function onFocusOut() {
    // Once the focus has landed: still on a control of the rows, its own focusin says where; gone
    // elsewhere, the stop is the row's home again. The window losing the focus leaves it there.
    queueMicrotask(() => {
      if (rowOf(document.activeElement).row) return;
      focusedPart = null;
      apply();
    });
  }

  // A listener of the element's own, so it hears a key before Solid's `on*` props inside the rows,
  // which are delegated to the document: a key a row's own prop is to take, it never sees taken.
  // A row's own keys, as `x` on a Task's, are taken in a listener of the row's own, heard first.
  function onKeyDown(event: KeyboardEvent) {
    if (event.defaultPrevented || !plainKey(event)) return;
    const { all, row } = rowOf(event.target);
    if (!row) return;
    const at = all.indexOf(row);
    const home = (to: HTMLElement | undefined) => (to ? options.home(to) : null);
    if (event.key === "ArrowDown") moveTo(home(all[at + 1]));
    else if (event.key === "ArrowUp") {
      if (at === 0) options.beforeFirst?.();
      else moveTo(home(all[at - 1]));
    } else if (event.key === "Home") moveTo(home(all[0]));
    else if (event.key === "End") moveTo(home(all.at(-1)));
    else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      const parts = reachable(row);
      const index = parts.indexOf(event.target as HTMLElement);
      moveTo(parts[index + (event.key === "ArrowLeft" ? -1 : 1)]);
    } else return;
    // A key of the rows' own, at either end too, scrolls nothing.
    event.preventDefault();
  }

  return {
    within(given) {
      element = given;
      given.addEventListener("focusin", onFocusIn);
      given.addEventListener("focusout", onFocusOut);
      given.addEventListener("keydown", onKeyDown);
      // Rows drawn, taken away or hidden, as a group folded, keep one stop among them.
      const drawn = new MutationObserver(apply);
      drawn.observe(given, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["hidden", "disabled"],
      });
      apply();
      onCleanup(() => {
        drawn.disconnect();
        given.removeEventListener("focusin", onFocusIn);
        given.removeEventListener("focusout", onFocusOut);
        given.removeEventListener("keydown", onKeyDown);
        if (element === given) element = undefined;
      });
    },
    focusStop() {
      const row = stopRow(rows());
      return moveTo(row && options.home(row));
    },
    focusFirst() {
      const first = rows()[0];
      return moveTo(first && options.home(first));
    },
    toFirst() {
      stop = null;
      focusedPart = null;
      apply();
    },
  };
}

/** A key pressed alone, as the arrows move along rows: no modifier held, nothing being composed. */
export function plainKey(event: KeyboardEvent): boolean {
  return !(event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.isComposing);
}
