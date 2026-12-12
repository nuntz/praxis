import type { LucideIcon } from "lucide-solid";
import { createEffect, createSignal, createUniqueId, Index, onCleanup, Show } from "solid-js";
import { Dynamic } from "solid-js/web";
import type { RowKey } from "../row-keys.ts";
import { spacing } from "./tokens.ts";

/**
 * One action of a menu or a toolbar: its words, its icon, and what choosing it does, given the
 * button it was chosen from: the toolbar's own, or the menu's, as its items go once one is chosen.
 */
export type Action = {
  label: string;
  icon: LucideIcon;
  onSelect: (from: HTMLButtonElement) => void;
  disabled?: boolean;
  /**
   * The keys that choose it from the focus on what it is an action of: `["e"]`, or `["Delete",
   * "Backspace"]`. The menu or toolbar declares them (`keyShortcuts`); what it is an action of
   * takes them, as an Entry's actions do (`EntryActions.tsx`).
   */
  keys?: readonly RowKey[];
  /**
   * In a menu, a `rule` hairline stands above it, setting it and those after it apart: the actions
   * that take a record away from where it is (DESIGN.md, Menus). Drawn and not heard, so the menu's
   * items and their order are the same to a screen reader.
   */
  apart?: boolean;
};

/** An action's keys as `aria-keyshortcuts` says them, "Delete Backspace", or none. */
export function keyShortcuts(action: Action): string | undefined {
  return action.keys?.join(" ");
}

/**
 * Move the focus along a menu's items, as the key pressed in it says: Up and Down to the item
 * before or after, wrapping at either end, and Home and End to the first and the last. With
 * `byLetter`, as the Context switcher's list has it, a letter goes to the next item whose words
 * start with it, cycling through those that do; the other menus take no letters. Whether the key
 * was one of these, its default then prevented. The focus is on an item, or on none: from none,
 * Down goes to the first and Up to the last.
 */
export function moveInMenu(event: KeyboardEvent, items: HTMLElement[], byLetter = false): boolean {
  const at = items.indexOf(document.activeElement as HTMLElement);
  const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
  // Up from none counts from the first, so it wraps to the last.
  const from = at === -1 && step === -1 ? 0 : at;
  let next: number | undefined;
  if (step !== undefined) next = (from + step + items.length) % items.length;
  else if (event.key === "Home") next = 0;
  else if (event.key === "End") next = items.length - 1;
  else if (byLetter && isLetter(event)) next = nextByLetter(items, at, event.key);
  if (next === undefined) return false;
  event.preventDefault();
  items[next]?.focus();
  return true;
}

/** A letter typed alone, Shift aside: no Ctrl, Meta or Alt held, and not being composed. */
function isLetter(event: KeyboardEvent): boolean {
  if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return false;
  return /^\p{L}$/u.test(event.key);
}

/** The next item after `at` whose words start with `letter`, cycling, or none that do. */
function nextByLetter(items: HTMLElement[], at: number, letter: string): number | undefined {
  const wanted = letter.toLocaleLowerCase();
  for (let step = 1; step <= items.length; step++) {
    const index = (at + step + items.length) % items.length;
    const words = items[index]?.textContent?.trim().toLocaleLowerCase() ?? "";
    if (words.startsWith(wanted)) return index;
  }
  return undefined;
}

/** How far a menu stands from its button, and keeps from the edge of the window. */
const GAP = spacing["space-1"];

/** The side of its button a menu is drawn on. */
type Side = "under" | "over";

/**
 * Where a menu is drawn beside its button, in the window (`view`), and the most it may be high:
 * under its button, at its right edge, or over it where it does not fit under it and there is more
 * room over it. Where it fits on neither side, it takes the room it has and scrolls. Placed again
 * as its button moves, it keeps the side it was on (`kept`) while it fits there whole, so what is
 * under the finger is not swapped for what was on the other side. The Release button's box is
 * placed so too, drawn as a menu is.
 */
export function placeMenu(
  button: { top: number; bottom: number; right: number },
  menu: { width: number; height: number },
  view: { width: number; height: number },
  kept?: Side,
): { side: Side; top: number; left: number; maxHeight: number } {
  const room = {
    under: view.height - GAP - (button.bottom + GAP),
    over: button.top - GAP - GAP,
  };
  const side: Side =
    kept && menu.height <= room[kept]
      ? kept
      : menu.height <= room.under || room.under >= room.over
        ? "under"
        : "over";
  const maxHeight = Math.max(0, room[side]);
  const top =
    side === "under" ? button.bottom + GAP : button.top - GAP - Math.min(menu.height, maxHeight);
  const left = Math.max(GAP, Math.min(button.right - menu.width, view.width - GAP - menu.width));
  return { side, top, left, maxHeight };
}

/**
 * A button that stands alone as an icon, named, with its tooltip saying the same (section 8.11),
 * opening a menu of actions beside it. The menu is drawn in the top layer, above every Entry and
 * column, placed by its button as it opens and as anything under it scrolls, on the side it opened
 * on while that has room (`placeMenu`). It
 * takes the keyboard's focus as it opens, moves it with the arrow keys, and goes on Escape, on Tab
 * or on a choice, the focus back on its button, and on a tap outside it, the focus where the tap
 * leaves it.
 */
export function Menu(props: {
  label: string;
  icon: LucideIcon;
  items: Action[];
  /** Its button, for what puts the focus back on it once an action chosen from it is done. */
  buttonRef?: (button: HTMLButtonElement) => void;
  /** Its button's place in the order of Tab, as a toolbar it is one of sets it. */
  tabIndex?: number;
  /** A key pressed on its button, as an Entry's actions take their keys there on a touch screen. */
  onButtonKey?: (event: KeyboardEvent, button: HTMLButtonElement) => void;
}) {
  const id = createUniqueId();
  const [shown, setShown] = createSignal(false);
  let wrapper!: HTMLDivElement;
  let button!: HTMLButtonElement;
  let list: HTMLDivElement | undefined;
  // The side it is on, chosen as it opens and kept while it has room there.
  let side: Side | undefined;

  const items = () => [
    ...(list?.querySelectorAll<HTMLButtonElement>("[role=menuitem]:not(:disabled)") ?? []),
  ];

  function place() {
    if (!list) return;
    // Measured at its whole height, its own scroll and borders with it, without letting go of the
    // room it is given, which would send it back to its top.
    const height = list.scrollHeight + list.offsetHeight - list.clientHeight;
    const placed = placeMenu(
      button.getBoundingClientRect(),
      { width: list.getBoundingClientRect().width, height },
      {
        width: document.documentElement.clientWidth,
        height: document.documentElement.clientHeight,
      },
      side,
    );
    side = placed.side;
    list.style.top = `${placed.top}px`;
    list.style.left = `${placed.left}px`;
    list.style.maxHeight = `${placed.maxHeight}px`;
  }

  function show() {
    side = undefined;
    setShown(true);
    list?.showPopover();
    place();
    items()[0]?.focus();
  }

  function putAway() {
    button.focus();
    setShown(false);
  }

  // A tap or a click outside the menu puts it away, wherever the focus was left: listened for only
  // while it is shown, since every Entry in the Journal has a menu.
  createEffect(() => {
    if (!shown()) return;
    const outside = (event: PointerEvent) => {
      if (!wrapper.contains(event.target as Node)) setShown(false);
    };
    document.addEventListener("pointerdown", outside);
    onCleanup(() => document.removeEventListener("pointerdown", outside));
  });

  // Drawn in the window rather than in its column, the menu follows its button as the column under
  // it scrolls or the window changes size.
  createEffect(() => {
    if (!shown()) return;
    const options = { capture: true, passive: true };
    // Its own scroll, where it is too long for the room it has, moves nothing under it.
    const scrolled = (event: Event) => {
      if (!list?.contains(event.target as Node)) place();
    };
    document.addEventListener("scroll", scrolled, options);
    window.addEventListener("resize", place);
    onCleanup(() => {
      document.removeEventListener("scroll", scrolled, options);
      window.removeEventListener("resize", place);
    });
  });

  function onKeyDown(event: KeyboardEvent) {
    if (moveInMenu(event, items())) return;
    if (event.key === "Escape") {
      // Handled here, so nothing around the menu, as Settings or a search, takes it too: listened
      // for on the menu itself, not delegated to the document, so stopping it stops it there.
      event.preventDefault();
      event.stopPropagation();
      putAway();
    } else if (event.key === "Tab") {
      // From its button, the focus moves on past the menu as it goes.
      putAway();
    }
  }

  return (
    <div
      ref={wrapper}
      class="menu"
      onFocusOut={(event) => {
        const to = event.relatedTarget as Node | null;
        if (shown() && to && !wrapper.contains(to)) setShown(false);
      }}
    >
      <button
        ref={(drawn) => {
          button = drawn;
          props.buttonRef?.(drawn);
        }}
        type="button"
        class="icon-button"
        tabIndex={props.tabIndex}
        aria-label={props.label}
        title={props.label}
        aria-haspopup="menu"
        aria-expanded={shown()}
        aria-controls={shown() ? id : undefined}
        onClick={() => (shown() ? setShown(false) : show())}
        onKeyDown={(event) => props.onButtonKey?.(event, button)}
      >
        <Dynamic component={props.icon} size={18} aria-hidden="true" />
      </button>
      <Show when={shown()}>
        <div
          ref={list}
          id={id}
          class="menu-list"
          popover="manual"
          role="menu"
          aria-label={props.label}
          on:keydown={onKeyDown}
        >
          <Index each={props.items}>
            {(item) => (
              <>
                <Show when={item().apart}>
                  <div class="menu-rule" aria-hidden="true" />
                </Show>
                <button
                  type="button"
                  role="menuitem"
                  tabIndex={-1}
                  disabled={item().disabled}
                  aria-keyshortcuts={keyShortcuts(item())}
                  onClick={() => {
                    putAway();
                    item().onSelect(button);
                  }}
                >
                  <Dynamic component={item().icon} size={16} aria-hidden="true" />
                  {item().label}
                </button>
              </>
            )}
          </Index>
        </div>
      </Show>
    </div>
  );
}
