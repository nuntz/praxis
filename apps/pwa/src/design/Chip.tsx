import type { LucideIcon } from "lucide-solid";
import ChevronDown from "lucide-solid/icons/chevron-down";
import X from "lucide-solid/icons/x";
import { createEffect, createSignal, createUniqueId, type JSX, onCleanup, Show } from "solid-js";
import { Dynamic } from "solid-js/web";
import { onPhone } from "../media.ts";
import { followRoom, roomBelowNow } from "../room-shown.ts";

/** What a chip holds once set: as it says it, and as a screen reader hears it before "remove". */
export type ChipHeld = { shown: string; named: string };

/**
 * One chip of a row that narrows what is shown, as search's do (section 8.4). Not set, it is a
 * pill saying what it would narrow by, with a chevron, and opens its picker under it; set, it is
 * in ink, says what it holds, with an x, and one tap lifts it. It is one button either way, so the
 * focus stays on it as it is set or lifted. It is one line, what it holds cut with an ellipsis, so
 * its name says the whole of it, and on a desktop its tooltip too. The picker takes the focus as it
 * opens, and goes on Escape, on a tap outside it or once the focus leaves it, the focus back on the
 * chip. It opens inside its column: where it would run past the column's end, it is aligned to the
 * chip's end instead, or wider than the room on either side, to the column's start, and it is never
 * wider than the column. It fits the room below the chip, as the Context list does: past that it
 * scrolls inside itself, never the page.
 */
export function Chip(props: {
  /** What the chip narrows by, which names its picker: "Time", "Project". */
  name: string;
  /** What it says while not set: "Any time", "Project". */
  label: string;
  /** Before its words, set or not, when it has one. */
  icon?: LucideIcon | undefined;
  /** What it holds, or null while it is not set. */
  held: ChipHeld | null;
  /** Lift what it holds. */
  onLift: () => void;
  /** Its picker, given how to put itself away once something is picked. */
  picker: (putAway: () => void) => JSX.Element;
  /** Given its one button, which a focus handed on from elsewhere can be given. */
  buttonRef?: (button: HTMLButtonElement) => void;
}) {
  const id = createUniqueId();
  const [shown, setShown] = createSignal(false);
  let wrapper!: HTMLDivElement;
  let button!: HTMLButtonElement;
  let panel: HTMLDivElement | undefined;

  function show() {
    setShown(true);
    if (panel) fit(panel);
    panel?.querySelector<HTMLElement>("button, input, select, [tabindex]")?.focus();
  }

  /** The column the chip's picker opens in, which would clip it: none outside one. */
  const columnOf = () => wrapper.closest(".peer") ?? undefined;

  /**
   * What the picker keeps within across: wider than a phone, the row of chips, which is as wide
   * as the column of words it stands in, as the Journal's of at most 680px (DESIGN.md Layout);
   * on a phone, the column, the picker across the screen whatever its chip.
   */
  const acrossOf = () => (onPhone() ? columnOf() : (wrapper.parentElement ?? columnOf()));

  /** The picker placed and measured in the column it opens in. */
  function fit(picker: HTMLElement) {
    placeWithin(picker, acrossOf());
    measureRoom(picker, columnOf());
  }

  /**
   * The picker inside `column`, the screen if none: from the chip's start where it fits, else from
   * its end, and wider than either side of the chip, as the Author's can grow, from the column's
   * start. A phone's is across the screen whatever its chip (styles.css).
   */
  function placeWithin(picker: HTMLElement, within: Element | undefined) {
    const column = (within ?? document.documentElement).getBoundingClientRect();
    const chip = wrapper.getBoundingClientRect();
    picker.style.maxWidth = `${column.width}px`;
    const width = picker.getBoundingClientRect().width;
    const fromStart = width <= column.right - chip.left;
    const fromEnd = !fromStart && width <= chip.right - column.left;
    picker.classList.toggle("from-end", fromEnd);
    picker.style.left = fromStart || fromEnd || onPhone() ? "" : `${column.left - chip.left}px`;
  }

  /**
   * The room shown below the picker's top, in the column that clips it, which its styles keep it
   * within, a gutter short of the edge, so a phone held sideways, its keyboard up for the find
   * field, or many choices scroll the picker and never the page (`roomBelowNow()`). Measured as it
   * opens, before it takes the focus, and again as the screen turns or resizes and as the keyboard
   * comes or goes.
   */
  function measureRoom(picker: HTMLElement, column: Element | undefined) {
    const room = roomBelowNow(picker.getBoundingClientRect().top, column);
    picker.style.setProperty("--chip-picker-below", `${room}px`);
  }

  // Placed and measured again as the screen resizes or the keyboard moves, and placed again as the
  // picker resizes, as the Author's once its Connections come and it widens to the longest name.
  // Its own size never moves its top, under the chip, so the room below it stays as measured.
  createEffect(() => {
    if (!shown() || !panel) return;
    const picker = panel;
    const grown = new ResizeObserver(() => placeWithin(picker, acrossOf()));
    grown.observe(picker);
    const stopFollowing = followRoom(() => fit(picker));
    onCleanup(() => {
      grown.disconnect();
      stopFollowing();
    });
  });

  function putAway() {
    button.focus();
    setShown(false);
  }

  // A tap outside the picker puts it away: listened for only while it is shown.
  createEffect(() => {
    if (!shown()) return;
    const outside = (event: PointerEvent) => {
      if (!wrapper.contains(event.target as Node)) setShown(false);
    };
    document.addEventListener("pointerdown", outside);
    onCleanup(() => document.removeEventListener("pointerdown", outside));
  });

  return (
    <div
      ref={wrapper}
      class="chip-holder"
      onFocusOut={(event) => {
        const to = event.relatedTarget as Node | null;
        if (shown() && to && !wrapper.contains(to)) setShown(false);
      }}
    >
      <button
        ref={(element) => {
          button = element;
          props.buttonRef?.(element);
        }}
        type="button"
        class="chip"
        classList={{ set: props.held !== null }}
        aria-label={props.held === null ? undefined : `${props.held.named}, remove`}
        title={props.held === null || onPhone() ? undefined : props.held.named}
        aria-haspopup={props.held === null ? "dialog" : undefined}
        aria-expanded={props.held === null ? shown() : undefined}
        aria-controls={props.held === null && shown() ? id : undefined}
        onClick={() => {
          if (props.held !== null) props.onLift();
          else if (shown()) setShown(false);
          else show();
        }}
      >
        <Show when={props.icon}>
          {(icon) => <Dynamic component={icon()} class="chip-icon" size={14} aria-hidden="true" />}
        </Show>
        <Show when={props.held?.shown ?? props.label}>
          {(words) => <span class="chip-words">{words()}</span>}
        </Show>
        <Dynamic
          component={props.held === null ? ChevronDown : X}
          class="chip-end"
          size={14}
          aria-hidden="true"
        />
      </button>
      <Show when={props.held === null && shown()}>
        <div
          ref={panel}
          id={id}
          class="chip-picker"
          role="dialog"
          aria-label={props.name}
          // Handled here, so nothing around the chip, as the search field or Settings, takes it too.
          on:keydown={(event: KeyboardEvent) => {
            if (event.key !== "Escape") return;
            event.preventDefault();
            event.stopPropagation();
            putAway();
          }}
        >
          {props.picker(putAway)}
        </div>
      </Show>
    </div>
  );
}
